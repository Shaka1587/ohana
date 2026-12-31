# Regeln für KI-Agenten (Claude Code, Codex)

Hinweis: `next dev` legt eine eigene `AGENTS.md` an, wenn keine existiert. Diese Datei ersetzt sie bewusst.

## Kontext
- Private Web-App (Next.js auf Vercel, Neon Postgres und Neon Auth) für sechs Familien. Eine Installation = eine Gruppe.
- Zugriffsklasse C: eigenes Konto je Erwachsenem, Registrierung aus. Alle freigeschalteten Personen dürfen alles lesen (bewusst). Schreibrechte sind eingeschränkt.
- `app_user` hat auf `expenses`, `shares`, `settlements`, `transfers` nur Leserechte. Geschrieben wird über `SECURITY DEFINER`-Funktionen, die Rechte und Summen prüfen.

## Code Review Rules
Melde nur Probleme mit echter Auswirkung.

### P0 – blockiert den Merge
- Die App verbindet sich als `neondb_owner` oder einer anderen Rolle mit `BYPASSRLS`, oder die Prüfung dagegen fällt weg.
- Die User-ID für `app.user_id` stammt nicht ausschließlich aus der geprüften Sitzung, oder `set_config` gilt über die Transaktion hinaus.
- Eine Seite, Aktion, Route oder Datenbankfunktion liefert oder ändert Daten ohne aktive Person.
- RLS, Rechte oder Tests werden gelockert oder übersprungen; eine Tabelle ohne erzwungene RLS kommt hinzu.
- Eine Familie kann die eigene Schuld selbst abhaken, oder ein Anteil kann doppelt bezahlt werden.
- Secrets, Mailadressen, Login-Codes, echte Namen oder Beträge landen im Repo, in Logs oder Fehlermeldungen.
- Eine Weiterleitung nach dem Login kann auf fremde Hosts oder beliebige Pfade zeigen.

### P1 – vor dem Merge klären
- Abweichung von Referenzwerten R1–R7 oder Abnahmekriterien; Erwartungswerte an fehlerhaften Code angepasst.
- Falsche Beträge, Summen ungleich 0, verlorene oder doppelte Cent.
- Fehler werden still verschluckt, ohne Logzeile (ohne Eingaben).
- Neue Abhängigkeiten ohne Begründung oder mit bekannten Lücken (high/critical).

### Review-Runden
- Runde 1–3: alle P0 und P1 im PR beheben. Ab Runde 4 blockieren nur noch P0, falsche Zahlen und Sicherheit; der Rest kommt in `docs/tech-debt.md`.

### Nicht melden
- Formatierung, Benennung, Kommentarstil, Vorschläge außerhalb des Auftrags.
