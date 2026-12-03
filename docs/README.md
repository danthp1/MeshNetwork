# Projektdokumentation

Diese Dokumente beschreiben Zweck und Zielarchitektur. Geplante Funktionen sind
nicht automatisch bereits implementiert.

| Dokument | Inhalt |
| --- | --- |
| [PROJECT.md](PROJECT.md) | Zweck, Nutzer, MVP und Grenzen |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Komponenten, Monorepo und Datenfluss |
| [LORA_MESH.md](LORA_MESH.md) | LoRaMesh, Funkmodell und Planungsalgorithmus |
| [DATA_MODEL.md](DATA_MODEL.md) | Supabase/PostGIS-Datenmodell |
| [AUTH.md](AUTH.md) | Login, Berechtigungen und Geheimnisse |
| [FRONTEND.md](FRONTEND.md) | Login, Szenarien, shadcn Sidebar, Zustand und Preferences |
| [DEPLOYMENT.md](DEPLOYMENT.md) | GitHub Pages und kostenlose Backend-Optionen |
| [GITOPS.md](GITOPS.md) | Automatischer Release nach erfolgreichem Merge auf main |
| [DOCUMENTATION.md](DOCUMENTATION.md) | Zensical bauen, Inhalte pflegen und veröffentlichen |
| [../plans/ROADMAP.md](../plans/ROADMAP.md) | Umsetzungsschritte mit Abnahmekriterien |
| [../plans/DECISIONS.md](../plans/DECISIONS.md) | Entscheidungen und offene Fragen |

Die ausführbaren Datenbankdefinitionen liegen unter `supabase/migrations/`;
die SQL-Sicherheitstests unter `supabase/tests/database/`.
