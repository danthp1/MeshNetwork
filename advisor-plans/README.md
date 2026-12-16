# Lokale UX-/Advisor-Pläne

Erstellt 2026-12-14 nach eigenständigen Source-/Screenshot-Reads. `plans/` gehört dem allgemeinen Projektfahrplan und Profilkonfigurationen; nichts davon überschrieben. Keine Implementierung, Tests, Uploads oder Veröffentlichung durch diesen Audit.

| Plan | Empfehlung | Priorität | Aufwand | Abhängigkeit | Status |
|---|---|---|---|---|---|
| [001](001-mesh-planner-ux-redesign.md) | Ein Kartenarbeitsplatz statt Dreischritt-Wizard; vier Vorgaben, optionale Imports, ehrliches Resultat | P1 | M | Keine; weltweite Datenquelle separat | DONE – lokal isoliert umgesetzt und vom Reviewer geprüft; nicht zusammengeführt |

## Geprüfte Begleitnotizen

- [Mapbox-/OSM-Datenverfügbarkeit](mapbox-data-feasibility.md): weltweite
  Vektordaten, Tilequery-Grenzen, regionale OSM-Extrakte und fehlende
  gebietsbezogene Profilvorbereitung. Keine Implementierungsfreigabe.
- Parent-Review von Plan001: sieben Source-/Screenshotbefunde bestätigt,
  25 Baselinehashes passend. Coverage-Toggle, privates Auth-Testfixture und
  getrenntes Router-Risikogate wurden präzisiert. Source bleibt unverändert.

## Ausführung

Nur diesen einen Plan ausführen, nach gesondertem Implementierungsauftrag. Zuerst SHA256 des **lokalen uncommitted Arbeitsstands** prüfen; HEAD `06ba8ca` allein ist keine ausreichende Baseline. Reihenfolge: Verträge/Tests → Karten-Lifecycle → Arbeitsplatz/Import → Ergebnis/Save → Navigationguard → lokale Abnahme. STOP-Bedingungen gelten; keine automatische Scopeerweiterung.

## Erwogen und verworfen / vertagt

- Optionaler Import als Pflicht-Wizardschritt: unnötiger Kontextwechsel; stattdessen Dialog auf derselben Karte.
- Strategiepicker „Korridor/Abdeckung/Redundanz“: bestehende automatische Aufgabenableitung beibehalten.
- Mapbox-Tiles als weltweite Rechendaten oder stilles Pilotclipping: fachlich falsch; Sourcequalifikation bleibt zwingend.
- Neue RF-/Indoor-/Personenmodelle und automatische Entwurfspeicherung: ausdrücklich außerhalb dieses UX-Plans.
- Ownerpurge für bequemes Login abschalten: unsicher. Anonym Export plus ausdrücklicher Login-Verlustdialog; nahtlose Wiederaufnahme gesondert planen.

Statuswerte: TODO | IN PROGRESS | DONE | BLOCKED (mit Grund). Keine GitHub-Issues/Figma-Dateien angelegt.

## Reviewer-Abnahme

Alle fünf Gates erneut bestanden: Build, 217 Unit-Tests, Lint, Format und
30 Previewfälle. Zwei echte Auth-Fälle übersprungen. Echter Mapbox-Test auf
http://127.0.0.1:5191/MeshNetwork/#/client-mesh bestanden. Originalworkspace,
Modelle, DB/Core/Store/Auth/Parser/config/primitives unverändert. Keine Commits,
Veröffentlichung oder Zusammenführung. Vier bestehende und zwei lokale React-
Lintwarnungen ohne Fehler. Belege `.build/ux-review-*`; echte Auth/RLS-Release-
Abnahme bleibt separat. Lokale UX-Abnahme, keine wissenschaftliche Qualifikation.
