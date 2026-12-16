# Gebiet und dynamische OSM-Gebäude

## Aktueller Userflow: Suche → Tabelle → Detail

1. In `#/client-mesh` Ort oder Koordinaten eingeben. Die Übersicht zeigt eine
   kompakte shadcn-Suche und die lokale Planungstabelle.
2. Gebietsvorschau prüfen: Name, Umkreis, optional gezeichnete Grenze oder GeoJSON.
   Abbrechen legt keinen Eintrag an.
3. **Planung anlegen** erstellt eine lokale Planungszeile und öffnet direkt
   `#/client-mesh/:id`. `#/client-mesh/new` führt zur Suche.
4. Links stehen dauerhaft alle platzierten Modell-Nodes; rechts bleibt die Karte.
   **Parameter** öffnet den shadcn-Popover. Übernehmen/Neu berechnen ist explizit;
   Escape und Abbrechen verändern die gespeicherten Vorgaben nicht.
5. Zurück zur Tabelle und erneutes Öffnen bewahren Vorgaben, Datenquelle und
   Ergebnis im Arbeitsspeicher, ohne zusätzlichen Verwerfen-Dialog.

Suche, Tabelle, Cards, Badges, ScrollArea, Popover, Menüs und Dialoge verwenden
ausschließlich shadcn-Primitives. CSS beschreibt Layout und Abstände. Die
Detailkarte bleibt während Parameteränderung/Berechnung gemountet. Keine
vorausgewählte Pilotfläche, keine automatisch geladenen Pilot-Assets,
kein Modelle-/Funkdaten-Download beim Zeichnen oder Öffnen der Karte. Der Klick auf
**Berechnen** prüft und lädt passende Profile erst bei Bedarf.
Modellgewichte, numerische Formeln, private RPCs und historische Ergebnisse bleiben
unverändert. Kandidaten-/Node-/Linkvalidierung und Pakettool unterstützen jetzt
**128 Nodes**. Das alte 32-Limit war ein Laufzeitlimit, keine GNN-Architekturgrenze.

Planungsmetadaten leben im vorhandenen Zustand-Store mit Redux()/DevTools. Profile
und Ergebnisse bleiben außerhalb des Stores, an Owner, Plan-ID und Polygon gebunden.
Kein zweiter Store und keine Draft-Browserpersistenz. Beim Neuladen gehen lokale
Entwürfe verloren; beim Kontowechsel werden sie synchron gelöscht. Diese lokalen
Tabelleneinträge sind keine Postgres-Planungen. Frühere UI-Stände bleiben in `.build/`.

## Mapbox statt Overpass

Der aktive Planer verwendet **Mapbox Streets v8**, Quelle
`mapbox://mapbox.mapbox-streets-v8`, Source-Layer `building`. Mapbox GL lädt und
dekodiert die Vektorkacheln selbst. Der Planer fragt **keinen Overpass-Dienst** ab.
Die vorangegangene Private.coffee-Lösung lieferte intermittierend HTML mit einem
internen Datenbankfehler trotz HTTP 200; diese Abhängigkeit ist aus dem Userflow
entfernt. Vorherige Versuche sind lokal in `.build/` dokumentiert.

Mapbox-Gebäudedaten haben gemischte Quellen einschließlich OpenStreetMap. Sie sind
**kein reiner vollständiger OSM-Export**. Native Kachelgeometrien können an
Kachelrändern geteilt oder dupliziert sein. Es wird keine exakte Gebäudeanzahl,
Bevölkerungszahl oder vollständige Dachgeometrie behauptet. Der interne
Geometriezähler dedupliziert verfügbare Tile-IDs und prüft Überlappung mit dem
Polygon, bleibt aber reine Diagnose, kein Planungsziel.
Für die Berechnung lädt der Planer alle z16-Gebäudekacheln des Rechengebiets
direkt (`mapbox-building-tiles.ts`), unabhängig vom Kartenzoom; unter z15 lassen
die Kartenkacheln die meisten kleinen Gebäude weg. **Berechnen** wartet, bis diese
Gebäude geladen sind.

**Keine 100-km²-Grenze im Mapbox-Userflow.** Größere Polygone werden akzeptiert.
Unter **Radius oder GeoJSON** kann ein geodätischer Kreis um die Kartenmitte
gewählt werden, z. B. 50 km Radius ≈ 7.850 km² oder 1.000 km Radius. Der Kreis
wird durch 64 Kanten angenähert; bestehende Mercator-/Polygonvalidierung bleibt
erhalten. Kreise über Kartenränder/Polregionen werden nicht still zugeschnitten.

Die Gebäudeebene lädt **progressiv nach Kartenausschnitt und Zoomstufe**. Unter
Zoom 13 erscheint ein Hinweis zum Hineinzoomen statt einer falschen leeren
Gebäudemenge. Große Gebiete werden nicht in einem Voll-Download verarbeitet.
Source-Loading, Erfolg, keine sichtbaren Geometrien und Fehler sind getrennt.
Wiederholen baut nur die Gebäudesource neu auf, nicht die Karte. Tile-Ergebnisse
gehen nicht in Zustand, DevTools, Routerstate oder private Netzsnapshots.

Die Ortssuche verwendet temporäres Mapbox-Geocoding v6 nur beim Absenden,
`autocomplete=false`, `permanent=false`, `cache=no-store`, höchstens fünf Treffer.
Suchtext und IP gehen an Mapbox. Treffer bleiben ausschließlich in der geöffneten
Kartenansicht; sie werden nicht exportiert, gespeichert oder als Rechendaten benutzt.
Koordinateneingabe funktioniert lokal ohne Suchrequest. Eine Ortswahl startet
eine neue, noch unbestätigte Zeichnung. Mapbox-Abrechnung folgt dem bestehenden
Konto/Tarif; kein neuer Dienst oder Tarif wurde angelegt.

