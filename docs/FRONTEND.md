# Erster Frontend-Ablauf

`apps/web` enthält Vite/React/TypeScript, shadcn (Radix), Lucide und Redux Toolkit.
Die aktuelle UI ist bewusst minimal: Anmeldung, kompakte Szenarienliste und
Detailansicht mit Standorten und Funkprofil. Keine Marketing-Hero-Flächen oder
dekorativen Statistik-/Karten-Kacheln.

Art Direction: Nur Login/Registrierung verwendet einen dezenten Lo-Fi-Glyph-
Hintergrund mit langsamer CSS-Rotation. Der Workspace bleibt ohne Hintergrundbild.
Szenario-Skizzen nutzen dieselbe Pixel-Palette mit einfachen, statischen Quadraten;
ohne Satelliten oder Rotation. Die Bewegung des Auth-Artworks stellt keinen
Funkverkehr dar und lässt sich pausieren; „Bewegung reduzieren“ deaktiviert sie.

## Anmeldung und eigene Szenarien

App-Nutzer werden über Supabase Auth angemeldet. Ein Supabase-Dashboard-Konto
oder Datenbankpasswort ist kein App-Login. Nach Registrierung ist eine E-Mail-
Bestätigung erforderlich; der Cloud-Mailversand benötigt passende SMTP-Einstellungen.

Ein leerer Workspace kann über „Beispielprojekt anlegen“ drei **private,
synthetische** Szenarien erhalten. `create_example_scenarios()` ist authentifiziert,
RLS-geschützt und idempotent. `get_scenario_detail()` liefert eigene Standorte
als GeoJSON; fremde Details bleiben unzugänglich.

Die öffentliche Demo ist davon getrennt. Sie erzeugt keinen Fake-Login und
keine Cloud-Daten. Verbindungen sind nur Skizzen, keine Funkberechnung.

## Zustand und Tests

Ein Redux-Toolkit-Store verwaltet Szenarien, Suche, Auswahl und UI-Tabs. DevTools
sind aktiv; Auth-Metadaten werden bereinigt. Passwörter und Tokens bleiben
außerhalb von Redux. Beim Abmelden/Userwechsel werden private Daten gelöscht;
alte asynchrone Antworten dürfen keine fremde Session wieder befüllen.

Tests: Redux-Zustand, SQL-RLS/RPC, Desktop-/Mobilnavigation und tatsächliches
lokales Login → Beispielszenarien → Detail → Reload → Logout.

Die CI erzeugt den Vite-Build mit ausschließlich öffentlichen Supabase-Variablen
und veröffentlicht ihn zusammen mit der Dokumentation unter `/docs/`.
