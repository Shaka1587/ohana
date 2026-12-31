/** Beträge sind überall ganze Cent. */

const FORMAT = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Mit geschütztem Leerzeichen, damit das € nie allein in der nächsten Zeile steht. */
export function formatEuro(cents: number): string {
  return `${FORMAT.format(Math.abs(cents) / 100)}\u00a0€`;
}

/** Mit Vorzeichen: +12,00 € · −12,00 € · 0,00 € */
export function formatSigned(cents: number): string {
  return `${cents > 0 ? "+" : cents < 0 ? "−" : ""}${formatEuro(cents)}`;
}

/** Für Eingabefelder: 1234,50 */
export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}

export const MAX_CENTS = 10_000_000;

/**
 * Liest deutsche und einfache Eingaben: „12“, „12,5“, „12,50 €“, „1.234,56“, „12.50“.
 * Liefert null bei allem, was nicht eindeutig ist, bei 0 und über 100.000 €.
 */
export function parseEuro(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  let s = raw.replace(/[\s€]/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d{1,6}([.,]\d{1,2})?$/.test(s)) return null;
  const [euro, cent = ""] = s.split(/[.,]/);
  const cents = Number(euro) * 100 + Number(cent.padEnd(2, "0"));
  return cents >= 1 && cents <= MAX_CENTS ? cents : null;
}
