# Vertrag mit n8n

POST, JSON, Header Auth mit `x-ohana-token`. Adresse `N8N_BASE_URL`/rechnung-lesen, Token `N8N_TOKEN`.
Der Claude-Zugang liegt nur in n8n. Ausführungsdaten werden nicht gespeichert (Fotos).

## `rechnung-lesen`
Eingang: `{ "bild": "<base64>", "typ": "image/jpeg" }` (auch PNG und WebP)

Ausgang 200: `{ "lesbar": true, "lokal": "Gasthaus", "posten": [{ "name": "Bier 0,4", "anzahl": 3, "zeilenpreis": 13.5 }], "gesamt": 45.9 }`
- `zeilenpreis`: ganze Zeile in Euro, nicht der Einzelpreis.
- `gesamt`: was tatsächlich bezahlt wurde, mit Trinkgeld, falls es auf dem Beleg steht. 0, wenn nicht zu sehen.

Fehler: 400 bei ungültiger Anfrage, 502 mit `{ "fehler": "<kennung>" }`, wenn Claude nicht brauchbar antwortet.
Die App prüft jede Antwort (`parseAnswer` in `lib/receipt.ts`) und speichert erst, wenn eine Person das Formular abschickt.
