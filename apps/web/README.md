# MeshNetwork frontend

Vite + React + TypeScript, shadcn/ui (Radix), Lucide and Zustand.
Minimal UI with Inter, light/dark/system appearance and selectable accent colors. Design decisions:
[`../../DESIGN.md`](../../DESIGN.md).

## Start

```bash
cd apps/web
npm ci
cp .env.example .env.local
# Set the URL and browser-safe Publishable Key in .env.local.
npm run dev
```

Open `http://localhost:5173/MeshNetwork/`. GitHub Pages uses the same base path.
Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` enter the browser.
Never place an API secret, database password or CLI token in `VITE_*` variables.

## First workflow

- Sign in with an **application user** (not your Supabase dashboard account or DB password).
- Registration requires confirming the email; production email delivery depends
  on Supabase's SMTP configuration/limits.
- Click “Beispielprojekt anlegen” once to create three private synthetic scenarios.
- Open a scenario, inspect its sites/radio profile, and optionally export JSON.
- A public `/#/demo` preview is separate from authenticated project data.
- Sketches and example values are not OSM data or calculated radio predictions.

The central Zustand store uses the `redux()` and `devtools()` middleware.
Redux Toolkit provides reducer/async-command helpers only; there is no separate
Redux store or React-Redux provider. Redux DevTools
are enabled in all builds; auth summaries are sanitized, and passwords/access/
refresh tokens never enter Redux actions or state. Supabase owns session storage.
Logout/account changes clear private workspace data and ignore stale responses.

Auth-only glyph artwork rotates slowly and is clearly visible outside the quiet
form center. Scenario nodes reuse its palette as simple static squares, without
satellites. The store-controlled pause button and reduced-motion preference stop auth motion.
Animation never represents live packets or a computed radio connection.

## Checks

The floating navigation comes from shadcn `sidebar-04` with an avatar menu at
the bottom. Open **Einstellungen** to preview and save appearance preferences.
Supabase `user_preferences` is the canonical store; local preview alone is not
persisted. Account changes discard old preference responses. Demo changes are
preview-only and cannot be saved to the database.

```bash
npm run lint
npm run format:check
npm run test
npm run test:e2e
npm run build
```

For real login tests against an already running, migrated **local** Supabase:

```bash
E2E_SUPABASE_LOCAL=1 npm run test:e2e
```

Settings open as a modal with an internal sidebar, not a separate page. Mode and
complete color-scheme selections autosave to Supabase for authenticated users;
guest selections persist locally in the browser and survive reload. Account
preferences always take precedence over guest settings. Existing `accent_color`
identifiers remain database-compatible.

Scenario planning includes a lazily loaded Mapbox Standard 3D viewer when
`VITE_MAPBOX_PUBLIC_TOKEN` contains a public `pk.` token. Without it, the same
static-square site selection remains available as an offline schematic. Mapbox
is viewer-only; analytical OSM/building data remains a separate future dataset.

These tests create and remove temporary local users only, never cloud users.
CI verifies desktop/mobile navigation and real login/scenario persistence. The
main release builds this app and publishes documentation alongside it at `/docs/`.
