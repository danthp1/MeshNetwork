# GitOps: Merge nach main → geprüftes Deployment

## Quelle der Wahrheit

- `supabase/migrations/`: additive, versionierte Datenbankänderungen.
- `supabase/config.toml`: ausschließlich lokale Entwicklung.
- `infra/production/environment.json`: explizites Cloud-Projekt und Pages-Ziel.
- `infra/production/supabase/config.toml`: kleine Produktionskonfiguration;
  nicht deklarierte Cloud-Einstellungen bleiben unverändert.
- `.github/workflows/ci.yml`: wiederverwendbare Qualitätsprüfungen.
- `.github/workflows/release.yml`: Release bei Push/Merge auf `main`.
- `zensical.toml`: moderner Dokumentationsrenderer, Navigation und Strict-Build.

Zielprojekt: `MeshNetwork`, Ref `ovybozhraazgetqdmezz`, Organisation „Uni“,
Region `eu-west-1`. Das bereits vom Nutzer angelegte Projekt wird verwendet;
es wird weder ein zweites Projekt erstellt noch ein vorhandenes zurückgesetzt.

## Pipeline

### Frontend-only-Release

Reine Änderungen unter `apps/web/`, dem synthetischen Radio-Vertragsfixture und
den beiden Release-Workflow-Dateien werden auf `main` als Frontend-only
klassifiziert. Auch dieses Dokument darf Teil einer solchen Änderung sein.
Der neue wiederverwendbare `frontend.yml` prüft zuerst die bestehende RLS auf
einer isolierten lokalen Supabase-Instanz sowie echte Login-/Preferences-
Browsertests, ohne Produktionscredentials. Danach prüft er Lint, Format, Unit-Tests,
Browsernavigation und ausdrücklich synthetische Radio-Regressionsfälle,
baut die App und erhält die vorhandene Dokumentation im Pages-Artefakt.
Der Job `supabase` wird dabei **übersprungen** und erhält keine Gelegenheit,
Produktionsmigrationen oder -konfiguration anzuwenden. Andere Änderungen
behalten die vollständige bisherige GitOps-Kette. Releases bleiben serialisiert.

Manuell: „Deploy production → Run workflow → frontend_only = true“ auf `main`.
Nur geprüfte Frontend-Artefakte werden publiziert; ein gescheiterter Frontendjob
verhindert Pages. Die Produktions-Auth-Konfiguration bleibt bestehen. Es werden
keine API-/Worker-/Supabase-Deployments, Radio-Daten oder Modelle mitveröffentlicht.
`VITE_RADIO_CACHE_ENABLED=0` und leere Radio-API-/Regionsvariablen zeigen den
noch nicht veröffentlichten CNN-Dienst ausdrücklich an, ohne neue RPCs/POSTs.
Ein späterer Backendrelease muss diese Funktion bewusst und geprüft aktivieren.
Lokale echte Auth/RLS-Integration ist separat geprüft; Mocktests sind kein RLS-
oder Feldnachweis.

Der erste vollständige Release wurde erfolgreich ausgeführt: 10 Python-Tests,
53 SQL-Tests, Paket-/Dokumentationsbuild, Supabase-Migrationen/-Konfiguration
und Pages-Deployment.

```text
Pull Request
  ├── Ruff + Python-Tests + Paket-Builds (Python 3.11 / 3.13)
  ├── GitOps-Ziel und unveränderliche Migrationshistorie prüfen
  ├── isolierte lokale Supabase: Migrationen + 79 pgTAP-Tests + DB-Lint
  ├── Frontend: Zustand, Desktop-/Mobilablauf und Bewegungseinstellungen prüfen
  └── Zensical-Dokumentation im Strict-Modus bauen
       kein Produktionszugriff

Merge / Push auf main
  └── dieselben Prüfungen
       └── Supabase: Zielidentität prüfen → Dry Run → Migrationen
            └── deklarierte Produktionskonfiguration → Drift-Prüfung
                 └── bereits geprüftes Pages-Artefakt veröffentlichen
```

Ein Merge startet sofort die Pipeline. Das Deployment wartet auf erfolgreiche
Prüfungen; „instant“ bedeutet nicht, ungeprüft live zu schalten.
Fehlt ein Secret, stimmt das Ziel nicht oder schlägt eine Migration fehl,
wird **nicht** stillschweigend übersprungen: der Release schlägt fehl und
Pages bleibt beim vorherigen Stand.

## GitHub Environments und Secrets

`production` und `github-pages` erlauben nur die Branch `main`. Pull Requests
bekommen keine Produktions-Secrets. Es gibt bewusst keine manuelle Freigabe,
damit ein erfolgreicher Merge automatisch deployt.

Im Environment `production`:

| Name                    | Typ      | Verwendung                                  |
| ----------------------- | -------- | ------------------------------------------- |
| `SUPABASE_ACCESS_TOKEN` | Secret   | Supabase Management-/CLI-Zugriff            |
| `SUPABASE_PROJECT_REF`  | Variable | muss mit dem GitOps-Manifest übereinstimmen |

