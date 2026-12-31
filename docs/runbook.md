# Runbook Ohana

Einstieg für jede Sitzung. Am Ende „Stand“ und „Nächster Schritt“ aktualisieren. Keine Secrets, Mailadressen oder echten Namen.

## Stand (31.12.2026)
| Bereich | Stand |
| --- | --- |
| Auftrag 001 (Version 1) | gebaut, PR #1 offen, Codex-Runden 1–4 behoben, Runde 5 angefordert |
| Datenbank `ci` | Migration 001 und Seed eingespielt, Prüfsumme (`db/fingerprint.sql`) stimmt; Davids Testkonto ist „Wim“ (Verwaltung) |
| Datenbank `production` | angelegt, leer; Migration nach dem Merge |
| Vercel | Projekt `ohana`, Variablen ohne Passwort gesetzt; `DATABASE_PASSWORD` trägt David ein (Preview, später Production). Vor dem Start: Schutz der Produktionsadresse so stellen, dass Freunde ohne Vercel-Konto hineinkommen (Vorschauen bleiben geschützt) |

## Nächster Schritt
Passwort für die Vorschau eintragen, Vorschau durch David testen (Login, Teilen-Menü, Dunkelmodus), Merge durch David, dann Migration auf `production`, echte Familien eintragen und mit einer zweiten Familie an einer Sitzung testen.

## Bewusste Entscheidungen
- Eine Installation ist eine Gruppe. Alle freigeschalteten Personen dürfen alles lesen, auch Events, die nicht für sie sind („Weitere Termine“).
- Seiten laden immer das ganze Bild der Gruppe (`lib/store.ts`). Bei sechs Familien ist das klein und hält Saldo und Anzeige auf demselben Stand.
- Datenbanktests laufen mit PGlite (Postgres im Speicher, nur Entwicklungsabhängigkeit). Dadurch braucht die CI keine Secrets.

## Später
- Version 2: Restaurantrechnung fotografieren und Positionen abhaken. Grundlage ist die Aufteilung „nach Anzahl“.
