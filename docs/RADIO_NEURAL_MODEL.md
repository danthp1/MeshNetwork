# Funkmodell: Plan, Architektur und Komponenten

Stand: **9. Dezember 2026**. Dies ist eine experimentelle Entwicklungsarchitektur,
keine Freigabe für verlässliche reale Funkabdeckung. Die CNN-/MLP-Baseline ist
trainiert; die begrenzte AutoML-Suche wurde gestartet. Testgebiete bleiben für die abschließende Evaluation
reserviert.

## Beschlossener Ablauf

1. OSM-Gebäude und amtliches Gelände normalisieren, Herkunft/Unsicherheit erfassen.
2. Sionna RT ausschließlich offline als Lehrer verwenden.
3. Mesh-Topologie korrigieren und Labels über Raybudgets und unabhängige Seeds prüfen.
4. Instabile Labels quarantänisieren, statt sie als sichere Negativlabels zu verwenden.
5. Aus der Geometrie räumliche Profile und skalare Merkmale erzeugen.
6. Einen kleinen **1D-Profil-CNN + MLP** als nachvollziehbare Baseline trainieren.
7. Danach optional eine begrenzte AutoML-/Optuna-Suche auf Entwicklungsdaten.
8. Modell und Schwelle einfrieren; neue Testgebiete genau einmal abschließend bewerten.
9. Erst später reale Hardware-/Antennenmessungen und Feldkalibrierung ergänzen.

Standortwahl und Topologie werden **nicht** als Teil des Funkmodells gelernt.
Die Gebäudeauswahl erfolgt später durch einen separaten Planner, ohne manuell
vordefinierte Relaisstandorte oder eine separate Relais-Geräteklasse.

## Komponenten und Zuständigkeiten

| Komponente | Aufgabe | Status |
| --- | --- | --- |
| React/Vite-Frontend | Projekte, Szenarien, Darstellung und Präferenzen | Vorhanden |
| Zustand mit Redux-/DevTools-Middleware | Globale Vorschau-/Workspace-Zustände | Vorhanden; keine Tokens/Passwörter in State oder Aktionen |
| Supabase Auth/Postgres/RLS | Authentifizierung, persistente Nutzerpräferenzen und Eigentumsschutz | Vorhanden |
| Geodatenadapter | OSM, Grenzen, CRS, amtliches Gelände und Herkunfts-Hashes | Lokal experimentell implementiert |
| Sionna-Referenzgenerator | Physikalische Simulationslabels, keine Standortoptimierung | Lokal implementiert |
| Referenz-Qualitätsprüfung | Seed-/Budget-Konsistenz, eindeutige Pfade, Quarantäne | Lokal implementiert; Gesamtprüfung noch nicht bestanden |
| Profilgenerator | Höhen-/Hindernisprofile und zusätzliche Geometriemerkmale | Lokal für 92.279 qualifizierte Referenzen erzeugt |
| Datenprüfung und Samplinggewichte | Duplikate, Einheiten, Split-Leakage und ausgewogene Trainingsverluste | Prüfung bestanden; keine Originaldaten verändert |
| CNN-/MLP-Student | Schnelle Verlust-/Abdeckungsschätzung | Baseline trainiert; finale Tests noch geschlossen |
| ONNX-Inferenz | Kleine portable Modellgraphen, ohne PyTorch oder Sionna zur Laufzeit | Experimentelle Implementierung |
| Planner | Gebäude auswählen, Funkkanten und zusammenhängendes Netz optimieren | Separater lokaler Entwicklungsbaustein |
| FastAPI-Dienst | Autorisierte, begrenzte Import-/Berechnungsschnittstelle | Geplant; kein produktiver Trainingsdienst |

Die Oberfläche behält statische quadratische Szenariomarker. Animationen bleiben
auf Login/Registrierung beschränkt und müssen pausierbar bzw. reduziert sein.
Persistierte Präferenzen gehören in `user_preferences`, nicht ausschließlich in
Browser-/Zustand-Zustand. Datenbankmigrationen werden ergänzt, nicht verändert.

## Datenstand und Labelqualität

