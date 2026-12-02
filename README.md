# MeshNetwork

Python-Monorepo mit einem [uv-Workspace](https://docs.astral.sh/uv/concepts/projects/workspaces/).
Alle Anwendungen und Bibliotheken teilen sich eine virtuelle Umgebung und eine
versionierte `uv.lock`.

## Struktur

```text
MeshNetwork/
├── apps/
│   └── meshnetwork-cli/       # CLI; nutzt meshnetwork-core aus dem Workspace
├── packages/
│   └── meshnetwork-core/      # Gemeinsam genutzte Python-Bibliothek
├── .github/workflows/ci.yml  # Formatierung, Linting, Tests und Paket-Builds
├── pyproject.toml            # Workspace und gemeinsame Entwicklungstools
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
