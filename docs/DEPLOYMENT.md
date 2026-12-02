# Hosting mit kostenlosem Einstieg

Stand der Anbieterinformationen: 2. Dezember 2026. Tarife können sich ändern;
„kostenlos“ bedeutet begrenzte Nutzung ohne Verfügbarkeitsgarantie.

## Empfehlung

| Teil | Host | Grenzen |
| --- | --- | --- |
| React/Vite-Frontend | GitHub Pages | ausschließlich statisch; kein Python-Backend |
| Auth, PostGIS, Projekt-/Ergebnisdaten | Supabase Free | kleine Daten-/Dateiquoten, Inaktivitätspause |
| Python-API und kleiner Planner | Render Free Web Service | Cold Starts, begrenzte CPU/RAM, kein dauerhafter Gratis-Worker |

Das ist ein sinnvoller MVP-Stack. Ein komplexes 3D-/Funkmodell oder große
Optimierungen können später einen bezahlten Worker oder Batch-Ausführung benötigen.

## GitHub Pages

Der Frontend-Build erzeugt statische Dateien. Ein zukünftiger Pages-Workflow:

1. `npm ci` in `apps/web`.
2. Tests und `npm run build` mit Vite-Basis `/MeshNetwork/`.
3. `apps/web/dist` als Pages-Artefakt hochladen und deployen.
4. Pages-Quelle im Repository auf GitHub Actions setzen.

Build-Variablen: Supabase-URL, Publishable Key und öffentliche API-URL.
Alles im Frontend-Build ist öffentlich; keine Secret- oder Service-Role-Variable
in diesen Job geben. HashRouter und PKCE-Rücksprung siehe [AUTH.md](AUTH.md).

Die GitOps-Pipeline veröffentlicht zunächst die Projektdokumentation. Das
Karten-/Login-Frontend existiert noch nicht und wird später explizit als
Build-Ziel ergänzt. Ablauf und Produktionskonfiguration: [GITOPS.md](GITOPS.md).

## Supabase Free

Aktuell: bis zu zwei aktive Free-Projekte, 500 MB Datenbank, 1 GB Storage und
50.000 monatlich aktive Auth-Nutzer. Free-Projekte werden nach einer Woche
Inaktivität pausiert; automatische Backups sind nicht im Free-Plan enthalten.
Egress-Quoten begrenzen insbesondere große 3D-/Terrain-Dateien.

Ein Projekt muss in einer **Free-Organisation** angelegt werden. Eine neue Instanz
in einer Pro-Organisation kann zusätzliche Compute-Kosten verursachen, selbst
wenn wenig Daten gespeichert werden. Bestehende Projekte nicht löschen, um
Gratis-Slots freizumachen; erst mit dem Nutzer klären.

OSM-Daten auf kleine Untersuchungsgebiete begrenzen, Importwiederholungen vermeiden
und große CityGML-/DEM-Ausschnitte nicht komplett in die Datenbank kopieren.
Eine Export-/Backupstrategie muss vor produktiver Nutzung ergänzt werden.

## Python auf Render Free

Render unterstützt kostenlose Python-Webdienste. Für `apps/meshnetwork-api` ist
später ein Build vom Monorepo-Stamm mit `uv sync --locked --package meshnetwork-api
--no-dev` möglich. Start: Uvicorn auf `0.0.0.0:$PORT`.

Aktuelle Grenzen:

- Nach 15 Minuten ohne eingehenden Verkehr wird der Dienst heruntergefahren.
- Wiederaufwachen dauert ungefähr eine Minute; das Frontend braucht einen
  sichtbaren Start-/Wartezustand und sinnvolle Timeouts.
- 750 kostenlose Instanzstunden pro Workspace und Monat.
- Free-Webdienste haben begrenzte CPU/RAM und ein flüchtiges Dateisystem.
- Kein persistentes Volume und kein kostenloser dedizierter Background Worker.
- Bandbreiten-/Buildlimits können Dienste stoppen oder bei hinterlegter
  Zahlungsmethode Zusatzkosten verursachen. Ausgabenlimit bewusst einstellen.

Alle dauerhaften Daten gehören deshalb nach Supabase. Kleine Berechnungen zunächst
begrenzt innerhalb der Anfrage ausführen und Ergebnisse speichern. Große Jobs
nicht einfach in FastAPI `BackgroundTasks` legen: Neustart/Idle-Pause würde sie
verlieren. Dafür ist später eine dauerhafte Queue mit Leasing/Wiederaufnahme nötig.

Render wird in diesem Schritt nicht angelegt; die Python-API existiert noch nicht.

## Alternativen

- **Browser/Web Worker:** kleine reine Graph-/Link-Budget-Berechnungen können
  später ohne Server laufen. Dazu wäre eine JS/WASM-Implementierung nötig;
  Python/Shapely/NetworkX lassen sich nicht unverändert auf Pages ausführen.
  Client-Ergebnisse bleiben untrusted und müssen entsprechend gekennzeichnet werden.
- **Supabase Edge Functions:** gut für kleine Auth-/Orchestrierungsaufgaben,
  aber Deno/TypeScript statt des vorgesehenen Python-Stacks. Aktuell 256 MB RAM,
  2 Sekunden CPU und 150 Sekunden Wall Time im Free-Plan; kein geeigneter Host
  für größere 3D-Geometrie-/Optimierungsaufgaben.
- **Manuelle CLI/Batch-Läufe:** für die Forschung kostenlos auf dem eigenen Rechner
  rechnen und autorisiert Ergebnisse importieren. Kein interaktiver Cloud-Worker.

GitHub Actions sollte kein öffentliches, frei auslösbares Berechnungsbackend
werden. Dafür wären Job-/Secret-/Missbrauchsrisiken und ein ungeeignetes
Request/Response-Modell zu lösen.

## Quellen

- [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages)
- [Supabase Pricing](https://supabase.com/pricing)
- [Render Free](https://render.com/docs/free)
- [Supabase Edge Function Limits](https://supabase.com/docs/guides/functions/limits)
- [OSM Copyright / ODbL](https://www.openstreetmap.org/copyright)
- [OSM Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/)

OSM-Attribution muss in Karten und Exporten sichtbar bleiben. Bei veröffentlichten
abgeleiteten Datenbanken sind die ODbL-Pflichten gesondert zu prüfen. Öffentliche
Overpass-/Tile-Dienste nicht als unbegrenzte Gratis-Infrastruktur behandeln.
