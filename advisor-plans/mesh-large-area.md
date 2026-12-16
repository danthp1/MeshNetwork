# Große Gebiete: adaptive, budgetierte Verarbeitung

Architekturnotiz nach Nutzerfrage; **noch nicht implementiert**. Kein Modelltraining,
kein neues Backend, keine Veröffentlichung und keine Kostenfreigabe daraus ableiten.

## Zwei getrennte Aufgaben

- **Kartenanzeige (implementiert):** Mapbox lädt sichtbare Gebäudekacheln progressiv;
  Polygone und Radien sind nicht mehr auf 100 km² begrenzt.
- **Flächenweite Netzplanung (offen):** benötigt einen gebietsunabhängigen Daten-/
  Funkprofiladapter. Der eingefrorene Berliner Grid-/GNN-Vertrag darf nicht einfach
  mit weltweiten Mapbox-IDs oder fremden Rasterindizes gefüllt werden.

## Empfohlene Pipeline

1. Polygon geodätisch in grobe Zellen zerlegen, z. B. zunächst 2-km-Zellen. Zellen
   schneiden die eigentliche Gebietsmaske; die Nutzergrenze bleibt unverändert.
2. Mit einer geeigneten groben Siedlungs-/Built-up-Quelle priorisieren. Fehlende
   Daten sind **unbekannt**, nicht unbebaut. Kartographische Vereinfachung in Mapbox
   ist kein vollständiger Siedlungs- oder Bevölkerungsnachweis.
3. Adaptiv verfeinern: Bestandsstandorte immer berücksichtigen, danach bebaute und
   unsichere Zellen, wichtige Orte und mögliche Verbindungskorridore. Innerhalb
   dichter Zellen kleiner werden; bekannte leere Zellen nicht unnötig abfragen.
4. Pro feiner Zelle wenige repräsentative Kandidaten laden, z. B. ein bis drei:
   räumlich verteilt, mit realer verfügbarer Footprintgeometrie und ausdrücklichem
   Status für Höhe, Dachzugang, Gelände und Funkprofil. Keine frei erfundenen Dächer.
5. Prioritätswarteschlange mit **Arbeitsbudget statt geografischem Flächenlimit**:
   begrenzte Tile-Jobs/Bytes/Zeit und kleine Parallelität. Gebiet weiter groß lassen;
   unbearbeitete Zellen samt Grund sichtbar als unbekannt führen. Cache-Schlüssel
   müssen Quelle, Version, Zoom, Tile, Profil und Parameter enthalten.
6. Gelände-/Funkprofile nur für Kandidaten und räumlich plausible Nachbarn vorbereiten.
   Verbindungsreichweite/Top-k allein dürfen keine physikalische Machbarkeit behaupten.
   Erst validierte Profile erlauben eine passende globale Planungsversion.

## Größenordnung: ganz Deutschland

Deutschland umfasst rund 357.000 km². Eine flächendeckende 50-m-Zielauflösung
ergäbe etwa 143 Mio. Zellen (357.000 / 0,0025 km²) statt 1.600 im aktuellen
2×2-km-Paket. In 2-km-Supertiles zerlegt wären es grob 89.000 Profileinheiten,
noch ohne Überlappung und Extrakosten. Das ist keine einzelne Browserabfrage und
kein einzelner GNN-Graph.

Ein idealer Kreis mit 1,79-km-Radius bedeckt geometrisch rund 10 km². Selbst bei
unrealistischer lückenloser Flächenabdeckung wären für das Land über 35.000 Kreise
nötig. Die 128 Nodes sind ein **Laufzeitlimit je lokalem Graph**, kein Landesbudget
und keine Aussage über die GNN-Modellqualität.

## Mögliche Etappen

1. **Jetzt:** sichtbare Mapbox-Kacheln, lokale Detailplanung und nur ausdrücklich
   passende CNN-/GNN-Profile. Fehlende Profile sperren die Rechnung.
2. **Vorscreening:** landesweiten Built-up-Rasterindex bzw. regionale Geofabrik-PBFs
   kachelweise verarbeiten. Das priorisiert Orte, liefert aber keinen Funknachweis.
3. **Adaptive Profile:** 50-m-CNN-Profile in ausgewählten lokalen Fenstern um
   Kandidaten, Zielorte und Lücken erzeugen. Erst geeignete DEM- und
   Gebäudehöhenquellen binden; nicht alle Deutschland-Gebäude gleichzeitig.
4. **Kachelbudget:** begrenzte Bytes, Kandidaten, Profillaufzeit und Parallelität;
   wiederaufnehmbare Jobs und Cache nach Quelle/Version/DEM/Profil/Tile. Nicht
   bearbeitete Zellen bleiben ausdrücklich unbekannt.
5. **Regionale Graphen:** lokale Läufe mit festen Rand-/Gateway-Nodes, danach
   Verbindungen über Regionsgrenzen separat prüfen. Neue größere GNN-Zustände erst
   testen und qualifizieren; Berlin-Gewichte nicht als deutschlandweit validiert
   darstellen.
6. **Landesansicht:** Plan als grobe Regionen-/Kachelübersicht, Detailansicht pro
   Region. Nutzer wählt Abdeckungsziel und Berechnungsbudget. Eine repräsentative
   Gebäudestichprobe ist keine exakte „Prozent aller Gebäude“-Abdeckung.

## Metriken und Kosten

- Für eine Stichprobe zunächst ein klar bezeichnetes Raster-/Built-up-Ziel benutzen.
  Kein „80 % aller Gebäude versorgt“ aus wenigen repräsentativen Gebäuden ableiten.
- Bestehende Nodes nie aussortieren; notwendige Pfade und Ausfallschutz müssen nach
  der Auswahl explizit geprüft werden. Eine Heuristik ist keine Optimalitätsgarantie.
- Mapbox-Tile-/Mapload-Kontingente und Speicher-/Funkprofilkosten separat budgetieren.
  Keine automatische Vollabfrage einer Stadt oder eines Landes. Keine neue Instanz
  ohne Freigabe; öffentliche Overpass-Dienste sind kein unbegrenztes App-Backend.
