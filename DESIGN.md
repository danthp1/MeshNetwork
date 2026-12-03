---
name: MeshNetwork
colors:
  canvas: "#000000"
  ink: "#f7f8f8"
  primary: "#5e6ad2"
  primary-on: "#ffffff"
  surface-card: "#0a0a0c"
  surface-elevated: "#15151b"
  hairline: "#23232b"
  mute: "#9696a2"
typography:
  ui:
    fontFamily: "Inter, -apple-system, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "-0.05px"
  heading:
    fontFamily: "Inter, -apple-system, sans-serif"
    fontSize: 26px
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "-0.7px"
spacing:
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
rounded:
  md: 8px
  lg: 12px
---

# MeshNetwork design system

## Account appearance

Workspace navigation uses the official shadcn `sidebar-04` block with a bottom
avatar/user menu. Use semantic surface/text/sidebar tokens for both light and
dark modes. Users can choose dark/light/system and an accent preset; these
preferences live in Supabase `user_preferences`, not only browser storage.
Settings use a shadcn Dialog with a compact internal sidebar (appearance/account),
two Select controls for mode and complete color scheme, and autosave status.
Show the actual save status and storage scope: Supabase for authenticated users,
browser-only for guests. Both restore preferences after reload; never store
account/session data in the guest cache. No routine Save/Discard footer or standalone settings page. Schemes define all
semantic surfaces/text/navigation/borders/action colors for both light and dark.
Zustand with `redux()` and `devtools()` is the central UI/preferences store.
Login artwork remains on its black canvas; workspace appearance is configurable.

## Current product direction: minimal first

The user's latest feedback takes precedence over the reference marketing pages.
No hero, statistics stripe, promotional sidebar cards, or per-scenario map
previews. Use 24–28px Inter headings, compact scenario rows, a simple login form,
and one location sketch only in the detail view. No decorative 3D buildings.
Serif display styles below are reference tokens, not used in the current app UI.

### Auth-only art direction

Lo-fi mesh glyph artwork may appear **only behind login/registration**:
pixel squares, short orthogonal connections and dotted chains on black, inspired
by the supplied reference. Multicolor is permitted inside this artwork, not as
a new UI palette. Keep opacity low, the form's center quiet, and decoration
non-interactive/accessibility-hidden. Slow CSS rotation is allowed (96s, linear),
with a pause control and a static reduced-motion fallback. No third-party asset requests.
The logged-in workspace has no background artwork, as explicitly confirmed by the user.
Scenario sketches reuse the pixel palette. Every site is a simple, static
square, without satellites or rotation. Only the auth artwork moves; that
motion is decorative, not a display of live packets or connectivity.

The supplied Resend and Linear specifications are mixed: Resend's black canvas
and editorial headings, Linear's compact sans-serif UI and scarce lavender.
Use shadcn/ui and Lucide, not a
marketing-page clone. All example buildings/sites are explicitly synthetic.

## Colors

The tokens below describe the default dark theme. Runtime semantic variables
in `src/appearance.css` support light mode; the user's saved accent replaces
the default lavender for actions, navigation and focus.

- `{colors.canvas}`: `#000000` — every page background.
- `{colors.ink}`: `#f7f8f8` — primary text.
- `{colors.primary}`: `#5e6ad2` — scarce Linear lavender CTA/focus.
- `{colors.primary-on}`: `#ffffff` — primary button label.
- `{colors.surface-light}`: `#f1f7fe` — pressed primary button.
- `{colors.surface-card}`: `#0a0a0c` — cards and forms.
- `{colors.surface-elevated}`: `#101012` — selected controls.
- `{colors.surface-deep}`: `#06060a` — technical panels.
- `{colors.hairline}`: `rgba(255,255,255,0.06)`.
- `{colors.hairline-strong}`: `rgba(255,255,255,0.14)`.
- `{colors.divider-soft}`: `rgba(255,255,255,0.04)`.
- `{colors.body}`: `rgba(252,253,255,0.86)`.
- `{colors.charcoal}`: `rgba(252,253,255,0.7)`.
- `{colors.mute}`: `#a1a4a5`.
- `{colors.ash}`: `#888e90`.
- `{colors.stone}`: `#464a4d`.
- `{colors.accent-blue}` / `{colors.link}`: `#3b9eff`.
- `{colors.accent-green}`: `#11ff99` — small status indicators only.
- `{colors.accent-orange}`: `#ff801f` — small warning indicators only.
- `{colors.accent-red}`: `#ff2047` — error text.
- `{colors.accent-yellow}`: `#ffc53d`.
- `{colors.accent-blue-glow}`: `rgba(0,117,255,0.12)` — restrained atmosphere.

