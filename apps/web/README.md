# MeshNetwork Web

## Mesh-Pilot und private Rückspeicherung

Der lokale `#/client-mesh`-Ablauf beginnt mit **Neue Planung** und führt durch
freien Polygon-Entwurf, optionale GeoJSON-/JSON-/CSV-Importe und Zielparameter.
Gebäude zählen auf Nutzerannahme als Personen-Proxy; alternativ nach Grundfläche
gewichtet. Nodes markieren Gebäude, ein Start berechnet den gesamten Vorschlag.
Nicht quellenabgedeckte Gebiete bleiben ausdrücklich nicht berechenbar.
Transparente Regeln leiten Aufgaben ab,
das GNN rankt Standorte; es ist noch kein gelerntes Objective-/Resilienzmodell.
CNN-Outdoorprofile werden wiederverwendet, Dachlinks bleiben analytisch-vorläufig.
Details/Grenzen: [CLIENT_MESH.md](CLIENT_MESH.md).
Ein expliziter Postgres-Speicherbutton ist für Funk- und Mesh-Client-Ergebnisse
implementiert; er benötigt Anmeldung und die neue private RPC-Migration.
Ergebnisse werden immer separat und `client_unverified` gespeichert.

## Browser-Funkmodell

Der öffentliche Prototyp liegt unter `#/client-radio`. Er verwendet den
unveränderten ONNX-Graphen (57.070 Bytes), ONNX Runtime Web **1.31.1 / WASM**
und einen eigenen Web Worker. Kein Python-Server, keine GPU, kein Service-Key.
Modell und Eingaben werden per SHA-256 geprüft. Die WASM-Datei ist zusätzlich
rund 14,8 MB groß und wird erst beim Start geladen; nur das Modell ist winzig.

Der vorbereitete Pilot ist **fest**: Berlin, 2×2 km, 40×40 Zellen à 50 m,
Sender bei 13.246592° E / 52.508119° N, 50 m AGL, RX 1,5 m, 869,525 MHz und
isotrope Antennen. Neue Positionen/Höhen brauchen neu erzeugte Profile. Er ist
nicht mit einem ausgewählten Nutzerszenario oder dem nativen 15-m-Feldraster
gleichzusetzen.

Unter den strikten Geometrieprüfungen sind 93 Zellen auswertbar; 1.507 bleiben
maskiert. Maskiert heißt **unbekannt/nicht auswertbar**, nicht bewiesener
Nichtempfang. OOD-/Referenzmasken bleiben unabhängig. Kein Glätten über Lücken,
keine Paketempfangswahrscheinlichkeit und keine Feldqualifikation.

Budgetänderungen rechnen nur die Ableitung neu und verwenden dieselben CNN-
Koeffizienten. Abbruch beendet den Worker; ein alter Lauf kann kein spätes
Ergebnis veröffentlichen. Große Arrays bleiben außerhalb von Zustand und
DevTools, der vorhandene Zustand-/Redux-Middleware-Store bleibt alleiniger Store.

Ergebnisse sind lokale **Client-Modellvorhersagen**, nicht serverseitig bestätigte
Radio-Cache-Artefakte. Modell-CSV enthält Quelle, Modell-/Profilhash und Budget.
Keine automatische Supabase-Speicherung oder Vermischung mit echten Feldmessungen;
die neue manuelle Rückspeicherung nutzt ausschließlich private Client-Läufe.
Die bestehende Supabase-Feldtestfunktion bleibt unverändert.

```sh
npm ci
npm run build
npm run test
npx playwright install chromium
npm run test:client
```

`predev`/`prebuild` kopieren ausschließlich die benötigten WASM-/MJS-Dateien aus
dem gepinnten npm-Paket nach `public/client-radio/runtime/`; keine CDN-Abhängigkeit.
Das vorbereitete Eingabepaket unter `public/client-radio/v1/` ist etwa 360 KB groß.
Die Python-Paritätsreferenz liegt nur in `tests/fixtures/client-radio/` und wird
**nicht** an den Browser ausgeliefert. Der Browser berechnet seine Koeffizienten
selbst. Die Referenz wurde aus denselben label-freien Profilen mit dem gefrorenen
CPU-Modell erzeugt, nicht aus einem erneut ausgewerteten geografischen Holdout.

Die Browser-Tests führen echte WASM-Inferenz aus, vergleichen alle 93 gültigen
Zellen gegen Python und prüfen Masken, Downloadfreiheit bei Budgetwechsel,
Abbruch und SHA-korrupte Eingaben. Mobile Chromium-Emulation ist kein Nachweis
auf einem echten iPhone/Safari. Die native SwiftUI-Modellintegration steht aus.

Aktueller Stand: **nur lokal, nicht veröffentlicht** (Nutzerentscheidung).
167 Web-Unit-Tests sowie je vier Browser-Prüfungen mit Entwicklungsserver und
Produktions-Build bestanden. Die maximale beobachtete Verlust-Abweichung zu
Python betrug rund `0.00000763 dB`. Das ist eine numerische Paritätsprüfung,
keine erneute Modellwahl oder geografische/physikalische Qualifikation.
Evidenz: `.build/client-radio-report.json` im Repository-Stamm.

Lokaler Aufruf auf dem Entwicklungs-Mac:
`http://127.0.0.1:5187/MeshNetwork/#/client-radio`.
Dieser Loopback-Link ist nicht direkt vom iPhone erreichbar. Für Tests dort
muss der lokale Dienst bewusst über LAN/Tailscale zugänglich gemacht werden;
Router-Ports oder öffentliches Hosting wurden nicht eingerichtet.

## Quellen und Lizenzen

- Modellgraph und Metadaten sind die eingefrorene experimentelle MeshNetwork-
  Baseline; kein neues Training oder Gewichtsumbau für den Browser.
- ONNX Runtime Web: MIT, Copyright Microsoft Corporation; Lizenztext siehe
  `public/client-radio/NOTICE.txt` und das offizielle Projekt.
- OSM: © OpenStreetMap contributors, ODbL 1.0; die OSM-abgeleiteten Pilotdaten
  stehen unter ODbL 1.0. https://www.openstreetmap.org/copyright
- Berlin DGM1: Geoportal Berlin, Datenlizenz Deutschland – Zero 2.0 laut
  ursprünglichem Quell-Descriptor; https://gdi.berlin.de/data/dgm1/atom/0.atom
  und https://www.govdata.de/dl-de/zero-2-0
- Das Paket enthält weder private Projekte noch rohe Lehrer-/Trainings-/Holdout-
  Labels. Die Vollstadt-Building-Datei und die rohe DGM-ZIP werden nicht ausgeliefert.