Der neue Referenzbestand enthält **119.040 Punktreferenzen aus 30 Gebieten**,
darunter 12 neu ausgewählte Gebiete. Die Gebietsmitten wurden vor der Simulation
mindestens 4 km voneinander und von vorherigen Pilotgebieten getrennt ausgewählt.
Bereits betrachtete Gebiete wurden nur dem Entwicklungs-/Trainingspool zugeordnet.

| Status | Punkte |
| --- | ---: |
| Stabil gefundene Sionna-Pfade | 82.262 |
| Wiederholt kein Sionna-Pfad gefunden | 10.017 |
| Ungeklärt und vom Training ausgeschlossen | 26.761 |
| Qualifizierter Bestand | **92.279** |

„Kein Sionna-Pfad gefunden“ ist ein Simulationsnegativ, **kein Nachweis unmöglichen
LoRa-Empfangs**. Die Gesamt-Referenzprüfung bleibt fehlgeschlagen: Alle 30 Gebiete
enthalten noch ungeklärte Blöcke. Die gefilterten Labels sind nicht gleichbedeutend
mit einer vollständigen oder vermessenen Funkkarte.

| Split | Gebiete | Qualifizierte Punkte |
| --- | ---: | ---: |
| Training | 21 | 64.548 |
| Validierung | 3 | 6.363 |
| Kalibrierung | 3 | 11.734 |
| Abschließender Test | 3 | 9.634 |

Die Testgebiete wurden noch nicht am neuen Studenten ausgewertet. Bei einer
späteren Evaluation müssen ausgeschlossene Referenzen und die geringe Zahl
unabhängiger geografischer Gebiete neben den Modellmetriken berichtet werden.

### Datenbereinigung und Aufbereitung

Die technische Prüfung des qualifizierten Bestands ergab keine doppelten
Sample-IDs oder physischen Fälle, keine widersprüchlichen Labels, keine
festgestellten Distanz-/FSPL-Einheitenfehler und keine physische Split-Leakage.
Profile und skalare Eingaben sind endlich; Belegungs-/Unsicherheitskanäle sind
binär. Die Originaldaten wurden dabei nicht verändert.

47,6 % der qualifizierten Punkte stammen aus synthetischen Senderhöhen über
75 m. Deshalb verwendet das Baseline-Training begrenzte Verlustgewichte nach
Gebiet und Höhenszenario, statt leichte Hochantennen-Fälle dominieren zu lassen.
Die Gewichte werden nur aus Trainingszeilen berechnet. Normalisierungsparameter
stammen ebenfalls ausschließlich aus dem Trainingssplit.

Diese Prüfung ersetzt keine Feldkalibrierung und erklärt ungeklärte Referenzen
nicht zu korrekten Labels. Gültige stark abgeschattete Fälle werden nicht als
„Ausreißer“ gelöscht; fehlende Pfadverluste werden nicht als null aufgefüllt.

## Modellarchitektur

```text
OSM-Gebäude + Gelände + Sender-/Empfängerpositionen
                         |
           räumliches Profil + 16 skalare Merkmale
                         |
     +-------------------+-------------------+
     |                                       |
  1D-CNN                                  MLP
  6 × 128 Werte                           16 Eingaben
  Conv 6→16→24→24                         16→32→32
  Mittelwert- und Max-Pooling              ReLU
     |                                       |
     +---------- gemeinsame Merkmale --------+
                         |
                       80→64→32→3
                         |
          FSPL-Residual / Pfadscore / Übergangsskala
                         |
   Verlustschätzung + Hardware-Linkbudget → Abdeckungsscore
```

Die Architektur bleibt klein; Ziel ist deutlich unter 50.000 Parametern für die
Baseline. Größere Varianten dürfen nur nach gemessenem Genauigkeits-/Laufzeitgewinn
gewählt werden. Ein U-Net oder Transformer wird hier noch nicht eingesetzt.

### Profilkanäle

128 gleichmäßig verteilte Positionen auf der Sender-Empfänger-Strecke beschreiben:

