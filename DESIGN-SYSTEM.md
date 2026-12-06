# MeanTime — Design System

**Status:** Implemented for web + extension  
**Last updated:** 2026-12-05  
**Related docs:** [PRD.md](./PRD.md) · [ARCHITECTURE.md](./ARCHITECTURE.md) · [AGENTS.md](./AGENTS.md)

---

## 1. Design intent

MeanTime is an ad product that must not feel like an ad product. The visual
language is a **dark, technical instrument** (with a generated light mode,
§2.6): near-black surfaces, hairline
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

- Ad and insight pill (one stylesheet, `PILL_CSS` in
  `packages/shared/src/pill.ts`, used by the extension *and* the web previews):
  dark `#15171af2` surface, `#ffffff14` hairline, ink `#e6e8eb`, muted
  `#8b939c`, emerald `#10b981` only for the CTA text and the 2px progress bar.
  Light theme (`data-theme="light"`): `#ffffff` surface, `#0000001a` line,
  ink `#1f2328`, muted `#59636e`, emerald `#047857` (AA on white).
- Logo tile (`.mt-logo`, left of the copy): `--mt-tile` fill (`#ffffff0d`,
  light `#0000000a`), 9px radius. It holds the advertiser's static logo or,
  without one, a monogram (the link's first letter) in muted ink. It never
  takes the accent.
- The insight pill is the same shell with a dashed badge ("Tip", or
  "Sponsored" for advertiser-written insights) and no progress bar.
- Popup: `--bg:#141418`, `--accent:#10b981`, `--accent-soft:#317951`,
  `--emerald-bright:#d5f7e9`, `--amber:#fbbf24`, `--red:#f87171`;
  `border: 1px solid #ffffff1d` on the sheet; fixed 340px width. Every
  other colour in the popup stylesheet is a role variable (`--muted`,
  `--faint`, `--hairline`, `--field-bg`, `--tile-on-text`, …), never a
  hard-coded hex, so `:root[data-color-mode="light"]` can swap the whole
  set. Light: `--bg:#ffffff`, `--page:#ececef`, `--text:#3a3a44`,
  `--strong:#111114`, `--muted:#4c4c56`, `--emerald-bright:#047857`
  (AA on white), `--amber:#b45309`, `--red:#dc2626`. The popup's mode is its
  own, separate from the ad theme in `ExtensionSettings.theme`.
- The in-page pause menu uses the pill's own surface tokens
  (`--mt-menu-surface`) and opens up or down toward the side with room.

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
- Dim gray text is lifted slightly at build time (`readableText` in
  `apps/web/light-theme.js`), so very low-contrast hints stay legible.

### 2.6 Light mode

The web app has a light mode. Dark stays the reference design; light is
derived from it, not drawn separately.

- **Switch:** `data-color-mode="light" | "dark"` on `<html>`, set before first
  paint by `COLOR_MODE_SCRIPT` (`src/lib/theme.ts`). The choice is stored as
  `mt_color_mode`; with none stored the page follows
  `prefers-color-scheme`, live. The toggle (`ThemeToggle`, `.theme-toggle`,
  32px square hairline button, sun/moon icon) sits at the left of the navbar
  actions on every shell, admin included. Do not use `data-theme` for the
  site: the ad pill already owns that attribute.
- **Generation:** the PostCSS plugin `apps/web/light-theme.js` runs last and
  rewrites every literal colour in the stylesheets to a custom property
  (`--lt-*`, `--lts-*` shadows, `--ltc-*` text, `--lth-*` HSL triplets),
  defined on `:root` with the original value and on
  `:root[data-color-mode="light"]` with an OKLCH lightness remap. Surfaces turn
  pale, text turns dark, accents darken to read on white and keep their hue.
  Write CSS colours as literals in dark terms; the light value follows.
  Declarations inside a `[data-color-mode="light"]` rule are left as written:
  they already hold light values, so write them in light terms. Use that to
  pin a colour that must not change: QR codes (`.mfa-qr`, `.funds-qr>img`)
  keep a white frame in both themes, because scanners need a light quiet
  zone around the code.
- **What the plugin cannot see:** colours in TSX (SVG attributes, Recharts
  props, inline styles, canvas). Use the shared variables in `index.css`
  instead of literals there: `--chart-track`, `--chart-grid`, `--chart-tick`,
  `--chart-label`, `--chart-tooltip-bg`, `--chart-tooltip-border`,
  `--chart-needle`, `--map-empty`, `--map-focus`, `--road`, `--road-edge`,
  `--journey-line`. Accent hues (emerald, cyan, amber, red) may stay literal.
  Recharts tooltips spread `chartTooltip`
  (`experience/components/chart-tooltip.ts`) rather than styling their own.
  The hero canvas (`ThunderField`) keeps its own dark and light palettes.
- **The ad pill** (`@meantime/shared/pill`) is injected verbatim and is not
  processed. Web previews pass `data-theme` from the site mode unless a page
  lets the user pick one (the simulator), so a preview matches what the
  extension would show on a light or dark host.
- The extension is unchanged: its widget follows the host page's theme on its
  own.

---

## 3. Typography

### 3.1 Families

```css
body  { font-family: "Inter", sans-serif; font-size: 15px;
        font-optical-sizing: auto; text-rendering: optimizeLegibility;
        -webkit-font-smoothing: antialiased; }   /* dark mode */
.mono { font-family: "JetBrains Mono", monospace; font-weight: 450; }
```

- Inter is loaded from Google Fonts as the variable font with the optical-size
  axis (`opsz 14..32`, weights 400–800; the reference uses 450/500/550/650
  steps), so small text gets the wider text cut.
- Font smoothing: grayscale antialiasing in dark mode, where subpixel
  rendering makes light-on-dark text look heavy and fuzzy; the browser default
  in light mode.
- JetBrains Mono is the accent face: eyebrows, KPI footnotes, technical
  labels, table headers, tabular money.
- The extension popup uses the same stacks (bundled system fallback; MV3 CSP
  forbids remote fonts, so the popup relies on locally installed/system
  fallbacks). Its body sets `-webkit-font-smoothing: antialiased`,
  `-moz-osx-font-smoothing: grayscale`, `text-rendering: optimizeLegibility`,
  `font-kerning: normal` and `font-synthesis: none`. Smoothing only takes
  effect on macOS; Linux and Windows Chrome follow the OS rasteriser, so
  popup legibility rests on size and contrast: no text below 8px (the old
  6–7px micro labels are 8–9px) and greys lifted toward `#80808b`.

### 3.2 Scale

| Role | Spec | Notes |
|---|---|---|
| Hero | `69px`, weight 650, `#27dca2` highlight span | Landing only. |
| Page title | `33px`, weight 550 | `.page-heading h1`, `.doc-page h1`. |
| Card/auth title | `20px`, weight 550 | `.auth-card h1`, `.verify-card h1`. |
| Section title | `15–16px`, weight 500–550 | `.panel-header h2`, `.doc-section h2`. |
| Body | `13px` (utility pages) – `15px` (app default) | |
| Eyebrow | `10px`, weight 500–600, `#85858f`, `.08em` tracking | `.eyebrow`, `.auth-label`. |
| Mono micro | `8.5–9.5px`, uppercase, `.08em` tracking | `.technical-label`, table headers. |

Tailwind's `text-xs` / `text-sm` / `text-base` are raised to 13 / 15 / 16px
(`tailwind.config.js`) to match. Nothing on the web goes below 8.5px; new
micro-labels start at 9.5px.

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
| Ad / insight pill (`.mt-wrap`) | `12px` | `1px #ffffff14` | `0 6px 20px #00000047` |
| Pill logo tile | `9px` | none | none |
| Demo view toast (`.chat-toast`) | `10px` | `1px #ffffff17` | `0 10px 28px #0007`, 10px backdrop blur |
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

- Every text field, textarea and select takes that border and ring on focus,
  never an outline (`index.css` base layer). Chrome counts a click into a
  field as `:focus-visible`, so an outline would flash on every click.
- A field drawn borderless inside a box (amount boxes, the invite link,
  number fields, country search) leaves the ring to the box via
  `:focus-within`; underline-only boxes turn their underline `#10b98166`.
  The simulator's chat composer and prompt window copy other products and
  show no emerald ring.

- Labels are `.auth-label` micro-eyebrows (9px uppercase, `#85858f`).
- Placeholders `#5d7267`; required fields use the native `required`.
- File inputs are hidden behind a `.task-file` drop-line (dashed border,
  hover emerald) that shows the chosen filename.
- Range sliders always come with − and + step buttons: use
  `<RangeStepper>` (`components/RangeStepper.tsx`, styles in
  `styles/controls.css`), never a bare `<input type="range">`. Each press
  moves one `step`; holding repeats. The buttons are 26px hairline squares
  (32px at ≤640px), are disabled at the bounds, and are named after the
  slider ("Bid per 1,000 verified views: increase by 0.5"). Shift-press
  moves ten steps.
- A money or count figure someone may want exactly gets a typed box:
  `<RangeStepper exact={…}>` puts a bare `<NumberField>`
  (`components/NumberField.tsx`) after the + button, and a stand-alone
  `<NumberField>` (− box +) covers a figure with no slider, like the total
  cap. The box reads "$1,250", "1 250" or "12.5", commits on Enter or blur,
  rounds and clamps to the field's range (which may run past the slider's
  ends), and Escape puts the last value back. ↑ / ↓ step, Shift for ×10.
  Steps land on a grid from `anchor` (default `min`), so pick it to match
  the figure: the slider's start for an exact box, 0 for the total cap, so
  a $1 floor does not turn 700 + $100 into 701.
  Mono text, `$` prefix in `#85858f`, same hairline border as the buttons.
