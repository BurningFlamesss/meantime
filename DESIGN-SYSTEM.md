# MeanTime — Design System

**Status:** Implemented for web + extension  
**Last updated:** 2026-11-09  
**Related docs:** [PRD.md](./PRD.md) · [ARCHITECTURE.md](./ARCHITECTURE.md) · [AGENTS.md](./AGENTS.md)

---

## 1. Design intent

MeanTime is an ad product that must not feel like an ad product. The visual
language is a **dark, technical instrument**: near-black surfaces, hairline
borders, mono-spaced eyebrows, and a single emerald accent that reads as a
signal on a display, not as a brand flourish. The reference design lives in
`ui/frontend/` and was ported wholesale into `apps/web` (experience pages) and
the extension popup.

The interface should communicate:

- **Precision** — mono labels, tabular numbers, hairline rules that read as
  measurement, not decoration.
- **Trust** — explicit statuses, visible controls, no hidden actions, no
  dark-pattern urgency.
- **Calm** — one accent colour; colour is reserved for meaning (earned, info,
  warning, error).
- **Respect** — the user's content is the hero; our UI sits in the wait between
  prompt and answer.

### Reference keywords

`technical`, `instrument`, `dark`, `hairline`, `mono`, `emerald signal`,
`editorial`

### Anti-keywords

`growth-hacked`, `gamified`, `confetti`, `neon gradient soup`, `ad-tech`,
`glassmorphism cards everywhere`

---

## 2. Colour

The ported design defines CSS custom properties in
`apps/web/src/styles/app.css` (`:root`) and mirrors them in the extension
popup (`--bg`, `--accent`, …). Tailwind's HSL tokens in
`apps/web/src/index.css` point at the same hues.

### 2.1 Core tokens

| Token | Value | Use |
|---|---|---|
| `--line` | `rgba(255,255,255,.08)` | Hairline borders, dividers, panel tops. |
| `--muted` | `#81818d` | Secondary text. |
| `--surface` | `#121216` | Panel/card surfaces. |
| `--soft` | `#a4a4ad` | Softer body text. |
| body background | `240 10% 4%` (`#0a0a0a`) | App background. |
| foreground | `240 10% 96%` | Primary text. |
| card gradient | `linear-gradient(120deg,#151519,#101013)` | Cards and auth surfaces. |

### 2.2 Accents

| Token | Value | Use |
|---|---|---|
| `--emerald` | `#10b981` | Earned, primary buttons (ink `#041810`), progress laser, focus ring. |
| emerald hover | `#34d399` | Hover state for links and primary buttons. |
| `--cyan` | `#22d3ee` | Insights (educational contributions) only. |
| `--amber` | `#fbbf24` | Warnings, needs-review, pending. |
| red | `#f87171` / `#fda4af` | Rejected, errors, destructive. |

> **Rule:** the emerald is a signal. It should never fill a page or a large
> decorative block. Cyan is reserved for the insight surface; do not reuse it
> for general UI.

### 2.3 Semantic status

| Meaning | Treatment | Where |
|---|---|---|
| Good / earned / approved | `#34d399` text on `#10b98108` bg, `#10b98140` border | Pills, KPIs, badges. |
| Warning / review | `#fbbf24` on `#fbbf2408`, `#fbbf2440` border | Pending review, throttled. |
| Bad / rejected | `#fda4af` on `#f8717108`, `#f8717140` border; error box `#451b23` | Rejected, failed. |
| Neutral / unknown | `#9a9aa5` on transparent, `#ffffff14` border | Default pills. |

Status is always text (+ optional icon), never colour alone.

### 2.4 Extension colours

The ad widget lives in a closed Shadow DOM with its own dark surface, and the
popup uses the same dark palette:

- Ad widget container: `#15171af2` background, `1px solid #9ee8cf33` border,
  10px radius. Headline `#f8f8fa`; body `#93939e`; CTA `#10b981` bg with
  `#071b13` ink; progress laser `linear-gradient(90deg,#10b981,#22d3ee)` with
  an emerald glow. Close button: dark circle `#09090b`, `#ffffff26` border.
- Insight widget (cyan): `#142124` background, `#22d3ee3a` border, `#22d3ee`
  glyph and link, label "Sponsored insight · MeanTime".