1. Gelände-Freihöhe gegenüber der direkten Verbindung.
2. Dach-/Hindernis-Freihöhe gegenüber der direkten Verbindung.
3. Gebäude-Belegung.
4. Kennzeichnung angenommener Gebäudehöhen.
5. Frequenzabhängige, normierte Fresnel-Freihöhe.
6. Relative Streckenposition.

Das Geländeprofil verwendet die Dreiecksinterpolation des Lehrer-Meshes.
Die Gebäudedachoberfläche ist ein ungefähr 5-m-Raster aus denselben extrudierten
OSM-Flächen. Das ist eine geometrische Näherung, kein vollständiges 3D-Modell.

### Skalare Merkmale

Die Eingaben enthalten Distanz, Frequenz, Antennenhöhen, Gebäudeanzahl,
Beugungsverlust, minimale Freihöhe, Senderdachkanten-Beugung und FSPL. Ergänzt
werden profilbasierte Dach-Freihöhe, Austrittsposition aus der Dach-/Gebäudestruktur,
Gebäudeanteil, Fresnel-Abschattung, maximale/mittlere Hindernishöhenüberschreitung
und Anteil angenommener Höhen. Die Zusatzmerkmale sind Näherungen, keine
gemessenen Installationsdaten.

### Hardware und Ausgaben

Der Verlustkopf lernt eine Abweichung von FSPL. Sendeleistung verändert deshalb
nicht künstlich den physikalischen Pfadverlust. Sendeleistung, Antennengewinne,
Kabelverluste, Empfängerempfindlichkeit und Mindestmarge bestimmen separat das
verfügbare Linkbudget.

Der Abdeckungsscore kombiniert den Sionna-Pfadscore mit einer weichen
Verlust-/Budget-Grenze. Er ist bei gleicher Geometrie monoton im Linkbudget:
mehr verfügbare Leistung darf nicht weniger vorhergesagte Abdeckung erzeugen.
Die Übergangsskala ist **keine feldkalibrierte Unsicherheit**; der Score ist
**keine Paketempfangswahrscheinlichkeit**. Empirische Simulationsintervalle und
Außerhalb-des-Trainingsbereichs-Kennzeichnungen werden separat ausgegeben.

Der jetzige Datensatz deckt 869,525 MHz, isotrope Antennen und teilweise
angenommene Materialien/Höhen ab. Andere Antennendiagramme oder Frequenzen
benötigen passende Referenzen. Empfangs-/Sendehöhen sind veränderbare geometrische
Eingaben; dafür müssen die Profile entsprechend neu berechnet werden.

Pilot: Heltec WiFi LoRa 32 V3 mit SX1262 und Meshtastic `EU_868` /
`MEDIUM_FAST` (SF9, 250 kHz, CR4/5). Konkrete stabile Firmware, Antenne und
gemessene Empfängerempfindlichkeit sind noch zu bestätigen. LoRaMesher bleibt
ein separater späterer Vergleich, nicht interoperabel mit Meshtastic.

## Training, AutoML und Qualitätsvertrag

Die Baseline nutzt deterministisches CPU-Training, FSPL-Residualfehler,
Pfadklassifikation und budgetabhängige Abdeckungsfehler. Mehrere Negativgewichte
werden ausschließlich auf Validierung verglichen. Die abschließende Schwelle
wird auf Kalibrierung gewählt, aber nur unter Betriebspunkten, die auch die
Validierungs-Abdeckungsgrenzen erfüllen. Das verhindert eine zu großzügige
Kalibrierungsschwelle, die bekannte Entwicklungsszenen verschlechtert.

AutoML ist eine **begrenzte Hyperparametersuche**, kein Ersatz für Referenzqualität:
Die gestartete Optuna-Suche umfasst acht Versuche mit höchstens 24 Epochen,
Lernraten 0,0001–0,003, Breitenfaktoren 0,5/0,75/1 und Negativgewichten 1–8.
Der bereits trainierte Baseline-Checkpoint wird als Kandidat wiederverwendet,
nicht nochmals trainiert.
Ein klares Trial-/Zeitbudget, geografische Entwicklungs-Splits und feste Ziele
begrenzen die Suche. Die abschließenden Testgebiete bleiben während Baseline und
AutoML geschlossen; ein wiederholt betrachteter Test wäre nur noch diagnostisch.