- A reference, wallet number or other value someone pastes elsewhere gets a
  `<CopyButton>` (`components/CopyButton.tsx`) right after it: an icon
  button named "Copy <what>" that turns to a check for 1.6s and says
  "Copied" through a polite live region. A failed copy says to select the
  text by hand. Never put one on an audited reveal (the merch address).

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
- A list section uses `.panel` + `.panel-header`: sentence-case `h2` at left,
  a mono uppercase count at right ("3 EVENTS", "1 MEMBER"). Filters above a
  list are a `.segmented-switch` with `aria-pressed` buttons.

### 6.7 Empty and loading states

- Empty: centered `.empty-state` (min 200px, emerald icon, short copy naming
  the next action) or a single muted line.
- Loading: em dash (`—`) placeholders; `.spin` (1s linear) for explicit
  spinners. Errors are inline text, never toasts.
- One exception: the demo chat (landing hero, `/extension`, simulator, auth
  aside) shows a short view toast (`.chat-toast`, 4.2 s) pinned to the edge of
  the chat container when a pill ends: "Ad view complete", "Answer arrived
  first", "Ad dismissed", "No ad on this prompt", "View not verified". It
  describes how the system behaves and never takes over the conversation.
  It is never a "you earned $x" section, and the real extension shows
  nothing on completion. The pill simply fades out.