- Popup: `--bg:#141418`, `--accent:#10b981`, `--accent-soft:#317951`,
  `--emerald-bright:#d5f7e9`, `--amber:#fbbf24`, `--red:#f87171`;
  `border: 1px solid #ffffff1d` on the sheet; fixed 340px width.
- The in-page pause menu keeps system `Canvas`/`CanvasText` colours so it
  remains legible on any host page.

The widget surface is deliberately its own dark "instrument panel" — it must
be legible on both light and dark AI interfaces without inheriting host
colours.

### 2.5 Contrast

- Primary text `#f0f0f4` on `#0a0a0a`; secondary `--muted #81818d` for
  supporting text only.
- Hints (`#62626d`, `#70707c`) are for micro-labels and footnotes only, never
  essential actions.
- Focus: `2px solid #10b981` outline with offset on web; emerald input border
  `#10b98166` + `3px #10b9810f` ring in forms.
- Selection: `#10b98155` background.

---

## 3. Typography

### 3.1 Families

```css
body  { font-family: "Inter", sans-serif; font-size: 14px; }
.mono { font-family: "JetBrains Mono", monospace; font-weight: 450; }
```

- Inter is loaded from Google Fonts with weights 400–750 (the reference uses
  450/500/550/650 steps).
- JetBrains Mono is the accent face: eyebrows, KPI footnotes, technical
  labels, table headers, tabular money.
- The extension popup uses the same stacks (bundled system fallback; MV3 CSP
  forbids remote fonts, so the popup relies on locally installed/system
  fallbacks).

### 3.2 Scale

| Role | Spec | Notes |
|---|---|---|
| Hero | `67px`, weight 650, `#27dca2` highlight span | Landing only. |
| Page title | `32px`, weight 550 | `.page-heading h1`, `.doc-page h1`. |
| Card/auth title | `19px`, weight 550 | `.auth-card h1`, `.verify-card h1`. |
| Section title | `14–15px`, weight 500–550 | `.panel-header h2`, `.doc-section h2`. |
| Body | `12px` (utility pages) – `14px` (app default) | |
| Eyebrow | `9px`, weight 500–600, `#85858f`, `.08em` tracking | `.eyebrow`, `.auth-label`. |
| Mono micro | `7–8px`, uppercase, `.08em` tracking | `.technical-label`, table headers. |

### 3.3 Rules

- Sentence case for headings, labels, and buttons.
- Tabular/mono numerals for money, durations, counts, percentages.
- All-caps only for micro-labels and table headers.
- Do not use weights above 750 or below 400.

---

## 4. Spacing and layout

### 4.1 Page shell

```
max-width: 1320px (.page-container / .nav-inner)
page padding: 40px horizontal, 40px–55px vertical
navbar height: 80px, hairline bottom border, #09090bf2 background
```

- Utility/doc pages use a narrower 840px column (`.doc-page`,
  `.task-layout`); auth cards are 380px.
- Panels separate with `border-top: 1px solid var(--line)` and generous
  padding, not nested boxes.

### 4.2 Grids

- KPI row: `repeat(4, minmax(0,1fr))`, 16px gap.
- Analytics: `1.8fr / 1fr` two-column split.
- Payout: `1.1fr / 1fr` with a vertical hairline divider.
- Referrals: `1fr / 1fr` intro + `repeat(3, minmax(0,1fr))` stats.
- Task form: `1fr 1fr` rows, collapsing to one column under 650px.

### 4.3 Responsive behaviour

- Mobile-first; usable at 360px.
- Tables scroll horizontally rather than collapsing.
- The navbar collapses to the essentials; no mobile drawer.

---

## 5. Shape, borders, and elevation

| Element | Radius | Border | Shadow / glow |
|---|---|---|---|
| Card / auth card | `8px` | `1px var(--line)` | none |
| Buttons | `5px` | transparent (primary) / `#ffffff10` (secondary) | inset highlight on primary |
| Inputs | `4px` | `1px #ffffff12` | focus ring `#10b9810f` |
| KPI card | `8px` | `1px var(--line)` | none |
| Status pill | `99px` | semantic 40-alpha | none |
| Ad widget | `10px` | `1px #9ee8cf33` | large soft drop shadow |
| Insight widget | `10px` | `1px #22d3ee3a` | none |
| Popup sheet | `8px` | `1px #ffffff1d` | medium drop shadow |
| Popup radio tiles | `6px` | `#ffffff1a`; checked `#10b98177` | none |

