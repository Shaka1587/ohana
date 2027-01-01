# Runbook Ohana

Einstieg für jede Sitzung. Am Ende „Stand“ und „Nächster Schritt“ aktualisieren. Keine Secrets, Mailadressen oder echten Namen.

## Stand (01.01.2027)
| Bereich | Stand |
| --- | --- |
| Auftrag 001 und 002 | am 01.01.2027 nach `main` gemergt (Davids Freigabe). Rechnungen lesen läuft über n8n (`docs/n8n.md`) |
| Auftrag 003 (jede Familie pflegt ihre Namen) | PR offen, `ci` hat Migration 003. Vor dem Merge Migration 003 auf `production` einspielen: Die neue App braucht ihre Funktionen, die alte läuft damit weiter |
| Datenbank `ci` | Migration 001, 002 und Seed eingespielt, Prüfsumme (`db/fingerprint.sql`) stimmt; Davids Testkonto hat die Verwaltung. Seit 31.12. stehen dort auf seinen Wunsch die echten Vornamen (Familie A–F) statt der erfundenen, nur in der Datenbank; Seed und Tests bleiben erfunden |
| Datenbank `production` | seit 01.01.2027: Migration 001 und 002 eingespielt, Prüfsumme gleich wie `ci`; Familien angelegt, Davids Konto hat die Verwaltung. Adresse: `ohana-silk.vercel.app` |
| Vercel | Projekt `ohana`, alle Variablen gesetzt. Seit 01.01.2027 ist die Produktionsadresse ohne Vercel-Konto erreichbar (Schutz `prod_deployment_urls_and_all_previews`), Vorschauen bleiben geschützt. Tarif Hobby: nur private, nicht kommerzielle Nutzung |

## Nächster Schritt
1. Auftrag 003 freigeben, Migration auf `production`, mergen.
2. Beta-Test mit einer zweiten Familie (freigeschaltet am 01.01.2027, Login-Mail kam in den Posteingang): Event mit Abstimmung und Restaurantrechnung. Rückmeldungen einarbeiten, Test-Event löschen.
3. Vercel: Team Settings → Data Preferences, Datennutzung für KI-Training abschalten (macht David).
4. Übrige Familien freischalten.

## Bewusste Entscheidungen
- Eine Installation ist eine Gruppe. Alle freigeschalteten Personen dürfen alles lesen, auch Events, die nicht für sie sind („Weitere Termine“).
- Seiten laden immer das ganze Bild der Gruppe (`lib/store.ts`). Bei sechs Familien ist das klein und hält Saldo und Anzeige auf demselben Stand.
- Datenbanktests laufen mit PGlite (Postgres im Speicher, nur Entwicklungsabhängigkeit). Dadurch braucht die CI keine Secrets.

- Rechnung: Was eine Familie schuldet, hängt nur von ihren eigenen Kreuzen ab, nie von denen der anderen. Dadurch bleiben bezahlte Anteile gültig, während andere weiter ankreuzen.

## Später (Davids Entscheidung vom 01.01.2027, erst nach dem Start)
- Gemeinsame Packliste: nur zentrale Sachen wie Grills, Campingtische, Stühle, keine Liste je Person oder Familie. Grundlage ist „Aufgaben und Mitbringen“ mit Anzahl; es fehlt nur das Übernehmen einer Liste aus einem früheren Event oder einer Vorlage.
- Essensplan je Tag und Mahlzeit mit kochender Familie. Braucht vorher mehrtägige Events (Enddatum).
