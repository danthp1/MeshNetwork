# Zielarchitektur und Monorepo

## Verantwortlichkeiten

```text
Browser: React/Vite + MapLibre (GitHub Pages)
  ├── Supabase Auth: Login / Session
  ├── Supabase Data API: eigene Projekte und editierbare Planungsparameter
  ├── Supabase Storage: autorisierte Downloads privater Geometriedateien
  └── Python/FastAPI: Gebäudeimport, GeoJSON und begrenzte Berechnungen
        ├── LoRaMesh-Planungsbibliothek
        └── Supabase Postgres/PostGIS + Storage: Eingaben und Ergebnisse
```

GitHub Pages führt keine Python-Prozesse, API-Routen oder geheimen Servercode aus.
Das Frontend spricht andere Dienste über HTTPS an.

## Verzeichnisstruktur

```text
apps/
  meshnetwork-cli/          vorhanden: Python-CLI
  meshnetwork-api/          geplant: FastAPI, JWT-Prüfung, Import und Berechnung
  web/                     vorhanden: React/Vite, Zustand, Login, Szenarien und Preferences
packages/
  meshnetwork-core/         vorhanden: gemeinsame Python-Basis
  meshnetwork-geodata/      geplant: OSM/3D/DEM-Normalisierung und CRS
  meshnetwork-planner/      geplant: Funkmodell und Graph-Optimierung
docs/                      stabile Projekt- und Architekturinformationen
plans/                     Roadmap, Entscheidungen und offene Punkte
supabase/
  config.toml              lokale Dienste und Auth-Konfiguration
  migrations/              versioniertes Datenmodell
  tests/database/          pgTAP-Schema- und RLS-Tests
scripts/supabase            Wrapper für die versionierte Supabase CLI
```

Nur vorhandene Python-Pakete gehören derzeit zum uv-Workspace. Vor dem Anlegen
von `apps/web` muss `[tool.uv.workspace].exclude = ["apps/web"]` gesetzt werden:
das Node-Frontend ist kein Python-Workspace-Mitglied. Das Frontend bekommt dann
ein eigenes `package.json` und einen npm-Lockfile; Python behält `uv.lock`.

Die Planungsbibliothek darf weder FastAPI noch Supabase voraussetzen. Dieselben
Eingaben sollen per CLI, API und in Tests berechnet werden können.

## Datenfluss

1. Der Browser erstellt private Projekt-/Szenario-Eingaben mit Nutzer-JWT.
2. Die API prüft JWT und Projekteigentümer, bevor sie privilegierte Zugriffe nutzt.
3. Ein Import speichert Herkunft/Lizenz, normalisierte Geometrie und Höhenquellen.
4. Eine Berechnung übernimmt einen vollständigen, kanonischen Eingabe-Snapshot.
5. Der Planner berechnet gerichtete Funkkanten und eine vorgeschlagene Topologie.
6. Ein vertrauenswürdiger Dienst speichert historische Knoten/Kanten und Metriken.
7. Erst nach vollständigem Speichern erhält der Lauf den Status `succeeded`.

Berechnungen des MVP werden begrenzt und innerhalb einer HTTP-Anfrage ausgeführt.
Ein `queued`-Datensatz allein ist noch keine funktionierende Job-Queue. Größere
Jobs benötigen später Leases, Wiederaufnahme und einen geeigneten Worker-Host.

## Geometrie und 3D

- Speicherung: PostGIS-Geometrie in EPSG:4326, Länge vor Breite.
- Berechnung: lokales metrisches CRS bzw. geodätische Distanzen, niemals Meter
  direkt aus Longitude-/Latitude-Differenzen ableiten.
- Höhen: Meter über einer dokumentierten vertikalen Referenz; konvertierte
  amtliche Daten müssen ihr horizontales und vertikales CRS dokumentieren.
- Antennenhöhe absolut = Geländehöhe + Montagehöhe über dem Boden.
  Eine Montagehöhe auf dem Dach enthält die Gebäudehöhe bereits.
- API/Frontend: GeoJSON statt interner PostGIS-WKB-Darstellung.
- Kleine 3D-/DEM-Dateien: privater Storage; große regionale Daten extern streamen
  oder auf den tatsächlich benötigten Ausschnitt reduzieren.

OSM-Relationen, Löcher, Multipolygone und Gebäudeteile müssen beim Import erhalten
bleiben. Ein einfaches Zentroid ist nicht immer ein geeigneter Punkt auf einem Dach.

## Geplante API-Verträge

Alle folgenden Routen sind **geplant, noch nicht implementiert**:

| Route | Aufgabe |
| --- | --- |
| `GET /health` | Dienststatus ohne private Informationen |
| `POST /projects/{id}/imports/osm` | begrenztes Gebiet importieren |
| `GET /projects/{id}/buildings` | paginiertes GeoJSON |
| `POST /projects/{id}/runs` | Eigentum prüfen, Snapshot bilden, begrenzt berechnen |
| `GET /projects/{id}/runs/{run_id}` | Ergebnis und Warnungen lesen |
| `DELETE /projects/{id}` | Dateien bereinigen, danach Projektdaten löschen |

Import-URLs und Datenmengen werden eingeschränkt, um SSRF, unbegrenzte Downloads
und übermäßige Rechenkosten zu verhindern. Jede Route arbeitet mit Projektfilter,
nicht nur mit einer beliebigen vom Browser übergebenen Objekt-ID.