| Messgröße | Ziel |
| --- | ---: |
| Falsche Zusagen: FP / (TP + FP) | ≤ 5 % |
| Recall: TP / (TP + FN) | ≥ 80 % |
| Pfadverlust-MAE auf gültigen Verlustlabels | ≤ 8 dB |
| P95-Inferenz für 1.600 vorbereitete Punkte | ≤ 100 ms |
| Positive Vorhersagen im ausgewerteten Split | ≥ 20 |

Laufzeit ohne Geometrieaufbereitung/I/O ist keine End-to-End-Garantie. Ziele auf
gefilterten Sionna-Referenzen sind keine Aussage über unbekannte Punkte oder
reale populationsgewichtete Funkversorgung. BLE/WLAN-Nahversorgung bleibt eine
separate Annahme, nicht der Nachweis LoRa-Abdeckung für Menschen.

## Artefakte, Komponentenpfade und Betrieb

### CNN-/MLP-Baseline auf Entwicklungsszenen

Die Baseline hat **13.155 Parameter**, einen etwa **57 KB** großen ONNX-Graphen
und lokal **10,8 ms P95-Inferenz für 1.600 vorbereitete Punkte**. Die ursprüngliche
reine Kalibrierungsschwelle 0,13 war auf Validierung zu großzügig. Der neue,
gemeinsam geprüfte Betriebspunkt ist **0,39**:

| Entwicklungssplit | Recall | Falsche Zusagen | Pfadverlust-MAE |
| --- | ---: | ---: | ---: |
| Validierung | 98,18 % | 4,99 % | 3,31 dB |
| Kalibrierung | 96,54 % | 2,02 % | 3,04 dB |

Diese Zahlen beziehen sich auf qualifizierte Referenzpunkte und die bekannten
Entwicklungsszenen. Sie sind **keine unabhängigen Test- oder Feldzahlen** und
keine Modellfreigabe. Die AutoML-Suche und die abschließende Testauswertung sind
separate Schritte; die Testgebiete bleiben bis zur endgültigen Modellwahl geschlossen.

Die lokale experimentelle Implementierung liegt in `packages/meshnetwork-radio`:

| Datei/Komponente | Verantwortung |
| --- | --- |
| `reference.py`, `reference_quality.py` | Lehrer-Geometrie, Pfadsimulation, Qualität |
| `reference_cache.py`, `reference_storage.py` | sichere Checkpoints, Wiederaufnahme, Export |
| `neural_features.py` | Profil-/Merkmalscache mit Herkunfts-Hashes |
| `neural_audit.py` | Datenprüfung und Trainingsgewichte, ohne Labeländerung |
| `neural.py` | CNN/MLP, begrenzte AutoML-Suche, Betriebspunktprüfung, ONNX und Inferenz |
| CLI `prepare-neural-radio-features` | reproduzierbare Geometrieeingaben erzeugen |
| CLI `train-neural-radio --defer-test` | Baseline trainieren, Test zurückhalten |
| CLI `calibrate-neural-radio` | Betriebspunkt auf Entwicklungssplits prüfen |
| CLI `predict-neural-radio` | portable experimentelle Vorhersagen |

Trainingsprofile werden als NPY-Dateien mit JSON-Index/Hashes gespeichert.
Modellgraphen werden als ONNX plus validierter JSON-Metadatei exportiert. Die
Inferenz benötigt weder PyTorch noch Sionna und lädt keine Pickle-Objekte.
Trainingsdaten liegen lokal unter `.build/`, sind nicht Git-versioniert und
werden nicht automatisch zu Supabase oder Hugging Face hochgeladen.

Vor einer produktiven Modellfreigabe fehlen weiterhin Referenzstabilität in
schwierigen Fällen, echte Antennen-/Empfindlichkeitsdaten und Feldmessungen.
Bis dahin bleibt `release_status="experimental"`; die analytische Rückfallebene
und deren Unsicherheitskennzeichnung dürfen nicht durch bestätigte Coverage-
Behauptungen ersetzt werden. Dokumentation veröffentlichen ist **keine**
Modellfreigabe oder automatische Aktivierung im Frontend.
