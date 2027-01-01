"use client";

import { useState } from "react";
import { readReceiptAction } from "../app/actions";
import type { ReceiptItem } from "../lib/model";
import { centsToInput, formatEuro, parseEuro } from "../lib/money";

type Row = { key: string; id: string; qty: string; title: string; price: string };
type Props = { items: ReceiptItem[]; amount: number | null; onTitle: (title: string) => void; onBusy: (busy: boolean) => void };

const newRow = (): Row => ({ key: crypto.randomUUID(), id: "", qty: "1", title: "", price: "" });
const isEmpty = (r: Row) => r.title.trim() === "" && r.price.trim() === "";

/** Foto verkleinern, bevor es das Handy verlässt: schnell übertragen und trotzdem gut lesbar. Liefert immer JPEG. */
async function shrink(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 2200 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new Error("Bild leer");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Posten einer Rechnung: vom Foto abgelesen oder von Hand. Alles bleibt änderbar, gespeichert wird erst mit dem Formular. */
export function ReceiptFields({ items, amount, onTitle, onBusy }: Props) {
  const [rows, setRows] = useState<Row[]>(() =>
    items.length ? items.map((i) => ({ key: i.id, id: i.id, qty: String(i.qty), title: i.title, price: centsToInput(i.cents) })) : [newRow()],
  );
  const [total, setTotal] = useState(amount === null ? "" : centsToInput(amount));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const filled = rows.filter((r) => !isEmpty(r));
  const sum = filled.reduce((n, r) => n + (parseEuro(r.price) ?? 0), 0);
  const paid = parseEuro(total);
  const extra = paid === null ? 0 : paid - sum;
  const change = (key: string, part: Partial<Row>) => setRows((old) => old.map((r) => (r.key === key ? { ...r, ...part } : r)));

  async function photo(file: File) {
    setBusy(true);
    onBusy(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.set("photo", await shrink(file), "rechnung.jpg");
      const r = await readReceiptAction(form);
      if (!r.ok) return setMessage({ ok: false, text: r.message });
      const { receipt } = r;
      setRows((old) => [
        ...old.filter((x) => !isEmpty(x)),
        ...receipt.items.map((i) => ({ ...newRow(), qty: String(i.qty), title: i.title, price: centsToInput(i.cents) })),
      ]);
      if (receipt.total !== null) setTotal(centsToInput(receipt.total));
      if (receipt.title) onTitle(receipt.title);
      setMessage({ ok: true, text: `${receipt.items.length} Posten gelesen. Bitte kurz mit der Rechnung vergleichen.` });
    } catch {
      setMessage({ ok: false, text: "Das Foto ließ sich nicht verarbeiten. Versuch es noch einmal oder trag die Posten von Hand ein." });
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  return (
    <>
      <div>
        <label className={busy ? "button photo busy" : "button photo"}>
          {busy ? "Rechnung wird gelesen …" : filled.length ? "Weiteres Foto dazu" : "Rechnung fotografieren"}
          <input
            type="file"
            accept="image/*"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void photo(file);
            }}
          />
        </label>
        <p className="hint">Das Foto wird nur zum Lesen an einen KI-Dienst geschickt und nicht in der App gespeichert.</p>
        {message ? (
          <p className={message.ok ? "notice good" : "error"} role="status">
            {message.text}
          </p>
        ) : null}
      </div>

      <fieldset className="receipt">
        <legend>Posten</legend>
        <div className="receipt-row head" aria-hidden="true">
          <span>Anz.</span>
          <span>Was</span>
          <span>Preis €</span>
          <span />
        </div>
        {rows.map((r, i) => (
          <div key={r.key} className="receipt-row">
            <input type="hidden" name="itemId" value={r.id} />
            <input name="itemQty" inputMode="numeric" maxLength={3} value={r.qty} onChange={(e) => change(r.key, { qty: e.target.value })} aria-label={`Posten ${i + 1}: Anzahl`} />
            <input name="itemTitle" maxLength={80} value={r.title} onChange={(e) => change(r.key, { title: e.target.value })} aria-label={`Posten ${i + 1}: Was`} />
            <input name="itemPrice" inputMode="decimal" value={r.price} onChange={(e) => change(r.key, { price: e.target.value })} aria-label={`Posten ${i + 1}: Preis zusammen`} />
            <button type="button" className="quiet" aria-label={`Posten ${i + 1} entfernen`} onClick={() => setRows((old) => (old.length > 1 ? old.filter((x) => x.key !== r.key) : [newRow()]))}>
              ✕
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setRows((old) => [...old, newRow()])}>
          + Posten
        </button>
        <p className="hint">Der Preis gilt für die ganze Zeile. Etwas geteilt, zum Beispiel eine Platte für vier? Anzahl auf 4 setzen, dann nimmt sich jeder ein Viertel.</p>
      </fieldset>

      <label>
        Insgesamt bezahlt, mit Trinkgeld (€)
        <input name="amount" inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} required placeholder="0,00" />
      </label>
      {sum > 0 ? (
        <p className={extra < 0 ? "open" : "hint"}>
          Posten zusammen {formatEuro(sum)}.{" "}
          {paid === null || extra === 0
            ? null
            : extra > 0
              ? `${formatEuro(extra)} Trinkgeld werden anteilig verteilt.`
              : `Bezahlt wurden ${formatEuro(extra)} weniger. Fehlt nichts? Sonst wird es als Rabatt anteilig abgezogen.`}
        </p>
      ) : null}
    </>
  );
}