### 6.7a Money

- `money(mills, digits)` truncates, never rounds: a $4.999 balance reads
  "$4.99" next to a $5.00 threshold, never "$5.00". Ledger and payout views
  pass `digits = 3`.
- Production never shows sample or placeholder amounts. A visitor sees "—"
  or the real rate ("$0.10 per approved task"), not a fake "$0.002 earned".

### 6.8 Progress

- Dashboard: ring/donut components and segment bars with emerald fills.
- Ad widget: 2px laser bar `linear-gradient(90deg,#10b981,#22d3ee)` with an
  emerald glow, width driven by `requestAnimationFrame` while viewable.
- Popup: 3px vault fill bar in emerald.
- Rewards path: the dotted journey line stays grey and fills in
  `var(--emerald)` from $0 to the member's lifetime earnings, in proportion
  between milestones. The marker is an emerald dot ringed in road colour,
  with the amount (tabular, 14px) over a quiet "You're here" caption beside
  it, set like the gift labels: no pill, no caps, no glow. The tag has a
  page-coloured backing so the road can pass behind it; under 650px it
  hangs below the dot. Signed out or loading: no fill and no marker, never
  a sample figure.

### 6.9 Navigation

- 80px navbar, brand at left (rotated emerald mark + wordmark), centre nav
  links (12px `#a3a3ac`, active white with 2px emerald underline), right side
  wallet balance + avatar dropdown.
