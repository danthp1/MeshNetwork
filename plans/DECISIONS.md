# Entscheidungen und offene Punkte

## Festgelegt

| Entscheidung | Begründung |
| --- | --- |
| LoRaMesh zwischen Gebäuden | vom Nutzer bestätigtes Ziel; kein Indoor-MVP |
| Python + uv-Workspace | bestehendes Monorepo, reproduzierbare Modelle/CLI/API |
| Deterministischer Planner vor KI | erklärbar, ohne Trainingsdaten oder GPU-Host |
| OSM als Footprint-Basis | offene Gebäudedaten; Höhenqualität separat behandeln |
| 3D/DEM als eigene Datenquellen | OSM ist keine vollständige 3D-/Geländequelle |
| Supabase Auth + PostGIS + privater Storage | persistente Geodaten und Nutzerisolation |
| Ein Projekteigentümer im MVP | kleine, überprüfbare RLS statt vorzeitiger Rollenkomplexität |
| Resultate nur vom Backend beschreibbar | Browser darf Status/Funkresultate nicht fälschen |
| Immutable Eingabe-/Ergebnissnapshots | spätere Standortänderungen dürfen alte Läufe nicht umdeuten |
| GitHub Pages für das Frontend | kostenloser statischer Host, kein Serverruntime-Versprechen |
| Supabase-Projekt „MeshNetwork“ in „Uni“, Irland | vorhandene, vom Nutzer angelegte neue Instanz; Ref `ovybozhraazgetqdmezz`, Region `eu-west-1` |
| Automatischer Release von main | erfolgreiche Prüfungen → Supabase → Pages; kein Produktionszugriff aus PRs |

## Empfehlungen, noch nicht umgesetzt

- React/Vite/TypeScript + MapLibre für Karten und einfache 3D-Extrusionen.
- GitHub OAuth zuerst; E-Mail/Passwort erst mit geeignetem Mailversand.
- FastAPI auf Render Free für kleine Python-Berechnungen.
- NetworkX + Shapely + pyproj; getrennte Funk- und Topologiealgorithmen.

## Noch zu bestätigen

1. **LoRaMesh-Referenz:** Repository-/Herstellerlink und Protokollversion.
   Der Nutzer hat bestätigt, dass noch keine konkrete Implementierung gewählt ist.
   LoRaMesher, Radioenge LoRaMESH und andere ähnlich benannte Lösungen unterscheiden
   sich; kein stillschweigender Wechsel zu Meshtastic oder LoRaWAN.
2. **Funkregion und Hardware:** Land/Subband, Gerät, Antenne, Firmware und Last.
3. **Pilotgebiet:** Ort und Größe; verfügbare amtliche 3D-/DEM-Daten.
4. **Supabase Cloud:** erstes Datenmodell und Produktionskonfiguration sind deployt.
   Offen bleibt die spätere OAuth-Provider-/Frontend-Einrichtung. Das neue
   Nutzerprojekt in „Uni“ (Free bestätigt) wird statt einer weiteren Instanz verwendet.
5. **Hosting:** Render-Account sowie akzeptierte Cold Starts/Gratislimits.

Diese Entscheidungen müssen vor einer belastbaren Funkplanung getroffen werden;
sie blockieren nicht die Vorbereitung von Dokumentation und Datenbankschema.
