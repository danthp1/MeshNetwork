# Umsetzungsplan

Status: Datenbankgrundlage und GitOps-Release sind live; die Anwendung ist noch kein fertiger Planner.
Jeder Schritt liefert eine prüfbare, kleine Erweiterung.

## 0 — Projektgrundlage und Datenbank (aktueller Schritt)

- [x] uv-Monorepo, CLI und Python-CI.
- [x] Zweck, Architektur, LoRaMesh-Planung, Auth und Hosting dokumentieren.
- [x] Supabase CLI initialisieren; PostGIS-Migration und private Storage-Regeln.
- [x] pgTAP-Tests für Nutzerisolation und Datenintegrität schreiben.
- [x] Lokale Migration und 53 SQL-Tests erfolgreich ausführen.
- [x] Neues Nutzerprojekt in bestätigter Free-Organisation übernehmen und migrieren.
- [x] CI/Release, geschützte Deployment-Environments und Pages-Dokumentationsbuild aufsetzen.
- [x] Ersten automatischen Release auf main erfolgreich durchführen (10 Python- und 53 SQL-Tests).

Abnahme: Zwei Testnutzer sehen strikt getrennte Daten; Browser können keine
berechneten Resultate oder fremden Dateien manipulieren.

## 1 — LoRaMesh-Referenz und Untersuchungsgebiet

- [ ] Konkrete LoRaMesh-Bibliothek/Firmware/Hardware samt Version bestätigen.
- [ ] Funkregion, Subband und regulatorische Quelle festlegen.
- [ ] Kleines Untersuchungsgebiet und Geräte-/Antennenprofil festlegen.
- [ ] OSM-/3D-/DEM-Quellen und Lizenzen dokumentieren.

Abnahme: Ein versioniertes Beispiel-Szenario mit bekannten und unbekannten
Parametern. Keine erfundenen Protokollparameter oder Universal-Funkprofile.

## 2 — Frontend und Anmeldung

- [x] `apps/web` als separates Node-Projekt anlegen und aus uv ausschließen.
- [x] React/Vite/TypeScript, HashRouter und Supabase-Client mit PKCE.
- [x] Zustand mit Redux-/DevTools-Middleware; keine Tokens/Passwörter im Store.
- [x] shadcn sidebar-04 mit Avatar-Menü und persönlichen Darstellungseinstellungen.
- [x] Supabase-Preferences für Theme/Akzentfarbe mit RLS und Reload-Tests.
- [x] Minimale shadcn-/Lucide-UI mit E-Mail-Login, Szenarienliste und Details.
- [x] Private, ausdrücklich synthetische Beispielprojekte per RPC.
- [ ] GitHub OAuth, Session-Wiederherstellung und Logout.
- [ ] Private Projektliste und Szenario-/Standortformulare.
- [x] Tests für unauthentifizierte und fremde Projektzugriffe.
- [x] Desktop-/Mobiltests für reales lokales Login und Szenariodetails.
- [x] Statischen App-/Dokumentationsbuild und Pages-Deployment einrichten.

Abnahme: Login/Logout funktionieren unter `/MeshNetwork/`; Reload und OAuth-
Rücksprung führen nicht auf Pages-404-Seiten. Keine Secrets im Browserbundle.

## 3 — OSM und Gebäudeansicht

- [ ] Python-API mit JWT-Prüfung und projektbezogenen Importlimits.
- [ ] OSM-Multipolygone, Gebäudeteile, Höhen/Einheiten und Quellen normalisieren.
- [ ] Paginierte GeoJSON-Ausgabe, MapLibre-Karte und Gebäudeextrusionen.
- [ ] Manuelle Antennenstandorte und Höhenkorrekturen.
- [ ] OSM-Attribution und Warnungen bei fehlenden Höhen anzeigen.

Abnahme: Ein kleines Gebiet kann einmalig importiert, gespeichert und erneut
geladen werden; unbekannte Höhen werden nicht als amtliche 3D-Daten dargestellt.

## 4 — Erklärbarer LoRaMesh-Planer

- [ ] Isolierte Planner-Bibliothek: metrische Distanzen, Link-Budget und Airtime.
- [ ] Gebäude-/Fresnel-Prüfung mit expliziter Behandlung fehlender Geländeinformationen.
- [ ] Gerichtete Funkkanten, Pflichtknoten-Erreichbarkeit und Relais-Heuristik.
- [ ] Hop-Limits und Redundanzprüfung; kein Baum als redundantes Mesh ausgeben.
- [ ] Input-Snapshot/Hash/Modellversion und atomare Ergebnisspeicherung.
- [ ] Begrenzte API-Ausführung und Render-Free-Deployment.

Abnahme: Referenzszenarien liefern reproduzierbare Resultate. Unlösbare und
unsichere Verbindungen sind sichtbar; keine Funk- oder Protokollgarantie.

## 5 — 3D, Feldvalidierung und Skalierung

- [ ] Amtliche 3D-/Geländeausschnitte mit CRS-/Lizenzprüfung integrieren.
- [ ] RSSI/SNR/Paketmessungen importieren und Modelle unabhängig validieren.
- [ ] Zielprotokoll-Routing und Kontrolllast separat simulieren.
- [ ] Bei Bedarf bessere Ausbreitungsmodelle und Optimierung vergleichen.
- [ ] Dauerhafte Worker-Leases, Wiederaufnahme, Nutzerquoten und Backups.
- [ ] Account-/Projekt-/Asset-Löschung und verwaiste-Dateien-Bereinigung.
- [ ] Optional Projektmitglieder und lesbare Freigaben mit eigenen RLS-Tests.

Abnahme: Modellgrenzen und gemessene Fehler sind dokumentiert. Eine Cloud-
Skalierung erfolgt erst nach Benchmark und bewusster Kostenentscheidung.