- Visitors get the public link set (Insights, Reward path, Extension,
  Simulator, Docs) and three CTAs on the right: "For brands" (quiet text link),
  "Sign in" (ghost) and "Get started" (the one emerald button). Members never
  see the CTAs; visitors never see a balance.
- Signed-in members and advertisers get a notification bell (`.nav-bell`,
  30px round, quiet grey, hairline ring on hover/open) left of the balance.
  Unread count is a small emerald badge (`.nav-bell-count`, 9px mono, `9+`
  cap). The popover (`.inbox-panel`, max 360px, `#0f0f13`, hairline border)
  has a mono "NOTIFICATIONS" eyebrow with "Mark all read", then
  `.inbox-item` rows: a dot (`.inbox-dot`, emerald when unread, red for
  `.bad` outcomes such as a rejection), bold title, one-line body and a mono
  relative time. Empty state says updates arrive here instead of email; a
  loading inbox shows `—`. A failed load hides the badge, never an error.
- Footer: hairline top border, 10px mono notes.

### 6.10 Moderation feedback panel

Advertiser portal decisions keep semantic colour + text:

| Decision | Treatment |
|---|---|
| `auto_approved` | Emerald: "Auto-approved by Laya" + score. |
| `needs_review` | Amber: "Sent to review by Laya" + score. |
| `auto_rejected` | Red: "Auto-rejected by Laya" + score. |

Reasons as a comma-joined small line; score tabular, right-aligned.

### 6.10a Admin review deck and advertiser funds

The admin queue is a deck, not a form: one sheet per item, so an operator
reads a decision rather than filling one in.

- **Connect panel** spans the full content width; the operator key field and
  "Open live queue" sit on one row and wrap below 760px.
- **Stats strip** (`.admin-deck-stats`): five hairline-divided cells (8px mono
  label, 17px tabular figure) for queue depth and reserve health
  (cash vs advertiser balances vs user liability). A reserve short of
  liability turns its figure amber, never red-on-red.
- **Sheet** (`.deck-sheet`): the item's headline figure (`.deck-amount`, 38px
  tabular) or the real ad pill, a 2-column `.deck-facts` grid, Laya's verdict
  and risk as bars with the recommendation in words, then the action row.
  Laya is labelled "advises"; approve/reject are always the operator's buttons.
- **Money flow** (`.deck-flow`): `platform:cash → advertiser:{id}` style line
  so the ledger effect of an approval is visible before clicking.
- **Reference** (`.deck-reference`): dashed emerald box with the `MT-`
  reference in mono, letter-spaced, for matching against a bank statement.
- **Shipping address** (`.deck-address`): hidden by default behind a "Reveal"
  button that explains it is logged; once shown it hides itself after 60 s.
- **Keys**: J / K move between sheets; buttons stay the primary control.
- **Advertiser funds strip** (`.funds-strip`): balance, spent, awaiting
  payment, a one-line hint and "Add funds". A zero balance is amber.
  Advertiser labels say what a status means to them ("awaiting payment",
  "credited", "not received").
