# Erster Frontend-Ablauf

`apps/web` enthält Vite/React/TypeScript, shadcn (Radix), Lucide und Zustand.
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

Ein Zustand-Store mit `redux()`- und `devtools()`-Middleware verwaltet Szenarien,
Suche, Auswahl, UI-Tabs und Preferences. Redux Toolkit liefert nur Reducer- und
Async-Command-Hilfen; es gibt keinen zusätzlichen Redux-Store/React-Redux-Provider. DevTools
sind aktiv; Auth-Metadaten werden bereinigt. Passwörter und Tokens bleiben
außerhalb des Stores. Beim Abmelden/Userwechsel werden private Daten gelöscht;
alte asynchrone Antworten dürfen keine fremde Session wieder befüllen.

Tests: Store/Reducer, SQL-RLS/RPC, Desktop-/Mobilnavigation und tatsächliches
lokales Login → Beispielszenarien → Detail → Reload → Logout.

Die CI erzeugt den Vite-Build mit ausschließlich öffentlichen Supabase-Variablen
und veröffentlicht ihn zusammen mit der Dokumentation unter `/docs/`.

## Sidebar und Preferences

Die Navigation basiert auf dem offiziellen shadcn-Block `sidebar-04`: floating
Sidebar, mobile Sheet-Navigation, einklappbare Darstellung und Avatar-Menü unten.
Im Benutzermenü befinden sich Einstellungen und Abmelden.

`user_preferences` speichert für jeden Auth-Nutzer Theme (`dark`, `light`, `system`)
und Akzentfarbe (`lavender`, `blue`, `green`, `amber`, `rose`, `neutral`). Ein
Signup-Trigger legt Defaults an; bestehende Nutzer werden bei der Migration ergänzt.
RLS erlaubt nur Zugriff auf den eigenen Datensatz.

Einstellungen werden sofort als Vorschau angezeigt, aber erst mit „Speichern“
in Supabase geschrieben. Fehler werden als nicht gespeichert angezeigt; Reload
lädt den gespeicherten Stand. Ein Nutzerwechsel verwirft fremde/alte Antworten.
Die öffentliche Demo kann die Darstellung nur lokal ausprobieren und speichert
keine Preferences. Login/Registrierung behält den schwarzen Artwork-Hintergrund.
