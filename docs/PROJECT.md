# MeshNetwork: LoRaMesh zwischen Gebäuden planen

## Zweck

Wir untersuchen, wie ein **LoRaMesh-Netz zwischen Gebäuden** aufgebaut werden
kann. Gebäudedaten, Höhen und mögliche Antennenstandorte sollen helfen,
Funkverbindungen und geeignete Relaisstandorte vor einer Installation zu bewerten.

Das Ergebnis ist eine interaktive Planungs- und Forschungsanwendung, keine
Garantie für Funkabdeckung und keine Steuerung realer Funkgeräte.

## Nutzer und Arbeitsablauf

Eine planende Person:

1. Meldet sich an und erstellt ein privates Projekt für ein Untersuchungsgebiet.
2. Importiert OSM-Gebäude; ergänzt bei Bedarf offizielle 3D- und Geländedaten.
3. Markiert zu verbindende Gebäude und mögliche Antennen-/Relaisstandorte.
4. Wählt ein LoRaMesh-Funkprofil und dokumentierte Annahmen.
5. Berechnet mögliche Verbindungen und eine vorgeschlagene Topologie.
6. Betrachtet Gebäude und Verbindungen auf einer Karte mit 3D-Darstellung.
7. Vergleicht Szenarien und speichert Ergebnisse samt Eingaben und Modellversion.
8. Ergänzt später Messungen, um die Vorhersagen zu überprüfen.

## MVP

- Outdoor-Verbindungen zwischen Gebäuden, keine Indoor-Ausbreitung.
- Ein kleines Gebiet: zunächst maximal 4 km², 2.000 Gebäudeflächen und 50 Standorte.
- Ein gemeinsames, kompatibles LoRaMesh-Funkprofil pro Szenario.
- OSM-Footprints und einfache Gebäudeextrusionen; Höhe/Höhenquelle sichtbar.
- Manuelle Antennenstandorte und explizite Antennen-/Geländehöhen.
- Link-Budget, Unsicherheiten und Graph-Erreichbarkeit.
- Relaisvorschläge, Hop-Limits und konservative Airtime-Bewertung.
- Supabase-Login, private Projekte und dauerhaft gespeicherte Planungsstände.

Die Größenlimits sind vorgeschlagene Startgrenzen, keine bereits implementierten
Serverlimits. Nach Benchmarks werden sie angepasst.

## Wichtige Grenzen

- OSM enthält normalerweise keine vollständigen 3D-Gebäudemodelle. Footprints,
  `height`, `building:levels` und `building:part` reichen oft nur für grobe Modelle.
- OSM-Gebäudehöhe ist nicht die Geländehöhe über dem Meeresspiegel.
- Fehlende Höhen, Gelände, Vegetation, Reflexionen und Störungen dürfen nicht
  stillschweigend als bekannt oder freie Sicht behandelt werden.
- Eine geometrisch sichtbare Verbindung ist nicht automatisch zuverlässig.
- LoRaMesh ist nicht LoRaWAN: LoRaWAN wird nicht als Mesh-Netz modelliert.
- Das konkrete LoRaMesh-Projekt/Protokoll und seine Version müssen noch bestätigt
  werden; Meshtastic wird nicht als Zielprotokoll vorausgesetzt.
- Funkregion, Subband, Leistung und Duty-Cycle-Regeln müssen vor realem Betrieb
  geprüft werden. Es gibt keine pauschale Annahme „868 MHz ist immer zulässig“.

## Erfolgskriterien

Ein Nutzer kann ein kleines Gebiet importieren, Standorte setzen und ein
nachvollziehbares Ergebnis erneut aufrufen. Jede ausgewählte Verbindung zeigt
Funkparameter, Distanz, Modellbewertung und Annahmen. Ein zweiter Nutzer kann
weder Projekt noch Dateien oder Ergebnisse des ersten Nutzers sehen.

Vor einem praktischen Einsatz werden Vorhersagen mit Messungen auf einem kleinen
Testnetz verglichen. Für unbekannte Daten bleibt die Darstellung ausdrücklich
„unsicher“, nicht „funktioniert“.