- **Funds form** (`.funds-form`): four numbered steps in a `.funds-steps`
  rail (Amount, How to pay, Pay, Status), each a mono step number beside a
  sentence-case label, so the order of decisions is obvious and only the
  current step's body is open. "Amount" is one large typed field with a `$`
  prefix and `USD` suffix, a tabular line under it with what that buys at the
  campaign's CPM ("≈ 8,000 verified views at your $2.50 CPM"), and only then
  a small "Quick picks" row of chips (`.funds-quick`) that fill the field.
  "How to pay" lists each rail as a card (`.funds-methods-v2`) saying what it
  asks for and how long the credit takes. When opened from "Pay to go live" or
  a notification, a chip (`.funds-for`) names the campaign the credit will
  put live. The issued reference (`.funds-issued`) repeats the amount, shows
  the `MT-` code in the dashed box and says to type it in the payment's
  memo / reference field.
- **Funds status timeline** (`.funds-timeline`): every request carries a
  three-dot line (waiting for payment → being checked → credited / not
  credited) with the current dot filled; a rejected request shows the
  reviewer's reason (`.funds-row-reason`) in plain text under it, never a
  bare "rejected".
- **Admin fund card**: a numbered statement checklist (`.deck-fund-checks`:
  the amount, the `MT-` reference or payer transaction id, not already
  credited, copy the statement line id) above the action row, and the approve button names its effect ("Credit $250.00 to
  Acme"). The reviewer note is required to reject a fund request, and its
  placeholder says the advertiser will see it.
- **Admin workspace shell** (`admin-workspace.css`): on the admin host the
  navbar shows section links (`.admin-section-nav`, `?section=`; a review
  key sees content sections only), a mono countdown to the 8-hour session's
  end (`.admin-session-clock`), a "Lock" button (`.admin-lock-button`) that
  clears the key, and a quiet "Site" link back. On the main site the
  workspace menu shows "Admin console" only while a session is open.
- **Approved, unfunded campaign**: the studio status reads
  "APPROVED · PAY TO GO LIVE" in amber mono with a primary "Pay to go live"
  button; header actions (`.heading-actions`) wrap rather than overflow on
  narrow screens.

### 6.10b Campaign studio budget and variants

- **Budget**: a daily cap slider and an optional total cap with 7 / 14 /
  30-day preset chips and a "No total cap" choice. The daily cap is a
  `<RangeStepper>` with an exact box (typed up to $100,000); the total cap is
  a `<NumberField>` whose − / + move by one day's cap (typed up to
  $1,000,000). Bids take a typed figure to the cent. In the analytics quick
  edit the bid and both caps are sliders with an exact box.
- **Drafts**: an unsaved new campaign is kept in this browser
  (`lib/studio-draft.ts`, `mt_studio_draft`, 30 days) and comes back with a
  "Picked up your unsaved campaign" toast that has a Discard action.
  Switching campaigns, starting a new one or signing out asks before throwing
  edits away; leaving the page with unsaved edits to a saved campaign asks
  too. Signing out removes the draft.
  Never label either as a minimum; delivery is pay-per-verified-view.
- **Forecast** (`.forecast-block`): a weekly range, not a single figure. The
  high end is the large tabular number (`.forecast-number`), the arithmetic
  sits under it in a small mono line (`.forecast-math`: daily cap ÷ cost per
  view × 7, limited by the total cap), and the low end (a quarter of that
  spend) is a muted line (`.forecast-low`). Sample figures render only in dev.
- **Variants**: a segmented switch (`.variant-tabs`) for A / B / C, a dashed
  "Add variant" button (`.variant-add`) while fewer than three exist, and a
  small remove icon (`.variant-remove`) on B and C. Removing B relabels C as
  B; A cannot be removed.

