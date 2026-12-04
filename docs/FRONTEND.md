# Erster Frontend-Ablauf

`apps/web` enthält Vite/React/TypeScript, shadcn (Radix), Lucide und Zustand.
Die aktuelle UI ist bewusst minimal: Anmeldung, kompakte Szenarienliste und
Detailansicht mit 3D-Kartenviewer, Standorten und Funkprofil. Keine Marketing-
Hero-Flächen oder dekorativen Statistik-/Karten-Kacheln.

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

## 3D-Kartenviewer

Die Planungsübersicht lädt Mapbox GL JS erst, wenn ein gültiger öffentlicher
`pk.`-Token vorhanden ist. Sie verwendet Mapbox Standard mit 3D-Gebäuden,
passt den Tag-/Nachtstil an die Darstellung an und hält genau eine Karteninstanz
pro geöffneter Szenarioansicht in React-Refs. Die Basiskarte ist monochrom und
reduziert Beschriftungen, POIs, Bäume und Landmarken zugunsten einer seitlichen
3D-Gebäudeansicht. Standortauswahl, Themewechsel und neue Standortdaten
aktualisieren diese Instanz ohne Neuinitialisierung.

Im Mapbox-Viewer ersetzen hervorgehobene 3D-Baukörper die Punktmarker. Bis
eigene OSM-Gebäude importiert und per `sites.building_id` verbunden sind, wird
jeder Standort nur visuell dem nächsten gerenderten Mapbox-Gebäude zugeordnet.
Die Linien zwischen diesen Gebäudeknoten bilden einen zusammenhängenden,
illustrativen Entwurf und kein berechnetes Funkergebnis. Die Offline-
Standortskizze behält ihre statischen Quadrate.

Ein Klick auf einen zugeordneten Baukörper zeigt vier farbige, konzentrische
Signalbänder bis 600 m. Diese Fläche ist ausdrücklich eine qualitative
Interaktions- und Darstellungsvorschau. Anders als der Meshtastic Site Planner
verwendet sie noch kein ITM/Longley-Rice-Modell, kein SRTM-Geländeraster und
keine berechneten dBm-Werte. Eine belastbare Coverage-Heatmap muss später aus
versionierten Eingabedaten und einem getesteten Berechnungslauf stammen; die
Viewer-Schicht kann dessen Raster oder Iso-Konturen anschließend darstellen.

Die Karte ist nur ein Viewer. Sichtbare Mapbox-Geometrie wird weder in Zustand
kopiert noch als vollständiger OSM-Datensatz für Routing oder Funkberechnung
behandelt. Dafür werden später eigene, versionierte Analyse-Daten in Supabase
benötigt; Zustand hält dann nur den begrenzten Arbeitsausschnitt. Bei fehlendem
Token, WebGL- oder Netzwerkfehler bleibt die Standortskizze nutzbar.

## Zustand und Tests

Ein Zustand-Store mit `redux()`- und `devtools()`-Middleware verwaltet Szenarien,
Suche, Auswahl, UI-Tabs und Preferences. Redux Toolkit liefert nur Reducer- und
Async-Command-Hilfen; es gibt keinen zusätzlichen Redux-Store/React-Redux-Provider. DevTools
sind aktiv; Auth-Metadaten werden bereinigt. Passwörter und Tokens bleiben
außerhalb des Stores. Beim Abmelden/Userwechsel werden private Daten gelöscht;
alte asynchrone Antworten dürfen keine fremde Session wieder befüllen.

Tests: Store/Reducer, SQL-RLS/RPC, Desktop-/Mobilnavigation und tatsächliches
lokales Login → Beispielszenarien → Detail → Reload → Logout.

Die CI erzeugt den Vite-Build mit ausschließlich öffentlichen Supabase- und
Mapbox-Browservariablen und veröffentlicht ihn zusammen mit der Dokumentation
unter `/docs/`. Pull Requests und Browsertests verwenden keinen Live-Mapbox-Token.

## Sidebar und Preferences

Die Navigation basiert auf dem offiziellen shadcn-Block `sidebar-04`: floating
Sidebar, mobile Sheet-Navigation, einklappbare Darstellung und Avatar-Menü unten.
Im Benutzermenü befinden sich Einstellungen und Abmelden. Einstellungen öffnen
als Modal über dem aktuellen Szenario, mit eigener Navigation für Darstellung
und Konto. Die Szenario-Auswahl und URL bleiben erhalten.

`user_preferences` speichert für jeden Auth-Nutzer Theme (`dark`, `light`, `system`)
und Farbschema (`lavender`, `blue`, `green`, `amber`, `rose`, `neutral`). Der bestehende
Spaltenname `accent_color` bleibt kompatibel; der Wert wählt jetzt eine komplette
Palette für Flächen, Text, Sidebar, Rahmen, Aktionen und Fokus. Ein
Signup-Trigger legt Defaults an; bestehende Nutzer werden bei der Migration ergänzt.
RLS erlaubt nur Zugriff auf den eigenen Datensatz.

Auswahländerungen werden automatisch in Supabase gespeichert, ohne routinemäßige
Speichern-/Verwerfen-Buttons. Während eines Schreibvorgangs sind die Auswahlfelder
gesperrt, damit Änderungen nicht gegeneinander laufen. Fehler zeigen den nicht
gespeicherten Zustand und eine Wiederholen-Aktion. Reload
lädt den gespeicherten Stand. Ein Nutzerwechsel verwirft fremde/alte Antworten.
Ohne Anmeldung wird die Darstellung als validiertes Browser-Preference-Objekt
gespeichert und nach Reload wiederhergestellt; es enthält nur Modus/Farbschema,
keine Account- oder Sessiondaten. Angemeldete Nutzer speichern ihre Auswahl immer
in Supabase, auch beim Betrachten der Demo-Szenarien. Ein Browser-Guest-Cache
überschreibt niemals geladene Account-Einstellungen. Login/Registrierung behält
den schwarzen Artwork-Hintergrund.
Frühere `/settings`-Links öffnen das Modal über der Szenarienliste.
