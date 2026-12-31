# Runbook Ohana

Einstieg für jede Sitzung. Am Ende „Stand“ und „Nächster Schritt“ aktualisieren. Keine Secrets, Mailadressen oder echten Namen.

## Stand (31.12.2026)
| Bereich | Stand |
| --- | --- |
| Auftrag 001 (Version 1) | gebaut, PR offen, Codex-Review läuft |
| Datenbank `ci` / `production` | angelegt, Migration steht aus |
| Vercel | steht aus |

## Nächster Schritt
Review abschließen, Migration auf `ci`, Vorschau durch David testen, Merge durch David, dann Migration auf `production`, echte Familien eintragen und mit einer zweiten Familie an einer Sitzung testen.

## Bewusste Entscheidungen
- Eine Installation ist eine Gruppe. Alle freigeschalteten Personen dürfen alles lesen, auch Events, die nicht für sie sind („Weitere Termine“).
- Seiten laden immer das ganze Bild der Gruppe (`lib/store.ts`). Bei sechs Familien ist das klein und hält Saldo und Anzeige auf demselben Stand.
- Datenbanktests laufen mit PGlite (Postgres im Speicher, nur Entwicklungsabhängigkeit). Dadurch braucht die CI keine Secrets.

## Später
- Version 2: Restaurantrechnung fotografieren und Positionen abhaken. Grundlage ist die Aufteilung „nach Anzahl“.