### 6.10c Member profile

`/profile` reads as a profile first and a settings page second
(`ProfilePage.tsx`, `styles/security.css`).

- **Hero card**: one gradient card. On the left: a 96px photo (initials
  without one), the display name as a 32px heading, the email with a
  Verified (emerald) or Not verified (amber, §2.3) pill, and "Member since".
  On the right, behind a hairline: **Account checks**, a three-segment bar
  plus one row each for email, payout source and two-step sign-in. A
  finished row shows a filled emerald lamp with a check. An unfinished one
  shows a hollow lamp and links to its section. The card stacks below
  960px.
- **Editing stays in place**: the photo has a small camera chip that opens
  the upload / remove menu, and the name has a pencil that turns it into an
  inline field with Save / Cancel. Escape cancels. No form is open by
  default.
- **Payout sources**: a 2 × 2 tile grid, one tile per method. A set tile
  shows the nickname and a masked detail, and the preferred one gets an
  emerald hairline and a Preferred pill. An unset method is a compact
  dashed row (icon, name, "+ Add" on the right) that keeps its own height
  rather than stretching to match a saved tile; saved sources sort first.
  Shipments use a dashed empty box until a claim exists.
- **Two-step setup spans the page**: the QR code, steps and setup key fill
  the left; the code field and Confirm / Cancel sit in a 300px column
  behind a hairline on the right. The two stack below 820px. Other pages
  that reuse the panel keep the narrow 520px form.

### 6.11 Extension ad widget

The complete CSS lives in `apps/extension/lib/ad-widget.ts` inside a closed
Shadow DOM.

Structure:

```
[logo] [Ad] Headline…………………  [CTA]  ⏸ ×
            Body, up to two lines
▔▔▔▔▔▔▔▔▔▔▔ 2px view progress
```

Source of truth: `PILL_CSS` and the label constants in
`packages/shared/src/pill.ts`. The extension injects it into a closed shadow
root; the web root route injects the same string globally, so the landing
hero, `/extension` and admin review render byte-identical markup (`mt-*`).

- Root `.mt-wrap`: flex row, 10px gap, `7px 6px 7px 8px` padding, min-height
  52px, 12px radius, 13px/18px text inheriting the host font. All state is on
  the root (`data-theme`, `data-placement`, `data-menu`, `data-kind`).
- Width: every placement spans its container, with no max-width caps.
  `thinking_indicator` and `preview` are `width: 100%`. `above_composer` is
  absolutely positioned 8px above the composer (`left: 0; right: 0`, zero
  layout shift) with a one-line body.
- Logo tile: 36px square (32px at ≤480px), 9px radius, `aria-hidden`. It shows
  the campaign's logo (`object-fit: cover`) only when `isSafeLogoSrc` passes
  (a PNG/JPEG/WebP base64 data URL). Otherwise, or if the image fails to load
  (e.g. host-page CSP), it shows `adMonogram(targetUrl)`. Insights show a muted
  glyph in the same tile.
- Badge: "Ad" (or "Tip" / "Sponsored"), 11px/500, 1px hairline, 4px radius.
  Sentence case, never mono uppercase.
- Headline: 600 weight, single line, ellipsis. Body: 12px muted, clamped to two
  lines (one above the composer).
- CTA: transparent with hairline border, emerald 12px/600 text, 32px tall,
  max 40% of the pill.
- Controls: 32px pause (⏸) and close (×) icon buttons. Close is labelled
  "Close ad — no payout for this view". The pause menu lists the shared
  `PAUSE_OPTIONS` (5, 10, 15 min, 1 hour, until the browser restarts, until I
  turn it back on).
- Narrow viewports (≤480px): the CTA wraps to its own 28px row under the copy,
  indented 42px to line up with the text; pause and close stay top-right.
- Fade-out: 300ms opacity, then removal; no motion under
  `prefers-reduced-motion`.

**Hard rules**