No drop shadows, atmospheric gradients, or bright colored card surfaces.
Lavender is reserved for actions, focus and the mark. Use hairlines for depth.

## Typography

Licensed Domaine Display/ABC Favorit files were not supplied. Use self-hosted,
open-source **Instrument Serif** for editorial headings, **Inter** for the
serifenlose UI, and **Geist Mono** for technical values. Do not claim these
fonts are the proprietary originals. No font request to a third-party CDN.

- `{typography.display-xxl}`: 96px / 400 / 1.0 / -0.96px — login editorial title.
- `{typography.display-xl}`: 76px / 400 / 1.0 / -0.76px — workspace opening.
- `{typography.heading-md}`: 24px / 500 / 1.5 / -0.4px — card heading.
- `{typography.heading-sm}`: 20px / 500 / 1.3 / -0.3px.
- `{typography.body-md}`: 16px / 400 / 1.5.
- `{typography.body-sm}`: 14px / 400 / 1.43.
- `{typography.button-md}`: 14px / 500 / 1.43.
- `{typography.caption}`: 12px / 400 / 1.5.
- `{typography.code-md}`: 13px / 400 / 1.6, no ligatures.

Large headings use `font-feature-settings: "ss01", "liga"`. Authenticated
navigation, tables and labels are compact Inter, inspired by Linear. Mobile
display text scales to 44–56px. Body text stays normally weighted.

## Geometry and layout

- `{rounded.md}`: 8px — buttons and inputs.
- `{rounded.lg}`: 12px — cards and technical wells.
- `{rounded.full}`: 9999px — pills and avatars.
- `{spacing.sm}`: 8px; `{spacing.lg}`: 16px; `{spacing.xl}`: 24px.
- `{spacing.xxl}`: 32px; `{spacing.xxxl}`: 48px; `{spacing.section}`: 96px.
- Desktop workspace: 220px sidebar, 64px top bar, 3-column scenario cards.
- Tablet: 2-column cards; mobile: compact navigation, 1-column cards.
- Detail: generous location sketch with a compact parameter panel.
- Inputs have visible labels and focus; mobile targets are at least 44px.

## Component mapping

- `{component.button-primary}`: shadcn Button default; white on lavender, 8px radius.
- `{component.button-ghost}`: shadcn Button ghost/outline; transparent or elevated.
- `{component.text-input}`: shadcn Input/Label; 40px desktop, 48px mobile.
- `{component.feature-card-bordered}`: shadcn Card; strong hairline, no shadow.
- `{component.badge-pill}`: shadcn Badge; neutral outlined pill.
- `{component.code-window}`: deep surface and mono technical values.
- `{component.nav-bar}`: 64px toolbar with hairline divider.
- `{component.status-dot}`: small dot with accompanying readable text.

Use shadcn Tabs/Select/Alert/Dialog for their accessible semantics, adapted to
these tokens. All icons are Lucide. Never use icons alone to encode a status.

## Product honesty

Show loading, retryable errors, empty state and unavailable-data states.
Synthetic scenario sketches are labeled, not presented as OSM maps or radio
predictions. Missing calculations remain missing. Redux DevTools are enabled,
but tokens/passwords never enter Redux state or actions.
