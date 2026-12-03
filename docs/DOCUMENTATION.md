# Dokumentation mit Zensical

Unsere öffentliche Dokumentation wird mit [Zensical](https://zensical.org/) gebaut.
Sie nutzt das moderne Theme, gruppierte Navigation, lokale Suche, Hell/Dunkel,
Lucide-Icons und selbst gehostete Inter-/Geist-Mono-Schriften.

## Lokal bauen

Vom Repository-Stamm aus:

```bash
uv sync --group docs
uv run --locked --group docs python scripts/build_docs.py --output .build/docs-preview
python3 -m http.server 8000 --directory .build/docs-preview
```

Der Build erzeugt statische Dateien. Im Browser unter `http://localhost:8000/`
öffnen. Für das vollständige Pages-Artefakt wird zuerst die App gebaut:

Die Vorschau ist ein statischer Build. Nach Inhaltsänderungen den Build erneut
ausführen; die Produktion wird bei Merge nach `main` automatisch aktualisiert.

```bash
npm ci --prefix apps/web
npm run build --prefix apps/web
uv run --locked --group docs python scripts/build_site.py
```

## Inhalte und Konfiguration

- `zensical.toml`: Theme, Navigation, Sprache und Linkvalidierung.
- `README.md`: Einstiegsseite der Dokumentation.
- `docs/` und `plans/`: Markdown-Inhalte.
- `supabase/README.md`: Supabase-Anleitung.
- `docs/stylesheets/`: kleine Theme-Anpassungen.
- `docs/assets/`: öffentliche Assets und Schriftlizenzen.

Neue Seiten in der Navigation von `zensical.toml` ergänzen. Der Build arbeitet
im Strict-Modus und bricht bei ungültigen internen Links ab. Bestehende Seiten-
URLs bleiben erhalten; die App verlinkt weiterhin auf `/MeshNetwork/docs/`.

Der Builder übernimmt nur freigegebene Markdown-/Asset-Pfade, keine `.env`,
versteckten Ordner, Symlinks oder lokalen Supabase-Daten. Schriften sind im Repo
enthalten; der Browser lädt nichts von Google Fonts. Der Doku-Theme-Schalter
ist unabhängig von den persönlichen App-Einstellungen in Supabase.

## Veröffentlichung

Die CI prüft zusätzlich Navigation, Suche, Hell/Dunkel und lokale Fonts auf
Desktop und Mobil. Lokal nach dem kombinierten Build:

```bash
uv run --locked --group docs python scripts/check_docs.py
```

Nach einem erfolgreichen Merge auf `main` erstellt die GitOps-Pipeline das
gemeinsame Artefakt: React-App am Root und Zensical unter `/docs/`. Es gibt keinen
zweiten Hosting-Dienst und keine zusätzlichen Zugangsdaten.

Zensical erzeugt die Seiten aus unseren versionierten Inhalten. Es schreibt
nicht automatisch fachliche Erklärungen oder unbekannte API-Dokumentation.