- Never cover the composer or the user's prompt text.
- Never shift layout: mount in the existing action/footer slot.
- Always show the "Ad" badge; always show close (and pause on ads).
- Ad copy via `textContent` only. One ad per tab.
- The only image is the static brand logo: ≤24 KB, 128px square, PNG, JPEG or
  WebP, never SVG (`AD_LOGO`). No other imagery, animation or video.
- One pill everywhere: the landing hero, `/extension`, the simulator, the
  campaign studio, the admin live queue and the auth aside all render
  `AdBox` → `PILL_CSS`. Do not fork a page-local ad card.

**Platform skins (demo chat only).** The demo chat lets visitors pick a host
(ChatGPT, Claude, Gemini, DeepSeek, Grok). `ChatWorkspace` sets
`data-platform`, and `workflow.css` recolours only the chat surface: the
background, browser bar, composer, message bubbles and starters. The pill
never changes per host, because the real extension brings its own surface.

### 6.12 Popup

- Fixed 340px width, dark `#141418` sheet with `1px #ffffff1d` border, 8px
  radius, mono brand row (mark + MEANTIME + version), 12px base text.
- Header actions: a sun/moon button switches the popup between dark and light
  (the icon shows the mode a click switches to). Unset, it follows
  `prefers-color-scheme`; a click is saved under
  `STORAGE_KEYS.POPUP_COLOR_MODE`. It works signed out. The settings icon
  only shows when signed in, since its panel needs an account.
- Signed-out form: EMAIL, then PASSWORD with a "Forgot password?" link on the
  label row (opens `/forgot-password` on the website in a new tab, with no
  email in the URL; hidden while creating an account), an eye button that
  shows or hides the password (`aria-pressed`), and a "Caps Lock is on." hint
  under the field while typing.
- Enable toggle: pill switch, emerald `#10b981` when on, with a POWER label
  and state text.
- Radio tiles, selected with `:has(input:checked)` (emerald border
  `#10b98177`, `#10b98106` tint), in this order: "While you wait" (Ads and
  insights / Insights only), "Keep the ad" (Until the ad finishes / Only while
  thinking; hidden in insights-only mode), "Placement" (Thinking bubble /
  Above prompt box). Labels come from `DISPLAY_MODE_COPY` and
  `CONTENT_MODE_COPY` in `@meantime/shared/pill`.
- Settings section (top-right config icon): per-site switches for ChatGPT,
  Claude, Gemini, DeepSeek and Grok, then the shared pause list. The web
  `/extension` popup replica uses the same list and labels.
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
- The landing hero ribbon (`ThunderField`) is the one orchestrated moment: a
  1.4 s intro fade, then a slow drift of 33 strands twisting around a still
  spine, with a single light pulse crossing it (every 6.2 s at rest, 2.6 s
  while the demo prompt runs). Reduced motion draws one still frame.
- The auth aside replays the product moment (prompt, thinking dots, pill
  filling, then the view toast) on a quiet 8 s loop. It is decorative
  (`aria-hidden`, `inert`) and shown as a still, completed frame under
  reduced motion.

---

## 8. Accessibility

- All interactive elements are native `<button>`, `<a>`, `<input>`,
  `<select>`, or `<textarea>`.