Cards use a subtle gradient (`#151519 → #101013`) instead of flat fills.
Shadows exist only where a surface floats over foreign content (widget over a
host page, popup over the browser UI). Web cards are borders + gradients, not
shadows.

---

## 6. Components

### 6.1 Buttons

Defined in `apps/web/src/styles/app.css` (`.button` family) and reused by the
utility pages in `apps/web/src/index.css`.

| Class | Appearance | Use |
|---|---|---|
| `.button.primary` | `#10b981` bg, `#041810` ink, inset top highlight, hover `#34d399` | Main action, once per view. |
| `.button.secondary` | `#19191f` bg, `#ffffff10` border, hover `#23232a` | Secondary action. |
| `.button.text-button` | Bare text, hover to `#fff` | Tertiary/inline. |
| `.button.danger` | `#451b23` bg, `#fda4af` text | Destructive. |
| `.button.small` | 8px/12px padding, 11px | Table/compact actions. |

Shared: inline-flex, 6–9px gap, `12px 18px` padding, 5px radius,
`translateY(-1px)` on hover. Loading labels change in place ("Sending…",
"Uploading…") and the button disables.

### 6.2 Inputs and selects

```css
.auth-input, .task-form select, .task-form input[type="url"] {
  padding: 12px;
  background: #131b17;
  border: 1px solid #ffffff12;
  border-radius: 4px;
  color: #c8d8ce;
}
:focus { border-color: #10b98166; box-shadow: 0 0 0 3px #10b9810f; }
```

- Labels are `.auth-label` micro-eyebrows (9px uppercase, `#85858f`).
- Placeholders `#5d7267`; required fields use the native `required`.
- File inputs are hidden behind a `.task-file` drop-line (dashed border,
  hover emerald) that shows the chosen filename.

### 6.3 Cards and panels

- `.kpi-card`, `.proof-card`, `.auth-card`, `.task-form`, `.verify-card`:
  1px `var(--line)` border, 8px radius, `#151519→#101013` gradient, generous
  padding (20–30px).
- `.panel`: no box — a `border-top` hairline plus padding. Hierarchy inside a
  panel comes from headings and spacing, not nested boxes.

### 6.4 Status pills

`.task-status` / dashboard pills: `inline-flex`, 10px text, `99px` radius,
semantic border/background (see §2.3). Always text (with an icon), never a
bare colour dot.

### 6.5 KPI cards

`.kpi-card`: eyebrow-ish top row (`10px #92929e`), value `28px` `#f2f2f6`,
footnote `9px` mono with icon; optional sparkline/ring/segments floated
bottom-right. Money is mono/tabular.

### 6.6 Tables

- `.task-table`: hairline top border, mono 8px uppercase headers (`#70707c`),
  12px `#b4b4bf` cells with `#ffffff08` row dividers.
- Links inside tables are `#34d399` → `#10b981` on hover.
- Empty states are a plain muted paragraph ("No submissions yet."), not a
  boxed illustration.

### 6.7 Empty and loading states

- Empty: centered `.empty-state` (min 200px, emerald icon, short copy naming
  the next action) or a single muted line.
- Loading: em dash (`—`) placeholders; `.spin` (1s linear) for explicit
  spinners. Errors are inline text, never toasts.

### 6.8 Progress

- Dashboard: ring/donut components and segment bars with emerald fills.
- Ad widget: 2px laser bar `linear-gradient(90deg,#10b981,#22d3ee)` with an
  emerald glow, width driven by `requestAnimationFrame` while viewable.
- Popup: 3px vault fill bar in emerald.

### 6.9 Navigation

- 80px navbar, brand at left (rotated emerald mark + wordmark), centre nav
  links (12px `#a3a3ac`, active white with 2px emerald underline), right side
  wallet balance + avatar dropdown.
- Footer: hairline top border, 10px mono notes.

### 6.10 Moderation feedback panel

