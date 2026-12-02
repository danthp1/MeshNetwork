# LoRaMesh: Funkmodell und Netzplanung

## Begriffe und Zielprotokoll

LoRa beschreibt die Funkmodulation. Ein Mesh benötigt zusätzlich ein Protokoll
für Nachbarn, Weiterleitung, Routing und Wiederholungen. **LoRaMesh** ist hier
das vom Nutzer gewünschte Ziel. Welche konkrete Implementierung gemeint ist,
ist noch offen und wird nicht durch Meshtastic ersetzt.

Beispiel zur Klärung: [LoRaMesher/LoRaMesher](https://github.com/LoRaMesher/LoRaMesher)
implementiert Distance-Vector-Routing. Es existieren auch andere Bibliotheken und
Hardwareprodukte mit ähnlichen Namen. Ein Link und eine Versionsangabe sind
notwendig, bevor Routing-Overhead, Hop-Limits und Gerätekompatibilität feststehen.

`radio_profiles.protocol_identifier`, `protocol_reference_url` und
`protocol_version` halten diese Entscheidung fest. Ohne bestätigtes Protokoll
ist das Ergebnis eine Funk-/Topologieabschätzung, keine Protokollsimulation.

## Empfehlung: zwei getrennte Ebenen

1. **Funkbewertung:** Welche gerichteten Verbindungen sind unter dokumentierten
   Annahmen möglich, unmöglich oder unsicher?
2. **Netzplanung:** Welche Standorte und Relais verbinden die geforderten Knoten
   innerhalb von Kosten-, Hop-, Redundanz- und Airtime-Grenzen?

Zu Beginn ist kein trainiertes KI-Modell nötig. Deterministische Formeln und
Graph-Algorithmen sind erklärbar und benötigen keinen GPU-Host.

## Funkprofil

Frequenz, Bandbreite, Spreading Factor, Coding Rate, Sendeleistung,
Empfängerempfindlichkeit, Antennengewinne und Kabelverluste gehen in das Modell ein.
Die Empfindlichkeit muss zum Gerät und zum gewählten SF/BW-Profil passen;
ein einziger Universalwert wäre irreführend. Alle Knoten eines MVP-Szenarios
müssen sich tatsächlich verstehen können: Frequenz, Profil und Protokoll passen
zusammen. Geometrische Nähe allein macht zwei Geräte nicht kompatibel.

### Erste Baseline

Für freie Sicht kann ein Free-Space-Link-Budget als optimistische Baseline dienen:

```text
FSPL_dB = 32.44 + 20 log10(Distanz_km) + 20 log10(Frequenz_MHz)
RSSI_dBm = TX_dBm + G_tx_dBi + G_rx_dBi - L_tx_dB - L_rx_dB - Pfadverlust_dB
LinkMargin_dB = RSSI_dBm - Empfindlichkeit_dBm
```

Null-Distanz ist ungültig. Eine Sicherheitsmarge wird getrennt bewertet, nicht
als garantierte Paket-Zustellwahrscheinlichkeit ausgegeben.

Für einen realistischeren ersten Ansatz folgt ein kalibriertes Log-Distance-
Modell. Gebäudeschnitt, Sichtlinie und Fresnel-Zone liefern zusätzliche Hinweise.
Eine pauschale Dämpfung pro Gebäude ist höchstens eine offen deklarierte Heuristik.
Gelände-/Beugungsmodelle folgen erst mit DEM-Daten und passenden Referenzen.

Fehlende Gelände-/Höheninformationen führen zu `uncertain`. Das strikte MVP wählt
nur `feasible`-Kanten aus. Auch `feasible` bedeutet „im gewählten Modell“, nicht
„garantiert im Feld“. Annahmen und Modellgrenzen bleiben am Ergebnis sichtbar.

### Airtime und Funkregeln

- Airtime aus SF, Bandbreite, Coding Rate, Präambel, CRC, Header und der **gesamten
  LoRa-Paketgröße** berechnen, nicht nur aus Nutzdaten einer Anwendung.
- Routing-, Kontroll-, ACK- und Wiederholungspakete verursachen zusätzliche Last.
- Relaislast ist die Summe ihrer eigenen und weitergeleiteten Nachrichten.
- Hoher SF erhöht Reichweite oft zulasten der Airtime und Netzkapazität.
- Duty Cycle und zulässige Leistung sind subband- und regionsabhängig.
  LBT/AFA-Regelungen sind gesondert zu prüfen.
- `max_duty_cycle = null` und `region_code = UNSPECIFIED` bedeuten ungeprüft,
  nicht uneingeschränkt zulässig.

Erste Airtime-Implementierung: etablierte LoRa-Formel für SF7–SF12 mit Tests
gegen Referenzwerte. Andere vom Datenmodell unterstützte SF-/Hardwaremodi werden
erst nach gerätespezifischer Prüfung vom Algorithmus zugelassen.

## Graph-Algorithmus

Empfohlene Bibliotheken: **NetworkX**, **Shapely** und **pyproj**. Diese sind noch
nicht installiert; sie gehören später in `meshnetwork-planner` bzw. `meshnetwork-geodata`.

1. Standorte als Knoten übernehmen; Pflichtstandorte und Kandidaten unterscheiden.
2. Räumlich plausible Paare vorfiltern, statt große Gebiete vollständig O(n²) zu prüfen.
3. Beide Funkrichtungen bewerten und mit Metriken/Unsicherheiten speichern.
4. Erreichbarkeit und minimale Hops bestimmen; getrennte Komponenten anzeigen.
5. Relaisauswahl als Steiner-Tree-/Kosten-Heuristik auf konservativ
   bidirektionalen Kanten starten. Ein MST über alle Kandidaten optimiert
   nicht automatisch die Zahl benötigter Relais.
6. Hop-Limits nach der Auswahl prüfen; unlösbare Pflichtverbindungen melden.
7. Für Redundanz alternative, möglichst knotendisjunkte Wege ergänzen und
   Artikulationspunkte aufzeigen. Ein Baum allein ist kein redundantes Mesh.
8. Protokollabhängige Weiterleitungs-/Kontrolllast abschätzen und Airtime prüfen.

Shortest Paths im Planungsgraphen sind Erreichbarkeits-/Optimierungswerkzeuge.
Sie behaupten nicht, dass die reale LoRaMesh-Firmware dieselben Wege verwendet.
Eine Simulation ihres Routingverhaltens ist ein eigener späterer Schritt.

## Validierung

Tests: Referenz-Link-Budgets, Airtime-Referenzwerte, metrische CRS,
fehlende Höhen, blockierte Sichtlinien, asymmetrische Kanten, getrennte
Komponenten, Hop-Verletzungen, Redundanz und reproduzierbare Resultate.

Feldvalidierung: RSSI/SNR und beobachtete Paket-Zustellrate für bekannte
Standorte, Funkprofile und Zeitpunkte speichern. Kalibrierung und Überprüfung
auf getrennten Messungen durchführen; nicht dieselben Daten als unabhängigen
Nachweis verwenden.
