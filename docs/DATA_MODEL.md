# Supabase/PostGIS-Datenmodell

Quelle der Wahrheit: `supabase/migrations/`.
Datenmodell, Frontend und Account-Einstellungen sind implementiert;
OSM-Import, Python-API und Planner sind noch geplant.

## Tabellen

| Tabelle | Zweck | Browser-Schreibzugriff |
| --- | --- | --- |
| `profiles` | Profil zu `auth.users`; keine Passwortkopie | eigener Anzeigename |
| `user_preferences` | Theme und Akzentfarbe pro Auth-Nutzer | eigene Einstellungen |
| `projects` | privates Gebiet, Eigentümer, Funkregion | erstellen / fachliche Felder ändern |
| `datasets` | Herkunft, Lizenz, Attribution, Importzeit und Hash | nein; Importdienst |
| `buildings` | OSM-Identität, Gebäudeteile, Footprint, Höhenquellen | nein; Importdienst |
| `model_assets` | Metadaten privater 3D-/DEM-/GeoJSON-Dateien | nein; Importdienst |
| `radio_profiles` | LoRaMesh-Referenz und Funkparameter | eigenes Projekt |
| `sites` | Antennen-/Relaiskandidaten, Höhen, Kosten | eigenes Projekt |
| `scenarios` | Funkprofil und Optimierungs-/Lastparameter | eigenes Projekt |
| `scenario_sites` | einbezogene Standorte und Pflichtstandorte | eigenes Projekt |
| `planning_runs` | Snapshot, Algorithmusversion, Status und Metriken | nein; API/Worker |
| `run_nodes` | historische Standortkopien und Auswahl | nein; API/Worker |
| `run_links` | gerichtete Verbindungen und Funkbewertungen | nein; API/Worker |
| `link_measurements` | Messungen zur Kalibrierung und Kontrolle | eigenes Projekt |

## Beziehungen

```text
auth.users ── profiles
     ├── user_preferences
     └── projects
          ├── datasets ── buildings ── sites
          │      └── model_assets
          ├── radio_profiles ── scenarios ── scenario_sites ── sites
          ├── planning_runs ── run_nodes ── run_links
          └── link_measurements ── sites
```

Projektbezogene Tabellen haben `project_id`; `profiles` und `user_preferences`
sind direkt dem Auth-Nutzer zugeordnet. Zusammengesetzte Fremdschlüssel
verhindern, dass beispielsweise ein Szenario in Projekt A einen Standort aus B
nutzt. Kanten dürfen nur Knoten desselben Projekts **und desselben Laufs** verbinden.

## Account-Einstellungen

`user_preferences` ist der persistente Preferences-Store: ein Datensatz pro
`auth.users.id`, mit validierten Feldern `theme_mode` und `accent_color`.
Defaults werden bei Signup bzw. per Migration angelegt. RLS und Spaltengrants
erlauben nur eigene Darstellungsänderungen, keine Übertragung der Nutzer-ID.
Die Vorschau im UI-Store ist nicht mit einer erfolgreichen DB-Speicherung gleichzusetzen.

## Raumdaten und Herkunft

Gebäude-/Gebietsflächen: `MultiPolygon` in EPSG:4326; Standorte: `Point`;
Verbindungen: `LineString`. GiST-Indizes unterstützen räumliche Abfragen.
Berechnungshöhen stehen explizit in Metern neben den 2D-Geometrien.

OSM-Schlüssel bestehen aus Objekttyp und ID, nicht allein aus einer ID.
`osm_version`, Importzeit, Originaltags und Dataset-Hash erlauben Herkunftsprüfung.
`building_part` bleibt von einem vollständigen Gebäude unterscheidbar; ein späterer
Importer muss Überlappungen und Gebäudeteile bewusst behandeln.

Fehlende Gebäude-/Geländehöhen bleiben `null`; `height_source` beschreibt OSM-Höhe,
Geschossableitung, Annahme, amtliche 3D-Daten oder manuelle Eingabe.

## Reproduzierbarkeit

Die API bildet vor jeder Berechnung einen kanonischen `input_snapshot`: verwendete
Standorte, Funkprofil, Einstellungen, tatsächlich verwendete Gebäude-/Gelände-
informationen, Quellen/Hashes und Zufallsseed, falls relevant. Dazu kommen
`input_sha256`, `algorithm_identifier` und `algorithm_version`.

Der Snapshot muss für die begrenzten MVP-Eingaben eigenständig reproduzierbar sein.
Nur auf später veränderbare Tabellen-IDs zu verweisen reicht nicht. Große Snapshots
werden später als unveränderliche, gehashte Storage-Assets ausgelagert.

Historische `run_nodes.source_site_id` sind Herkunfts-IDs ohne lebenden
Standort-Fremdschlüssel. Standortänderungen/-löschungen verändern alte Ergebnisse
nicht. Ergebnisse werden ausschließlich vom vertrauenswürdigen Dienst geschrieben;
das Schema allein erzwingt noch keine vollständige Worker-Zustandsmaschine.

## Storage

Privater Bucket `project-assets`, maximal 20 MiB pro Datei. Pfade:
`<project-uuid>/<dataset-or-asset-uuid>/<dateiname>`.

Kein öffentlicher Bucket und keine dauerhaft öffentlichen Download-URLs.
Eigentümer können mit Nutzer-JWT lesen bzw. kurzlebige Signed URLs erstellen.
Nur der Backend-Dienst schreibt und löscht Dateien.

SQL-Fremdschlüssel löschen keine Storage-Dateien. Eine zukünftige Projekt-
Löschroute muss erst Assets über die Storage API bereinigen und dann Projektdaten
löschen. Auch Account-Löschung benötigt diesen Ablauf; zusätzlich ist eine
kontrollierte Bereinigung verwaister Dateien vorzusehen.

## Berechtigungen und Tests

Alle öffentlichen Anwendungstabellen haben RLS und explizite Grants. `anon`
erhält keinen Tabellenzugriff. Im MVP gibt es einen Eigentümer pro Projekt;
Einladungen und Projektmitglieder sind eine spätere Erweiterung.

pgTAP prüft Tabellen, Signup-Profil, Nutzerisolation, Storage-Isolation,
projektübergreifende Beziehungen, Funkparameter, Worker-Schreibgrenzen und
historische Ergebnisse. Tests laufen in einer zurückgerollten Transaktion.

Die API muss trotz `service_role` die Rechte des anfragenden Nutzers prüfen:
dieser Schlüssel umgeht RLS und gehört ausschließlich in vertrauenswürdige Dienste.