Advertiser portal decisions keep semantic colour + text:

| Decision | Treatment |
|---|---|
| `auto_approved` | Emerald: "Auto-approved by Laya" + score. |
| `needs_review` | Amber: "Sent to review by Laya" + score. |
| `auto_rejected` | Red: "Auto-rejected by Laya" + score. |

Reasons as a comma-joined small line; score tabular, right-aligned.

### 6.11 Extension ad widget

The complete CSS lives in `apps/extension/lib/ad-widget.ts` inside a closed
Shadow DOM.

Structure:

```
[Ad · MeanTime] [headline / body] [progress laser] [Earned] [CTA] [⏸ ×]
```

- Container: `#15171af2` background, `1px #9ee8cf33` border, 10px radius,
  large soft shadow, max-width 640px, 6px vertical margin.
- Label badge: mono uppercase "Ad · MeanTime" with a dot, bordered.
- Headline: 14px/600 `#f8f8fa`, single line, ellipsis.
- Body: 12px `#93939e`, single line, ellipsis.
- CTA: `#10b981` bg, `#071b13` ink, 5px radius; hover `#34d399`.
- Progress laser: 2px emerald→cyan gradient at the bottom edge.
- Controls: pause (⏸) and close (×) icon buttons; the pause menu opens below
  with the four options.
- Fade-out: 450ms opacity + translate, then removal.

**Hard rules**

- Never cover the composer or the user's prompt text.
- Never shift layout: mount in the existing action/footer slot.
- Always show the "Ad · MeanTime" label; always show pause + close.
- Ad copy via `textContent` only. One ad per tab.

### 6.12 Popup

- Fixed 340px width, dark `#141418` sheet with `1px #ffffff1d` border, 8px
  radius, mono brand row (mark + MEANTIME + version), 12px base text.
- Enable toggle: pill switch, emerald `#10b981` when on, with a POWER label
  and state text.
- Display mode (standard/strict) and placement (inline/bottom-right): radio
  tiles selected with `:has(input:checked)` — emerald border `#10b98177`,
  `#10b98106` tint.
- Settings section (paused-until state, pause presets 5/10/15/60/restart/
  indefinitely) flips in from the toggle button; overview flips back.
- Stats: earned (`.toFixed(3)` mono), ads cached, pending sync.
- Primary action: full-width "Open earnings dashboard" emerald button.
- All state flows through `lib/storage.ts` (`STORAGE_KEYS`); the service
  worker may be suspended at any time.

---

## 7. Motion

- Default transitions: `background-color`/`color`/`border-color` at `.2s`.
- Page/container entrance: `rise` keyframe (opacity + 14px translate, .45s).
- Progress: `transition-all` on web; the widget laser updates via
  `requestAnimationFrame` only while viewable.
- Spinner: `.spin` 1s linear infinite.
- The reference has ambient loops (`flicker`, `energy` on the landing hero,
  `spin` on the vault orbit) — kept only on the landing page; do not add
  looping motion to utility pages.
- Respect `prefers-reduced-motion`: the product works without animation.

---

## 8. Accessibility

- All interactive elements are native `<button>`, `<a>`, `<input>`,
  `<select>`, or `<textarea>`.
- Visible focus: `2px solid #10b981` outline on web buttons/links/inputs;
  form focus uses border + ring.
- Icon-only buttons (widget ⏸/×) have `title`; `aria-label` before public
  release.
- Status is never conveyed by colour alone: pills include text (+ icon).
- Tables use real `<thead>`/`<tbody>`/`<th>` semantics.
- Form fields are labelled in visible text; placeholders are examples, not
  labels.
- Minimum target size: 32px for icon controls.
- The ad label is textual, not icon-only.
- The extension menu is keyboard-focusable buttons; a full focus trap is a
  planned improvement.

---

## 9. Content and tone

### Voice

- Plain, specific, calm.
- Say the number: "55%", "$5.00", "5 seconds", "75% visible".
- Admit limits: "If the AI answers faster than 5 seconds, the ad closes early
  and will not reach the 5-second payout threshold."
- Never promise guaranteed income.

### UI copy conventions