Als Repository-Actions-Secret wird außerdem `MAPBOX_PUBLIC_TOKEN` benötigt. Es
ist absichtlich ein öffentlicher, auf `https://danthp1.github.io` beschränkter
`pk.`-Browser-Token mit minimalen Lese-Scopes (`styles:read`, `fonts:read`). Der
Main-Build reicht ihn als `VITE_MAPBOX_PUBLIC_TOKEN` an Vite weiter; im
ausgelieferten JavaScript ist ein Browser-Token grundsätzlich sichtbar. URL-
Einschränkung, minimale Scopes, Nutzungsüberwachung und Rotation sind daher der
Schutz. `sk.`-Tokens werden vom Build-Preflight abgewiesen.

Für lokale Entwicklung kann eine nicht eingecheckte `apps/web/.env.local` einen
separaten, auf `localhost` beschränkten `pk.`-Token enthalten. Ohne Token zeigt
die App die Standortskizze und erzeugt keine Mapbox-Anfragen. Tokens nicht aus
GitHub auslesen oder in Logs/Chat kopieren; bei Verdacht im Mapbox-Dashboard
rotieren. Map Loads und Billing dort überwachen.

CLI 3.5.0 erstellt für `db push` temporäre Datenbank-Login-Credentials. Im
Release wird deshalb kein dauerhafter DB-Admin-Passwort-Secret benötigt.
Publishable Keys sind Frontend-Konfiguration, keine Deployment-Credentials.
Ein Supabase Secret/Service-Role-Key ist ebenfalls kein CLI-Access-Token.

Der vorhandene CLI-Token wurde verschlüsselt im GitHub-Environment hinterlegt.
Wenn er mehrere Projekte/Organisationen verwalten kann, sollte er später durch
einen passenden projektbeschränkten Deployment-Token ersetzt werden. Änderungen
an `main` und Workflow-Dateien sind deshalb privilegiert und müssen geprüft werden.
In einem Team Branch Protection mit verpflichtender PR-Prüfung aktivieren.

Tokens und Passwörter nicht in Git, Pages-Artefakte oder CI-Logs schreiben.
Im Chat offengelegte Secret-Keys und DB-Passwörter rotieren; für spätere
Backend-Konfiguration ausschließlich GitHub-/Host-Secrets verwenden.

## Migrationsregeln und Wiederholung

Bei Pushes ohne Änderungen unter `infra/production/` führt der Supabase-Job nur
Migrationen aus (`--migrations-only`). Er prüft weiterhin die Zielidentität und
den Dry Run, lässt aber bestehende Auth-/Cloud-Konfiguration unangetastet.
Änderungen der deklarierten Produktionskonfiguration verwenden weiterhin den
vollständigen Config-Abgleich. Manuelle Releases können `migrations_only=true`
ausdrücklich auswählen; die bisherige manuelle Wiederherstellung der verwalteten
Konfiguration bleibt mit `false` verfügbar.

- Bestehende Migrationen weder bearbeiten, löschen noch umbenennen. CI vergleicht
  sie mit dem PR-Basiskommit bzw. dem vorherigen Stand von `main`.
- Neue Änderungen als neue Migration ergänzen und auf einer frischen lokalen
  Datenbank mit RLS-Tests prüfen.
- Kein `db reset`, kein automatisches Zurückrollen und keine automatische
  Projektlöschung in Produktion.
- Abwärtskompatibel erweitern; entfernte/umbenannte Felder über einen bewusst
  geplanten Expand/Contract-Prozess einführen.
- DB- und Pages-Deployment sind keine gemeinsame Transaktion. Wenn Pages nach
  einer erfolgreichen Migration scheitert, bleibt die DB aktualisiert. Ein
  erneuter Run überspringt bereits angewendete Migrationen und wiederholt Pages.
- Releases sind serialisiert; ein laufender Migrationsjob wird nicht abgebrochen,
  wenn währenddessen ein weiterer Commit auf `main` erscheint.

Über „Actions → Deploy production → Run workflow“ lässt sich der aktuelle
Stand von `main` erneut ausrollen. Andere Branches können Prüfungen ausführen,
aber keine Produktionsjobs starten.

## Pages heute und später

Heute wird die React-App auf `https://danthp1.github.io/MeshNetwork/` und die
Projektdokumentation unter `/MeshNetwork/docs/` veröffentlicht. Der Builder kopiert
nur Markdown aus freigegebenen Pfaden, nicht `.env`, Supabase-Zustand oder lokale
Artefakte. Login, Szenarienliste, Details und ein Mapbox-Standard-3D-Viewer sind
implementiert. Eigene analytische OSM-Daten und der Planner existieren noch nicht.

Das Build-Artefakt besteht explizit aus dem getesteten Vite-Build und der
Dokumentation unter `/docs/`. Es wird nicht anhand zufällig vorhandener Dateien automatisch zwischen
Dokumentation und App gewechselt. Das Python-Backend benötigt weiterhin einen
separaten Host; GitHub Pages startet keinen Serverprozess.
