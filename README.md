# Ohana

Private App für sechs befreundete Familien: Termine, Zusagen, Aufgaben und Kosten an einem Ort.

- Einstieg und Stand: [`docs/runbook.md`](docs/runbook.md)
- Auftrag Version 1: [`docs/auftraege/001.md`](docs/auftraege/001.md)
- Einrichtung: [`docs/setup.md`](docs/setup.md)
- Regeln: [`CLAUDE.md`](CLAUDE.md), [`AGENTS.md`](AGENTS.md)

```
npm ci
npm run typecheck
npm test        # Rechenlogik, RLS und Rechte gegen Postgres im Speicher
npm run build
```
