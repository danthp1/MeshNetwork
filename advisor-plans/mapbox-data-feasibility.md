# Weltweite Gebäudedaten: Mapbox und OSM

Recherche am 14.12.2026. Nur Beratung, keine Implementierung oder Veröffentlichung.

## Kurzantwort

Ja, Mapbox kann weltweit Gebäudedaten darstellen und über Vektorkacheln
bereitstellen, soweit sie im jeweiligen Datensatz enthalten sind. Das ist weder
ein vollständiger Roh-OSM-Export noch eine Garantie, dass alle realen Gebäude,
Gebäudehöhen und geeignete Geländedaten vorhanden sind.

Für einen gebietsbezogenen Mesh-Planer empfiehlt sich:

**Mapbox-Karte + vollständiger regionaler OSM-Import + separat geprüfter DEM +
geprüfte Funkprofile.** Der weltweite Datenadapter ist eine eigene technische
Erweiterung, nicht eine kosmetische Änderung am UI.

## Was Mapbox tatsächlich liefert

- Mapbox Streets v8 kombiniert OSM mit weiteren offenen und proprietären Quellen.
  Es ist deshalb nicht immer möglich, einen Mapbox-Feature-Identifier als
  ursprüngliche OSM-Gebäudekennung zu behandeln.
- Der Building-Layer enthält Footprints, Gebäudetypen und teilweise Höhen.
  Große Gebäude erscheinen ab Zoom 13; ab Zoom 16 sind alle im Tileset
  enthaltenen Gebäude vorgesehen, nicht alle realen Gebäude der Welt.
- `height` ist gerundet und häufig aus `building:levels` mit 3 m je Geschoss
  abgeleitet. Fehlende/abgeleitete Werte sind keine gemessenen Dachhöhen.
- Für vollständige Geometrien sind Vektorkacheln relevant. Tilequery liefert
  maximal 50 Treffer und **nur Punktgeometrien**, nicht die Gebäude-Footprints.
  Ein großer Suchradius ist keine vollständige Polygon-Gebietsabfrage.
- Kamera-/Tile-Abfragen im Browser sind kein Beleg, dass sämtliche Gebäude des
  Planungsgebiets geladen oder vollständig rekonstruiert wurden.
- Mapbox bietet separate Geländedaten. Terrain-DEM ist SDK-gebunden; die
  dokumentierte Raster-Tiles-Route nutzt Terrain-RGB. Quellen, Auflösung und
  vertikale Bezugssysteme variieren. 0,1-m-Encoding-Schritte bedeuten nicht
  0,1-m-Messgenauigkeit oder Kompatibilität mit dem bisherigen Berliner DGM.

## OSM als Rechenbasis

Geofabrik bietet kostenlose, üblicherweise täglich aktualisierte regionale
OSM-Extrakte in PBF. Im Repository existiert bereits ein Streaming-Import:

- `packages/meshnetwork-geodata/src/meshnetwork_geodata/osm.py:100`:
  `iter_osm_buildings(snapshot_path, boundary_wgs84)` verarbeitet XML/PBF und
  filtert Geometrien nach einer WGS84-Grenze.
- `osm.py:36–49` kennzeichnet explizite Höhen und die 3-m-Geschossannahme
  getrennt; unbekannte Höhen bleiben unbekannt.
- `apps/meshnetwork-cli/src/meshnetwork_cli/geodata.py:39–43`:
  `import-buildings` ist vorhanden.
- `geodata.py:162–169`: Die Quell-URL wird dokumentiert; der Import lädt nicht
  automatisch aus dem Internet. Der Browser-Planer hat noch keinen globalen
  Gebiets-Datenbeschaffer.

Overpass kann gezielte OSM-Ausschnitte liefern, aber Instanzregeln und Limits
sind zu beachten. Der Hauptdienst rät von gewöhnlicher konsumierender App-Nutzung
ab; er ist kein pauschal kostenloser Produktions-Backend-Ersatz. Für große
Gebiete sind regionale Extrakte und lokale Verarbeitung geeigneter.

## Grenzen und nächste technische Schritte

1. Gebietsbezogenen Provider für regionale OSM-Extrakte entwerfen: lokale
   Wiederverwendung, Versions-/Quellhashes, vollständige Relations-/Gebäudeteile,
   eindeutige Hauptgebäude und keine still abgeschnittenen Gebiete.
2. Geeignete DEM-Quellen pro Region wählen und Auflösung, Datum, NoData und
   Gebäudehöhen-Unsicherheit prüfen. Nicht pauschal unbekannte Höhen ersetzen.
3. Geprüfte Profile und dynamische/gekachelte Rechengrids vorbereiten. Die
   aktuelle Browser-Integration ist auf das Berliner Pilotpaket begrenzt.
4. Funk-/Modellgrenzen beibehalten: eingefrorenes Outdoor-CNN, vorläufige
   Dachlinks, keine universelle RF-Freigabe allein durch neue Kartenquellen.
5. Mapbox-Kosten, zulässige Wiederverwendung und Attribution für den konkreten
   Datenweg prüfen. Keine neue Cloud-VM oder Veröffentlichung voraussetzen.

## Quellen

- https://docs.mapbox.com/data/tilesets/reference/mapbox-streets-v8/
- https://docs.mapbox.com/api/maps/tilequery/
- https://docs.mapbox.com/data/tilesets/reference/mapbox-terrain-dem-v1/
- https://docs.mapbox.com/data/tilesets/guides/access-elevation-data/
- https://download.geofabrik.de/
- https://wiki.openstreetmap.org/wiki/Overpass_API