## Berechnung

**Berechnen** nutzt den originalen CNN-WASM-Worker und das zustandsabhängige GNN.
Im gebündelten Berliner Profilgebiet werden die vorbereiteten Profile geladen,
sonst baut `dynamic-mesh-source.ts` die CNN-Profile aus Mapbox-Gebäuden und
Gelände (Mapbox-DEM, sonst Copernicus) selbst. Ein Rechenbereich bleibt beim
CNN-Vertrag: 40 × 40 Zellen à 50 m, max. ca. 1,7 × 1,7 km. Ohne geladene Gebäude
(bei vorhandenem Mapbox-Token) ist die Berechnung gesperrt statt mit Ersatz-
standorten zu rechnen. Ergebnisse sind Modell-/Graphvorschläge, keine Feldfreigabe.

Das **Flächenziel** bezieht sich nur auf Außenzellen; Zellen in Gebäuden sind für
keinen Node erreichbar. Das GNN sieht unverändert die ursprüngliche Zielgröße.
**Max. Nodes** zählt nur neue Nodes; bestehende verbrauchen das Budget nicht. Der
Abbruchgrund (z. B. „Kein weiterer Standort per Funk erreichbar“) steht im Panel.

## Große Gebiete

Größere Gebiete werden im Hintergrund in 1,5-km-Bereiche aufgeteilt und
nacheinander gerechnet; die Oberfläche zeigt **ein** Gebiet, eine Node-Liste, eine
Heatmap und eine Simulation. Bereits gesetzte Nodes bis ca. 200 m jenseits einer
Bereichsgrenze gehen als feste Kontext-Nodes in den Nachbarbereich (zählen für die
Abdeckung, dürfen verlinkt werden, müssen dort aber nicht verbunden werden).
Danach werden die Bereiche zu einem Netz zusammengeführt (`area-network.ts`):

- Links über Bereichsgrenzen: gleiches Linkbudget, aber nur Gelände entlang des
  Pfads bekannt (gestrichelt). Je Node/Bereichspaar die stärksten zwei, dazu jeder
  mögliche Brückenlink zwischen noch getrennten Teilnetzen.
- Überflüssige Nodes werden entfernt, wenn das Netz zusammenbleibt und Flächen-/
  Gebäudeabdeckung um höchstens 0,5 Punkte sinken. Bestand und manuell eingefügte
  Nodes werden nie entfernt.
- Bleiben Teilnetze ohne mögliche Verbindung, zeigt das Panel „N Teilnetze“.

Browsergrenze: ca. 3.300 km² (1.500 Bereiche); bis 256 Bereichsergebnisse werden im
Speicher gehalten.

## Bestand, manuelle Nodes, Funkparameter

- **Bestand** (Tab „Bestand“): Adresse/Koordinaten suchen oder „Auf Karte setzen“.
  Der Node rastet auf das Dach darunter ein, bleibt fest und wird als B1, B2, …
  gezeigt; neue Nodes werden darum herum geplant (max. 64).
- **Node einfügen** (nach der Berechnung): fügt einen Node direkt ins Ergebnis ein.
  Nur dieser Node wird gerechnet (CNN-Abdeckung, Links zu den vorhandenen Nodes),
  alle anderen bleiben unverändert. Manuelle Nodes lassen sich wieder entfernen.
- **Funk** (Parameter): Sendertyp Long/Medium/Short Range (SF11/SF9/SF7, 250 kHz),
  Sendeleistung, Link-Reserve, max. Linkdistanz. Sie wirken auf Node-zu-Node-Links;
  die Flächenabdeckung bleibt am validierten CNN-Arbeitspunkt. Bestand oder
  abweichende Funkwerte erzwingen dynamische Profile statt des Berliner Pakets.

## Vorbereitete Profilpakete

Unter **Weitere Aktionen → Datenquelle** lassen sich weitere kompatible Pakete
prüfen und übernehmen. `prepared-mesh-source.ts` prüft unveränderte Modell-/
Profilhashes, ein 41×41-WGS84-Raster mit 50-m-Abständen, Profilbytes, feste
Frequenz 869,525 MHz, Outdoor-RX 1,5 m sowie max. 32 MiB, 128 Standorte und 8.192
Profile. Ein kompatibler Ordner kann lokal gepackt werden:

```sh
python3 scripts/pack_prepared_mesh_case.py /pfad/zum/vorbereiteten/ordner \
  .build/mein-rechenpaket.json --label "Meine Rechenquellen" --crs EPSG:25833 \
  --origin-easting 380000 --origin-northing 5818000 --include-building-proxy
```

## Verifikation

Unit-Tests decken Gebäudekachel-Dekodierung, Rechenbereichsgrenzen, Kontext-Nodes,
Zusammenführung/Brückenlinks/Bereinigung, Heatmap-Werte, Funkparameter und feste
Standorte ab. Browser-Tests decken Suche → Tabelle → Detail, Parameter, große
Gebiete als eine Fläche, Bestand, manuelles Einfügen, Simulation sowie Light/Dark
und Desktop/Mobile ab. Planungen bleiben lokale Entwürfe; es werden keine
Netzergebnisse in Postgres geschrieben und keine Migrationen geändert.
