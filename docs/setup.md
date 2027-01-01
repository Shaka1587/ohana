# Einrichtung

Nur Namen und IDs, keine Passwörter oder Verbindungsadressen mit Passwort.

## Neon
- Projekt `ohana` (`red-bread-31544131`), Frankfurt, Postgres 17.
- Branches: `production` (`br-small-dust-bge4v2e7`) und `ci` (`br-little-moon-bg1lzoyc`, nur erfundene Familien, für Vorschauen).
- `app_user`: Rolle der App, ohne `BYPASSRLS`. Eigenes Passwort je Branch, von David in der Neon-Konsole erzeugt. Eine per SQL angelegte Rolle braucht vorher ein erstes Passwort per SQL, sonst scheitert „Reset password“.
- `neondb_owner` nur für Migrationen durch Claude.
- Neon Auth auf beiden Branches: Code per Mail, Registrierung aus, Google-Anmeldung entfernt (01.01.2027). Davids Konto braucht dort zusätzlich die Rolle `admin`, damit er Personen freischalten kann.

## Variablen (Vercel)
| Name | Inhalt | Wer |
| --- | --- | --- |
| `DATABASE_URL` | app_user ohne Passwort, je Umgebung der passende Branch | Claude |
| `DATABASE_PASSWORD` | Passwort von app_user | David |
| `NEON_AUTH_BASE_URL` | Auth-Adresse des Branches | Claude |
| `APP_NAME`, `APP_SHORT_NAME` | Name der Gruppe und Kurzform, bewusst nicht im Repo | Claude |

Der Schlüssel für die Session-Cookies wird aus `DATABASE_PASSWORD` abgeleitet (`lib/auth/server.ts`). Ein neues Passwort meldet alle ab.

## Rechnungen lesen (Vercel AI Gateway)
Kein Schlüssel nötig: Die App meldet sich mit dem Token an, das Vercel jeder Anfrage mitgibt (`x-vercel-oidc-token`). Modelle und Reihenfolge stehen in `lib/receipt.ts`. Im Log steht bei Problemen `[rechnung-lesen] … grund=http-…`: `403:customer_verification_required` heißt, dass im Vercel-Konto kein Zahlungsmittel hinterlegt ist. Jedes andere 402 oder 403: Guthaben oder Freischaltung des Modells fehlt.

## Migrationen
`db/migrations/` spielt Claude ein, erst auf `ci`, nach dem Merge auf `production`. `db/seed/ci.sql` kommt nur auf `ci`.
