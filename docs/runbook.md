# Runbook Ohana

Einstieg für jede Sitzung. Am Ende „Stand“ und „Nächster Schritt“ aktualisieren. Keine Secrets, Mailadressen oder echten Namen.

## Stand (01.01.2027)
| Bereich | Stand |
| --- | --- |
| Auftrag 001 (Version 1) | gebaut, PR #1 offen, Codex nach Runde 5 ohne Befund |
| Auftrag 002 (Rechnung fotografieren und ankreuzen) | gebaut auf `auftrag-002`, baut auf PR #1 auf. Lesen mit Foto klappt (Test durch David am 01.01.2027), über n8n (`docs/n8n.md`), Ablauf veröffentlicht, Token seit 01.01.2027 in n8n und Vercel |
| Datenbank `ci` | Migration 001, 002 und Seed eingespielt, Prüfsumme (`db/fingerprint.sql`) stimmt; Davids Testkonto hat die Verwaltung. Seit 31.12. stehen dort auf seinen Wunsch die echten Vornamen (Familie A–F) statt der erfundenen, nur in der Datenbank; Seed und Tests bleiben erfunden |
| Datenbank `production` | angelegt, leer; Migration nach dem Merge |
| Vercel | Projekt `ohana`, Variablen ohne Passwort gesetzt; `DATABASE_PASSWORD` für Preview von David eingetragen (31.12.), Production folgt nach dem Merge. Vor dem Start: Schutz der Produktionsadresse so stellen, dass Freunde ohne Vercel-Konto hineinkommen (Vorschauen bleiben geschützt) |

## Nächster Schritt
Vorschau durch David testen (Login, Teilen-Menü, Dunkelmodus), Merge durch David, dann Migration auf `production`, echte Familien eintragen und mit einer zweiten Familie an einer Sitzung testen.

## Bewusste Entscheidungen
- Eine Installation ist eine Gruppe. Alle freigeschalteten Personen dürfen alles lesen, auch Events, die nicht für sie sind („Weitere Termine“).
- Seiten laden immer das ganze Bild der Gruppe (`lib/store.ts`). Bei sechs Familien ist das klein und hält Saldo und Anzeige auf demselben Stand.
- Datenbanktests laufen mit PGlite (Postgres im Speicher, nur Entwicklungsabhängigkeit). Dadurch braucht die CI keine Secrets.

- Rechnung: Was eine Familie schuldet, hängt nur von ihren eigenen Kreuzen ab, nie von denen der anderen. Dadurch bleiben bezahlte Anteile gültig, während andere weiter ankreuzen.

## Später (Davids Entscheidung vom 01.01.2027, erst nach dem Start)
- Gemeinsame Packliste: nur zentrale Sachen wie Grills, Campingtische, Stühle, keine Liste je Person oder Familie. Grundlage ist „Aufgaben und Mitbringen“ mit Anzahl; es fehlt nur das Übernehmen einer Liste aus einem früheren Event oder einer Vorlage.
- Essensplan je Tag und Mahlzeit mit kochender Familie. Braucht vorher mehrtägige Events (Enddatum).