- Visible focus: `2px solid #10b981` outline on buttons, links,
  checkboxes and `[tabindex]` elements, for keyboard focus only
  (`:focus:not(:focus-visible)` drops the outline, so a click on a chart or
  card never draws the browser's black ring). Text fields and selects use
  border + ring (§6.2). The extension popup and depiction page follow the
  same rules.
- Icon-only buttons carry both `aria-label` and `title`, with the same
  state-describing text ("Show password" / "Hide password", "Open MeanTime
  extension" / "Close MeanTime extension"). Toggles also expose
  `aria-pressed` or `aria-expanded`.
- Decorative Lucide icons and canvases get `aria-hidden="true"`. `BrandMark`
  is decorative by default; `Logo` is the named link ("MeanTime home").
- Every page starts with a "Skip to content" link (first Tab stop, emerald
  border, off-screen until focused). Client navigation moves focus to
  `main#main` (`tabIndex={-1}`, no visible outline); the first load does not.
- Each route sets a distinct document title: `<Page> | MeanTime`.
- Keyboard shortcuts: `?` opens the list, `g` then a letter jumps to a page
  (h, d, e, i, r, p, f, a). Never bind Ctrl/Cmd/Alt chords, `/`, `'` or
  F-keys (the browser owns them), and never fire while focus is in an input,
  menu, listbox, combobox or dialog. Shortcut keys render as `<kbd>`.
- Form errors use `role="alert"` and are linked to their field by
  `aria-describedby` with `aria-invalid`; busy forms set `aria-busy`.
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
- Feature stylesheets sit beside them and are also imported by
  `__root.tsx`: `controls.css` (slider steppers, number fields, copy
  buttons), `studio.css`,
  `analytics-edit.css`, `funds.css`, `admin-workspace.css`,
  `rewards-path.css`.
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
| Docs site theme (Starlight) | `apps/docs/src/styles/theme.css` |
| Ported page components | `apps/web/src/experience/pages/*.tsx` |
| `cn` class merge helper | `apps/web/src/lib/utils.ts` |
| API client + token storage | `apps/web/src/lib/api.ts` |
| Auth form (sign-in/up) | `apps/web/src/lib/auth-form.tsx` |
| Pill CSS + labels + pause list (shared) | `packages/shared/src/pill.ts` |
| Pill shadow host | `apps/extension/lib/pill-host.ts` |
| Ad widget DOM | `apps/extension/lib/ad-widget.ts` |
| Insight widget DOM | `apps/extension/lib/insight-widget.ts` |
| Web pill (React) + `LogoTile` | `apps/web/src/experience/components/AdBox.tsx` |
| Logo upload + re-encode | `apps/web/src/experience/components/studio/CreativeFields.tsx` |
| Demo chat, view toast, platform skins | `apps/web/src/experience/chat/ChatWorkspace.tsx`, `apps/web/src/styles/workflow.css` |
| Pinned demo replies | `apps/web/src/experience/chatResponses.ts` |
| Admin review deck | `apps/web/src/experience/components/AdminLiveQueue.tsx`, `apps/web/src/styles/admin.css` |
| Advertiser funds strip + form | `apps/web/src/experience/components/studio/AdvertiserFunds.tsx` |
| Slider with − / + steppers | `apps/web/src/experience/components/RangeStepper.tsx`, `apps/web/src/styles/controls.css` |
| Typed number with − / + | `apps/web/src/experience/components/NumberField.tsx`, `apps/web/src/styles/controls.css` |
| Copy button | `apps/web/src/experience/components/CopyButton.tsx`, `apps/web/src/styles/controls.css` |
| Studio draft (unsaved campaign) | `apps/web/src/lib/studio-draft.ts` |
| Analytics quick edit | `apps/web/src/experience/pages/AdvertiserAnalyticsPage.tsx`, `apps/web/src/styles/analytics-edit.css` |
| Rewards path fill | `apps/web/src/experience/pages/RewardsPage.tsx`, `apps/web/src/styles/rewards-path.css` |
| Notification bell + inbox | `apps/web/src/experience/components/NotificationBell.tsx`, `apps/web/src/styles/admin.css` |
| Reward product photos | `apps/web/public/rewards/*.webp` |
| Popup markup + CSS | `apps/extension/entrypoints/popup/index.html` |
| Popup logic | `apps/extension/entrypoints/popup/main.ts` |

> Note: the pre-port light design's `lib/shell.tsx`, `lib/ui.tsx`, and
> `lib/format.ts` were removed after the port left them with no importers.
