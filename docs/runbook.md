# Runbook Ohana

Einstieg für jede Sitzung. Am Ende „Stand“ und „Nächster Schritt“ aktualisieren. Keine Secrets, Mailadressen oder echten Namen.

## Stand (01.01.2027)
| Bereich | Stand |
| --- | --- |
| Auftrag 001 und 002 | am 01.01.2027 nach `main` gemergt (Davids Freigabe). Rechnungen lesen läuft über n8n (`docs/n8n.md`) |
| Datenbank `ci` | Migration 001, 002 und Seed eingespielt, Prüfsumme (`db/fingerprint.sql`) stimmt; Davids Testkonto hat die Verwaltung. Seit 31.12. stehen dort auf seinen Wunsch die echten Vornamen (Familie A–F) statt der erfundenen, nur in der Datenbank; Seed und Tests bleiben erfunden |
| Datenbank `production` | seit 01.01.2027: Migration 001 und 002 eingespielt, Prüfsumme gleich wie `ci`; Familien angelegt, Davids Konto hat die Verwaltung. Adresse: `ohana-silk.vercel.app` |
| Vercel | Projekt `ohana`, Variablen ohne Passwort gesetzt; `DATABASE_PASSWORD` für Preview von David eingetragen (31.12.), Production folgt nach dem Merge. Vor dem Start: Schutz der Produktionsadresse so stellen, dass Freunde ohne Vercel-Konto hineinkommen (Vorschauen bleiben geschützt) |

## Nächster Schritt
1. David setzt das Passwort von `app_user` auf `production` und trägt es als `DATABASE_PASSWORD` (Production) in Vercel ein, danach neu veröffentlichen.
2. Anmeldung durch David prüfen, dann die Produktionsadresse für Personen ohne Vercel-Konto öffnen (Vorschauen bleiben geschützt).
3. Zweite Familie freischalten und an einer Sitzung testen. Dabei prüfen: Login-Mail im Posteingang, Teilen-Menü, Dunkelmodus.

## Bewusste Entscheidungen
- Eine Installation ist eine Gruppe. Alle freigeschalteten Personen dürfen alles lesen, auch Events, die nicht für sie sind („Weitere Termine“).
- Seiten laden immer das ganze Bild der Gruppe (`lib/store.ts`). Bei sechs Familien ist das klein und hält Saldo und Anzeige auf demselben Stand.
- Datenbanktests laufen mit PGlite (Postgres im Speicher, nur Entwicklungsabhängigkeit). Dadurch braucht die CI keine Secrets.

- Rechnung: Was eine Familie schuldet, hängt nur von ihren eigenen Kreuzen ab, nie von denen der anderen. Dadurch bleiben bezahlte Anteile gültig, während andere weiter ankreuzen.

## Später (Davids Entscheidung vom 01.01.2027, erst nach dem Start)
- Gemeinsame Packliste: nur zentrale Sachen wie Grills, Campingtische, Stühle, keine Liste je Person oder Familie. Grundlage ist „Aufgaben und Mitbringen“ mit Anzahl; es fehlt nur das Übernehmen einer Liste aus einem früheren Event oder einer Vorlage.
- Essensplan je Tag und Mahlzeit mit kochender Familie. Braucht vorher mehrtägige Events (Enddatum).
