# MeshNetwork

**Planungs- und Forschungsprojekt für LoRaMesh-Verbindungen zwischen Gebäuden**
auf Basis von OSM-Gebäudedaten, ergänzenden 3D-/Geländedaten und erklärbaren
Funk-/Graphmodellen. Supabase übernimmt Login und persistente Projektdaten;
das React-Frontend wird statisch auf GitHub Pages gehostet.

## Projektinformationen

- [Zweck und MVP](docs/PROJECT.md)
- [Architektur und Struktur](docs/ARCHITECTURE.md)
- [LoRaMesh und Planungsalgorithmus](docs/LORA_MESH.md)
- [Datenmodell](docs/DATA_MODEL.md) und [Login/Sicherheit](docs/AUTH.md)
- [Kostenloses Hosting](docs/DEPLOYMENT.md)
- [GitOps: main → Supabase → GitHub Pages](docs/GITOPS.md)
- [Umsetzungsplan](plans/ROADMAP.md) und [Entscheidungen](plans/DECISIONS.md)
- [Supabase starten und Cloud-Projekt anlegen](supabase/README.md)

Vorhanden: Python-Grundgerüst, Projektdokumentation, Supabase-Datenmodell und
React-Frontend mit Anmeldung, Szenarienliste und Detailansicht.
Noch nicht vorhanden: OSM-Importer, Planner und Python-API.
Die genaue LoRaMesh-Implementierung/Version ist noch zu bestätigen.

## Python-Workspace

Python-Monorepo mit einem [uv-Workspace](https://docs.astral.sh/uv/concepts/projects/workspaces/).
Alle Anwendungen und Bibliotheken teilen sich eine virtuelle Umgebung und eine
versionierte `uv.lock`.

## Struktur

```text
MeshNetwork/
├── apps/
│   ├── meshnetwork-cli/       # CLI; nutzt meshnetwork-core aus dem Workspace
│   └── web/                   # React/Vite-App, shadcn und Account-Einstellungen
├── packages/
│   └── meshnetwork-core/      # Gemeinsam genutzte Python-Bibliothek
├── docs/                     # Zweck, Architektur, Funkmodell, Auth und Hosting
├── plans/                    # Roadmap und Entscheidungen
├── supabase/                 # Konfiguration, SQL-Migrationen und RLS-Tests
├── scripts/supabase          # Versionierte Supabase CLI
├── .github/workflows/ci.yml  # Formatierung, Linting, Tests und Paket-Builds
├── pyproject.toml            # Workspace und gemeinsame Entwicklungstools
├── zensical.toml             # Moderne Dokumentationsoberfläche
└── uv.lock                   # Gemeinsamer Lockfile
```

Das Repository ist ein Grundgerüst; fachliche Mesh-Network-Funktionen sind noch
nicht implementiert.

## Schnellstart

Voraussetzung: [uv installieren](https://docs.astral.sh/uv/getting-started/installation/).
Python wird bei Bedarf von uv bereitgestellt. Standard ist Python 3.13;
unterstützt wird Python ab 3.11.

```bash
git clone https://github.com/danthp1/MeshNetwork.git
cd MeshNetwork
uv sync --locked --all-packages
uv run --locked --package meshnetwork-cli meshnetwork
uv run --locked --package meshnetwork-cli meshnetwork --version
```

## Entwicklung

Alle Befehle werden im Repository-Stamm ausgeführt:

```bash
uv run --locked --all-packages pytest
uv run --locked --all-packages ruff check .
uv run --locked --all-packages ruff format --check .
uv run --locked --all-packages ruff format .
uv build --all-packages
```

Die Workspace-Mitglieder werden editierbar installiert: Änderungen am Quellcode
sind ohne erneuten Build direkt verfügbar. `--all-packages` sorgt dafür, dass bei
Tests alle Mitglieder installiert bleiben; `--package` wählt gezielt eine Anwendung.

### Weitere Pakete hinzufügen

```bash
uv init --lib --build-backend uv --python 3.11 packages/meshnetwork-example
uv add --package meshnetwork-cli meshnetwork-example
uv lock
uv sync --locked --all-packages
```

`apps/*` und `packages/*` werden als Workspace-Mitglieder erkannt. Interne
Abhängigkeiten verwenden `{ workspace = true }` in `[tool.uv.sources]` des
jeweiligen Pakets. Testverzeichnisse neuer Mitglieder müssen in
`[tool.pytest.ini_options].testpaths` ergänzt werden.

Entwicklungstools werden zentral verwaltet:

```bash
uv add --dev <tool>
```

`uv.lock` wird nach Abhängigkeitsänderungen mit eingecheckt. GitHub Actions prüft
Formatierung, Linting, Tests und Builds auf Python 3.11 und 3.13 mit dem Lockfile.
Ein zusätzlicher Job startet eine isolierte Supabase-Datenbank und prüft das
Datenmodell mit pgTAP.

## Deployment

Die [App](https://danthp1.github.io/MeshNetwork/) und
[Projektdokumentation](https://danthp1.github.io/MeshNetwork/docs/) werden gemeinsam veröffentlicht;
das Supabase-Datenmodell und die Produktionskonfiguration sind deployt.

Pull Requests führen alle Prüfungen ohne Produktionszugriff aus. Nach einem
Merge nach `main` deployt die Release-Pipeline bei erfolgreichen Prüfungen
Supabase-Migrationen, die Produktionskonfiguration und die React-App mit
Dokumentation auf GitHub Pages. OSM-Import und Python-API sind noch geplant.

Dokumentationsbuild lokal:

Die Dokumentation nutzt [Zensical](https://zensical.org/) mit moderner Oberfläche,
Suche und Hell/Dunkel. Konfiguration: `zensical.toml`; Anleitung:
[Dokumentation pflegen](docs/DOCUMENTATION.md).

```bash
uv run --locked --group docs python scripts/build_docs.py
```
