/** Restaurantrechnung: Foto lesen lassen und auswerten, was wer angekreuzt hat. Ohne React. */
import type { Expense, Family, Group } from "./model";
import { MAX_CENTS } from "./money";

export type ReadItem = { title: string; qty: number; cents: number };
export type ReadReceipt = { title: string; total: number | null; items: ReadItem[] };

/** Vercel begrenzt Anfragen auf 4,5 MB; das Handy verkleinert vorher (components/ReceiptForm.tsx). */
export const MAX_PHOTO_BYTES = 3_500_000;

/** Format am Anfang der Datei erkennen, nicht an der Angabe des Browsers. */
export function photoType(bytes: Uint8Array): "image/jpeg" | "image/png" | "image/webp" | null {
  const at = (offset: number, ...want: number[]) => want.every((b, i) => bytes[offset + i] === b);
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return null;
}

/** Pfad des Ablaufs in n8n. Dort liegen auch der Claude-Zugang und der Auftrag an das Modell (Vertrag: docs/n8n.md). */
const PATH = "rechnung-lesen";

/** Lesen ging nicht. `reason` ist kurz und frei von Inhalten, damit er ins Log darf. */
export class ReadError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

/** Schickt das Foto über n8n an das Sprachmodell. Es wird nirgends gespeichert oder geloggt. */
export async function readPhoto(
  bytes: Uint8Array,
  access: { base: string | undefined; token: string | undefined },
  call: typeof fetch = fetch,
): Promise<ReadReceipt> {
  const type = photoType(bytes);
  if (type === null) throw new ReadError("format");
  // Ohne https oder Token nichts senden; der Wert selbst gehört nie ins Log.
  if (!access.token || !access.base?.startsWith("https://")) throw new ReadError("einrichtung");
  const signal = AbortSignal.timeout(55_000);
  let response: Response;
  let body: unknown;
  try {
    response = await call(`${access.base.replace(/\/+$/, "")}/${PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-ohana-token": access.token },
      body: JSON.stringify({ bild: Buffer.from(bytes).toString("base64"), typ: type }),
      signal,
      cache: "no-store",
      redirect: "error",
    });
    body = await response.json().catch(() => null);
  } catch {
    throw new ReadError(signal.aborted ? "zeit" : "netz");
  }
  if (!response.ok) throw new ReadError(`http-${response.status}${errorKey(body)}`);
  return parseAnswer(body);
}

/** Nur eine feste Kennung aus dem Ablauf („refusal“), nie eine Meldung. */
function errorKey(body: unknown): string {
  const key = (body as { fehler?: unknown } | null)?.fehler;
  return typeof key === "string" && /^[a-z0-9_-]{1,40}$/.test(key) ? `:${key}` : "";
}

const toCents = (euro: unknown): number => (typeof euro === "number" && Number.isFinite(euro) ? Math.round(euro * 100) : 0);

/** Prüft die Antwort des Modells wie jede fremde Eingabe. Unbrauchbare Zeilen fallen weg, gleiche werden zusammengefasst. */
export function parseAnswer(answer: unknown): ReadReceipt {
  if (typeof answer !== "object" || answer === null) throw new ReadError("antwort");
  const data = answer as Record<string, unknown>;
  const items: ReadItem[] = [];
  for (const raw of Array.isArray(data.posten) ? data.posten : []) {
    const title = typeof raw?.name === "string" ? raw.name.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    const cents = toCents(raw?.zeilenpreis);
    const qty = Number.isInteger(raw?.anzahl) && raw.anzahl >= 1 && raw.anzahl <= 999 ? (raw.anzahl as number) : 1;
    if (title === "" || cents < 1 || cents > MAX_CENTS) continue;
    const same = items.find((x) => x.title.toLowerCase() === title.toLowerCase() && x.cents * qty === cents * x.qty && x.qty + qty <= 999);
    if (same) {
      same.qty += qty;
      same.cents += cents;
    } else items.push({ title, qty, cents });
  }
  if (items.length === 0) throw new ReadError("unlesbar");
  const total = toCents(data.gesamt);
  return {
    title: typeof data.lokal === "string" ? data.lokal.trim().slice(0, 80) : "",
    total: total >= 1 && total <= MAX_CENTS ? total : null,
    items: items.slice(0, 100),
  };
}

export type ItemView = { id: string; title: string; qty: number; cents: number; units: number; free: number; by: { family: Family; qty: number }[] };

export function receiptItems(g: Pick<Group, "items" | "itemClaims" | "families">, expenseId: string): ItemView[] {
  return g.items
    .filter((i) => i.expenseId === expenseId)
    .map((i) => {
      const by = g.families.flatMap((family) => {
        const claim = g.itemClaims.find((c) => c.itemId === i.id && c.familyId === family.id);
        return claim ? [{ family, qty: claim.qty }] : [];
      });
      return { id: i.id, title: i.title, qty: i.qty, cents: i.cents, units: i.units, by, free: i.units - by.reduce((n, x) => n + x.qty, 0) };
    });
}

/** „3“ Stück oder „1/6“ der ganzen Zeile, wenn sie geteilt ist. */
export function amountLabel(n: number, item: { qty: number; units: number }): string {
  return n === 0 || item.units === item.qty ? String(n) : `${n}/${item.units}`;
}

export type ReceiptSummary = { sum: number; extra: number; openPieces: number; openCents: number };

/** extra: Trinkgeld (+) oder Rabatt (−). openCents: was noch niemand angekreuzt hat, samt Anteil am Trinkgeld. */
export function receiptSummary(g: Pick<Group, "items" | "itemClaims" | "families" | "shares">, expense: Expense): ReceiptSummary {
  const items = receiptItems(g, expense.id);
  const sum = items.reduce((n, i) => n + i.cents, 0);
  const openPieces = items.reduce((n, i) => n + i.free, 0);
  const taken = g.shares.filter((s) => s.expenseId === expense.id).reduce((n, s) => n + s.cents, 0);
  return { sum, extra: expense.amount - sum, openPieces, openCents: expense.amount - taken };
}