| Instead of | Write |
|---|---|
| "Oops! Something went wrong :(" | "Failed to load: <reason>" |
| "Click here to withdraw now!!!" | "Request payout" |
| "Free money" | "Earn $0.10 per approved task" |
| "Submit" (vague) | "Submit for review", "Create campaign" |

- Sentence case for buttons.
- Use "ad" openly; sponsored insights carry "Sponsored insight · MeanTime".
- Money: `$0.0040` when precision matters, `$4.20` for balances, `$0.123`
  (3dp) for popup vault. Durations: `5.0s`.
- Dates use the browser locale.

---

## 10. Implementation conventions

### CSS architecture

- The ported reference stylesheets live in `apps/web/src/styles/`
  (`app.css`, `pages.css`, `responsive.css`, `refresh.css`, `workflow.css`)
  and are imported by `__root.tsx`.
- `apps/web/src/index.css` keeps the Tailwind layers + the production-only
  surfaces with no reference counterpart: `.studio-auth` (advertiser
  credential gate), `.auth-*` (sign-in/up), `.doc-*` (privacy/terms/
  resources), `.task-*` (task center), `.verify-*` (verify-email).
- Tailwind utility classes remain available for one-off layout tweaks
  (flex/grid/gap).
- No CSS modules, styled-components; inline styles only for dynamic values
  (progress width, per-row tints).

### Component conventions

- Ported page components live in `apps/web/src/experience/pages/`;
  shared chrome in `apps/web/src/experience/components/` (`Layout`,
  `Brand`, `Nav`) and `apps/web/src/experience/ui/` (Radix-based dropdown,
  dialog, sheet using `cn` from `apps/web/src/lib/utils.ts`).
- Route files (`src/routes/*.tsx`) are thin: they import a page component or
  render one of the utility patterns directly.
- Loading placeholders are em dashes (`—`); errors are inline text; buttons
  disable during async work and change their label.

### Extension conventions

- Widget styles are single CSS strings inside a closed Shadow DOM.
- Never rely on host page CSS variables or class names.
- The content script stays runtime-dependency-free (no React).
- Prefer `textContent` over `innerHTML` for all ad/insight copy.
- No remote fonts or remote images (MV3 CSP); brand assets are bundled from
  `apps/extension/public/`.

---

## 11. Do / Don't

| Do | Don't |
|---|---|
| Use emerald for earned/primary. | Colour every card or heading green. |
| Use hairline borders and gradients to group content. | Add drop shadows to web cards. |
| Show precise money in mono/tabular digits. | Use proportional digits that jitter. |
| Keep the ad small and dismissible. | Cover the prompt or block the send button. |
| Show a clear "Ad · MeanTime" label. | Hide sponsorship or make it look native. |
| Explain a rejected campaign with score and reasons. | Show a generic "Error" with no next step. |
| Use sentence case and plain verbs. | Use ALL CAPS sentences, exclamation marks, urgency. |
| Let the user pause indefinitely. | Re-prompt repeatedly after a dismiss. |
| Fail silent when an ad cannot be mounted. | Show a broken/empty ad container. |
| Reserve cyan for sponsored insights. | Use cyan for general UI accents. |

---

## 12. File map

| Concern | File |
|---|---|
| Global base + utility-page classes | `apps/web/src/index.css` |
| Ported reference stylesheets | `apps/web/src/styles/*.css` |
| Tailwind tokens (HSL palette) | `apps/web/tailwind.config.js` |
| Shared chrome + nav | `apps/web/src/experience/components/Layout.tsx` |
| Ported page components | `apps/web/src/experience/pages/*.tsx` |
| `cn` class merge helper | `apps/web/src/lib/utils.ts` |
| API client + token storage | `apps/web/src/lib/api.ts` |
| Auth form (sign-in/up) | `apps/web/src/lib/auth-form.tsx` |
| Ad widget CSS + DOM | `apps/extension/lib/ad-widget.ts` |
| Insight widget CSS + DOM | `apps/extension/lib/insight-widget.ts` |
| Popup markup + CSS | `apps/extension/entrypoints/popup/index.html` |
| Popup logic | `apps/extension/entrypoints/popup/main.ts` |

> Note: the pre-port light design's `lib/shell.tsx`, `lib/ui.tsx`, and
> `lib/format.ts` were removed after the port left them with no importers.
