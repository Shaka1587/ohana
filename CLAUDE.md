# Projektregeln

**Einstieg:** Zuerst `docs/runbook.md` lesen und am Ende der Sitzung dort aktualisieren. Zusätzlich gelten die Prüfregeln in @AGENTS.md; P0-Punkte dort sind auch beim Umsetzen verboten.

## Technik
- Next.js mit TypeScript im `strict`-Modus. Fachlogik liegt in `lib/` ohne React, Regeln zu Geld und Rechten zusätzlich in der Datenbank (`db/migrations/`).
- Geldtabellen schreibt die App nur über die Datenbankfunktionen, nie direkt.
- Beträge sind ganze Cent.

## Daten und Sicherheit
- Keine Secrets im Code. Keine echten Namen, Adressen, Beträge oder Mailadressen im Repo, in Tests oder Logs; nur die erfundenen Familien aus `db/seed/ci.sql`.
- Mailadressen liegen nur bei Neon Auth, nicht in unseren Tabellen.

## Qualität
- Tests und Prüfungen werden nie abgeschwächt. Die Referenzwerte R1–R7 in `docs/auftraege/001.md` sind verbindlich: Weicht das Ergebnis ab, ist der Code falsch.

## Arbeitsweise
- Ein Auftrag = ein Branch = ein PR. Nie selbst mergen, das entscheidet David.
- Bei Unklarheit nachfragen statt raten.
