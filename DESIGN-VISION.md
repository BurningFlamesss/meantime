# MeanTime — UI/UX Vision & Agent Build Brief

**Status:** Proposed (v0.2 design direction — not yet implemented)
**Created:** 2026-11-07
**Related docs:** [PRD.md](./PRD.md) · [ARCHITECTURE.md](./ARCHITECTURE.md) · [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md) · [AGENTS.md](./AGENTS.md) · [TASKS.md](./TASKS.md)

> This document does three things:
> 1. States what MeanTime is and what it aims to do.
> 2. Defines the visual/UX concept for every major surface (user, advertiser, admin)
>    so the product "clicks" within seconds of landing on it.
> 3. Ends with a **self-contained agent prompt** that can be handed to a coding
>    agent to build the exact designs described here.
>
> Relationship to `DESIGN-SYSTEM.md`: that file governs what exists today and
> remains authoritative for tokens, type, spacing, and motion. This document
> **extends** it with signature modules; it never contradicts it.

---

## 1. What MeanTime is

MeanTime is a text-only micro-advertising network for the moment every AI-assistant
user knows: **the wait between submitting a prompt and the answer arriving.**

When someone sends a prompt to ChatGPT, Claude, Gemini, DeepSeek, or Grok, the
MeanTime browser extension shows one small, clearly-labelled line of sponsored
text in that gap. The user keeps **55% of the advertiser's bid** for every
**verified 5-second view** (75% visible, page visible, window focused). Every
impression is settled server-side through a single-use HMAC lease and a
double-entry ledger. Prompt text is never read; raw IPs are never stored.

Four surfaces exist today (all built and smoke-verified — see `TASKS.md`):

1. **The extension** — prefetch + local cache, single-use leases, viewport
   timer, batched privacy-safe telemetry.
2. **The API** — Fastify 5: leases, ingestion, 5-layer anti-fraud, moderation
   (deterministic policy + open-source Laya classifier, fails closed), ledger.
3. **The web app** — TanStack Start + React 19: user earnings, tasks, referrals,
   payouts, advertiser self-serve portal, reviewer console.
4. **Shared contracts** — zod validators, crypto, Drizzle/PostgreSQL schema.

## 2. What it aims to do

| For | Aim |
|---|---|
| **Users** | Turn dead spinner time into money they can see, understand, and withdraw — with zero surveillance and total control (dismiss, snooze, pause). |
| **Advertisers** | Give small technical brands the one thing display advertising never did: *provably human, verified attention* in front of a high-intent audience, self-serve, with honest metrics they can trace to the impression level. |
| **The market** | Prove that an ad product can be honest by design — verified payouts, radical transparency, privacy as architecture rather than policy. |

The promises the UI must make legible at all times:

- **How much?:** every screen leads with the number that matters to that role.
- **Why?:** every number can be explained in one line ("5,000 ms active view ×
  55% of a $0.020 bid").
- **Can I verify it?:** every claim links to its source rows (transparency log,
  per-impression receipts, moderation scores).

## 3. Design thesis: honesty *is* the interface

The web is hostile to ads because users cannot verify any of the bargain:
what was shown, to whom, whether it was counted, who got paid. MeanTime can
verify all of it — so the UX strategy is to **make the audit trail the visual
identity**. The interface shouldn't just be clean; it should look like a receipt.

Three consequences:

1. **Every screen is an instrument, not a pitch.** Lead numbers are tabular,
   sourced, and click-through to the log that produced them.
2. **Colour states the truth, never the mood.** Green means verified/earning,
   amber means pending/throttled/in-review, red means rejected/frozen — the same
   semantic ladder everywhere, from a pixel on the world map to a ledger badge.
3. **One signature motif everywhere: the 5-second bar.** The extension's
   view-progress bar is the product's most honest object — money fills in
   literally as time passes. It reappears as the payout runway on the dashboard,
   as the campaign-delivery meter in the advertiser portal, and as the queue
   progress in the reviewer console.

### The "quiet instrument" exception

`DESIGN-SYSTEM.md` is intentionally anti-flashy, and stays so: white surfaces,
neutral greys, one green accent, no shadows on cards. The pixel world map and
the classifier band bar are permitted as **dark "instrument panels"** — bordered
cards with a `neutral-950` interior, used in at most one module per screen. This
is how a calm interface earns exactly one moment of drama: the dark panel reads
as a live gauge, not decoration. Colour inside the panel uses the same semantic
ramp (neutral → accent → amber), so it is meaning-carrying, not ornamental.

---

## 4. Signature modules (the idea inventory)

These are the components that make the product instantly legible. Each one
doubles as a competitor moat: they can only be built because the data actually
exists and is server-authoritative.

### S1 — The live product demo (landing hero)

A faithful, interactive replica of a ChatGPT-style conversation, right in the
hero. The visitor presses "Send"; fake thinking dots appear; the MeanTime ad
slides in under the prompt; the bottom-edge progress bar fills over ~5 seconds
(time-compressed); the "earned" state shows a micro-amount ticking into a
running balance. Then it resets and invites: "This is the whole product."

- **Why it clicks:** everyone knows the "Thinking…" state; the demo proves the
  entire value proposition in one gesture, with no marketing copy.
- **Built as:** the same widget CSS as `apps/extension/lib/ad-widget.ts`
  (13px type, translucent grey, progress bar), hosted in a demo card; a
  time-compression factor (e.g. 2s real = 5s demo) is labelled honestly.
- **Moat:** no competitor can demo their product in-place, because their ads
  are interstitial noise.

### S2 — The meantime map (pixel world map)

The user's idea, specified: a dark card containing a grid of **square cells with
2px gaps** forming a stylised world map (a coarse ~48×22 lattice, each cell
+borders drawn as SVG rects or DOM divs — no canvas library, no WebGL).

- **Encoding:** cell luminance = verified-view activity in that cell over the
  last 24h. Ramp: `neutral-800` (no data) → `neutral-600` (sparse) →
  `accent` green (active) → `amber-400` (pending-review pressure abnormality, e.g.
  throttled pacing). Gaps keep cells square and the map reads as "pixels of the
  world's meantime, live."
- **Interaction:** hover shows a tooltip (cluster name, unique users, verified
  views, median completion); click filters the surrounding table/campaign form
  to that cluster. On the user dashboard the view is zoomed to the user's own
  cluster with "you are here."
- **Both sides get a reason to look:** the advertiser sees *targetable
  inventory* (with audience estimates per cluster before committing money);
  the user sees the network is real ("views are landing on 3 continents").
- **Landing variant:** a full-bleed dark map strip with one sentence — "The
  meantime network is live" — and the aggregate counters.
- **Privacy guard:** cells are aggregates with a k-anonymity floor; a cell with
  fewer than 5 contributing users renders neutral. Count-precision rounding on
  tooltips. No per-user data is ever queryable through it.
- **Moat:** advertisers signing up see *inventory density before spending* —
  no display network shows live audience coverage at campaign-creation time.

### S3 — "How you'd see it" ad composer (advertiser creative, your idea — specified)

The campaign editor is split: fields on the left, the **actual render target**
on the right. The right half is a pixel-faithful replica of a Chrome tab showing
a dark ChatGPT interface with the MeanTime widget rendered with the *real*
widget CSS (single-line 13px semibold headline ellipsis, 2-line 85%-opacity
body clamp, real "Ad · MeanTime" badge, real CTA width).

- **What it proves:** as the advertiser types, the preview truncates exactly
  where users will see it cut. A character-budget bar under each field turns
  from neutral (fits) to amber (tight) to red (truncated/ellipsized), with the
  count "(58/70)".
- **Controls around the preview:** placement toggle (thinking bubble / above
  composer), light/dark host-page toggle, display-mode toggle
  (`wait_time_only` / `persist_until_5s`) — each change re-renders the preview
  instantly, no request.
- **Moderation pre-cue:** while typing, blocked-term candidates (deterministic
  policy list) underline in red inline *before* submission, labelled "policy
  check will reject this term." This is UX honesty, not enforcement — the
  authoritative check remains server-side and fails closed.
- **Also public:** the composer preview runs on the landing page as a
  "try your own ad line" strip for advertiser acquisition.
- **Moat:** "see exactly what you're buying before you spend" does not exist on
  any self-serve network.

### S4 — The attention grid (advertiser campaign performance)

A GitHub-contribution-style strip per campaign: one row per day of the last
7/28 days, each row subdivided into hour-of-day cells, cell fill = verified
views in that hour (same semantic ramp). It answers "when did my budget
actually spend?" at a glance and exposes silent daily-budget exhaustion
(e.g. "100% of delivery by 14:00") that today is invisible in the totals.

- Pair with a **pacing meter**: the campaign's remaining daily budget as the
  same 5-second progress bar, restated daily.
- Click a cell → the hourly aggregate tooltip (views, completion %, spend).
  Aggregates only; k-anonymity floors apply.

### S5 — Earnings as time (user dashboard hero)

The dashboard's lead stat is not dollars — it is **converted time:**
"You've turned **3h 41m** of dead waiting time into $4.21."

- Secondary "one number header" row: Available · Pending · Lifetime ·
  views-kept-today. All tabular.
- Below it, the **payout runway** renders as the identical widget progress bar
  from the extension — same radius, same fill — bridging "the thing in my
  browser" and "the website that pays me." Same component, same semantics.
- **Moat:** no other network can put *hours of reclaimed attention* as its
  headline metric, because none pays per verified second.

### S6 — The receipt ledger (transparency log)

The existing transparency log, upgraded into a receipt:

- Day-grouped rows; each impression row expands in place to show the earning
  math literally: `5,214 ms active × 55% of $0.0200 bid = $0.0057`, plus the
  decline reason in the exact API vocabulary (`below_threshold`,
  `no_trusted_input`, `lease_already_consumed`) — plain-language beside it.
- Unverified/rejected rows stay visible. Nothing is hidden; the most trust-
  building screen in the app is the one that shows zero earnings honestly.
- Optional **"while you were away"** digest card at the top of the dashboard:
  yesterday's verified count, earned amount, and kept rate — computed purely
  from the user's own impressions.

### S7 — The bid–delivery feedback loop (advertiser economics)

Next to the bid input, a live estimator panel: as bid-per-second and duration
change, an estimate updates ("At $0.012/s for 5s: ≈ 1,400 verified views/wk in
your selected clusters; top-decile at this rank"). Clearly labelled an
estimate, refreshed on toggle of geo/platform, and recomputed from real
aggregate data — never fabricated. When inventory data is absent it shows the
empty state "Not enough network data yet — estimates arrive after a few days
of telemetry" which is itself an honesty feature.

### S8 — The decision console (admin/reviewer)

The reviewer queue becomes a **one-decision-at-a-time** card stack:

- The ad/task under review rendered in the S3 pixel preview (exact DOM), so
  reviewers judge the artefact users will see, not a form field.
- The Laya verdict as a **band bar**: a 0–100 gauge with tick-marks at 40
  (auto-reject floor) and 85 (auto-approve threshold), the needle at the score,
  and the risk decomposition as three small labelled chips (fraud /
  deceptive / low-quality probabilities).
- Deterministic policy hits **underlined in red inside the copy**.
- Context line for reputation ("new advertiser, 1 prior rejection") and the
  non-English advisory note when `routing.model ≠ english`.
- Keyboard-first: `J`/`K` = approve/reject with note, `↑/↓` = next/prev,
  `U` = undo last decision in this session (persistent decisions stay audited —
  the undo only re-queues on-screen; it never rewrites history, which must
  remain append-only in `fraud_logs`).
- Queue stats header: depth, median decision time — as a 5-second bar.

### S9 — Cross-cutting rules that make it feel like one product

- **One number header per role:** user = available balance (with runway);
  advertiser = verified views this week (with pacing); admin = queue depth.
- **Same status ladder everywhere:** pending (neutral) / verified-green /
  review-amber / rejected-red, using the existing `Badge` tones.
- **Micro-motion, honest only:** count-up on balance deltas, map-cell
  transitions, bar fills — all under 300ms, all disabled under
  `prefers-reduced-motion`, none load-bearing for comprehension.
- **Empty states say the true next step** ("Install the extension and send a
  prompt" / "No views yet — campaigns start serving within minutes of
  approval"), never illustrations or zero-mockups.

---

## 5. Screen-by-screen visual direction

### 5.1 Landing

```
[header: brand · quiet nav · "Get started" (primary)]
[hero: headline ≤ 2 lines + S1 live demo card side by side]
[S2 map strip, dark, one sentence + 3 aggregate counters]
["Try your own ad" — S3 public composer preview strip]
[3-step how-it-works: send prompt → 5s ad → 55% to you]
[advertiser band: S3 asset + "verified attention" bullets + Advertiser sign-in]
[footer: privacy · terms · how money is split (plain numbers)]
```

Restrained: no gradients, no stock illustration; the demo card and the map are
the drama, everything else is `DESIGN-SYSTEM.md` neutral.

### 5.2 User dashboard

- One-number header (S5) + payout runway bar.
- "While you were away" card (collapsible, only after a verified day).
- Receipt ledger (S6) as the main table; expandable rows.
- Sidebar/secondary: tasks summary, referral card, settings (max ad duration,
  display mode, placement mirror the popup 1:1).

### 5.3 Payouts

- Large balance rendered with the runway bar; method + destination form
  unchanged from today's structure, but every gated state ($5 threshold, trust
  audit bands) shows *which rule* is gating, not just that it is gated.
- Trust result displayed as three horizontal mini-bars (account age, PoHI
  ratio, network diversity) instead of a single opaque number, plus the band
  verdict.

### 5.4 Referrals & tasks

- Referral: link card with copy, stats as four `Stat` tiles; the vesting rule
  shown as a literal equation ("$1.00 of their verified views → your $0.50").
- Tasks: submission form with the same file-styled input; history table with
  status badges; every `needs_review` row explains the Laya reasoning in one
  line.

### 5.5 Advertiser portal

- List view: campaign cards (not a bare table) each carrying a mini attention
  grid (S4), pacing meter, status badge, and spend/budget bar.
- Create/edit view: the split-screen S3 composer + bid–delivery loop (S7),
  then the same moderation feedback panel that exists today
  (auto-approved / sent to review / auto-rejected with score and reasons).
- Analytics view: attention grid + per-geo table + hover/CTR/completion stats,
  with the map (S2) as the cluster selector.

### 5.6 Admin console

- Decision console (S8) as the primary surface.
- Behind tabs: payout audit queue (same card pattern; trust mini-bars),
  task queue (preview + verdict bar), campaign analytics overview.

---

## 6. Technical constraints the designs must respect

- **Stack:** TanStack Start + React 19 + Tailwind 3, per `ARCHITECTURE.md` §3.
  No new runtime dependencies for the map/composer/grids — a map is ≤ ~1,100
  nodes as SVG rects and must render in <100ms; no canvas/WebGL/chart library
  without a written size/bundle justification.
- **Tokens:** continue from `apps/web/tailwind.config.js` (accent `#0f7a4d`,
  accent-soft) + Tailwind neutral scale. New dark-panel token permitted:
  `panel: neutral-950`, used only inside instrument modules.
- **Type & money:** `tabular-nums` everywhere numeric; `formatMs`/micro-dollar
  formatting via `apps/web/src/lib/format.ts`; never invent a second formatter.
- **Routes:** file-based under `src/routes`; `routeTree.gen.ts` is generated —
  never hand-edit. New primitives go in `src/lib/ui.tsx` / `src/lib/instruments.tsx`.
- **API realness:** every module binds to real endpoints. Where an endpoint
  doesn't exist yet (see §7) the module renders honest empty/zero states —
  never seeded fake data in production paths.
- **Accessibility:** keyboard-reachable everything; `aria-live` for async
  results; status never colour-only (text + dot); focus rings per design
  system; the map is operable via a visible cluster `<select>` sibling for
  keyboard users (cells are supplementary).
- **Invariants preserved:** no prompt text anywhere; no raw IPs; aggregates
  respect k-anonymity (≥5 users per cell, rounded counts); moderation stays
  server-authoritative and fails closed (inline pre-cues are advisory);
  ledger numbers only come from ledger sums.

---

## 7. New API surface this design implies (build-or-empty-state)

| Endpoint (proposed) | Purpose | If not built |
|---|---|---|
| `GET /me/digest` | "While you were away" yesterday aggregates. | Card hidden until it exists. |
| `GET /coverage` (public, aggregated) | Landing map: unique users + verified views per cluster/cell, 24h. k-anonymity floor. | Map renders neutral cells + copy. |
| `GET /advertiser/coverage` | Advertiser-scoped map with audience estimates per cluster. | Show clusters list as chips + empty map. |
| `GET /advertiser/estimate` | Bid/duration/geo → estimated weekly verified views (aggregate model or coarse table). | Estimator shows the "not enough data yet" empty state. |
| Hourly aggregates for S4 | Campaign analytics by hour (may require an index addition). | Grid shows daily-only rows. |

All aggregate endpoints must round counts and suppress cells under 5 users,
per §6 privacy guard.

---

## 8. THE AGENT PROMPT

Copy everything inside the fence below and hand it to the agent verbatim.

````markdown
You are implementing the MeanTime UI/UX vision described in DESIGN-VISION.md,
working in the MeanTime monorepo (pnpm + Turborepo; apps/web is your workspace).

## Read first, in order
1. AGENTS.md — especially §3 invariants, §4 conventions, §5 do-not-touch.
2. DESIGN-SYSTEM.md — the authoritative token/type/spacing/motion rules.
3. DESIGN-VISION.md — your full spec; §4 modules and §5 screens are your scope.
4. PRD.md §7.3 (web requirements) and ARCHITECTURE.md §6.4 (web file map).
5. TASKS.md (current web gaps) and the files you will change:
   apps/web/src/routes/*, apps/web/src/lib/ui.tsx, apps/web/src/lib/shell.tsx,
   apps/web/src/lib/format.ts, apps/web/src/index.css,
   apps/web/tailwind.config.js, apps/extension/lib/ad-widget.ts (CSS reference
   only — do not modify the extension).

## Goal
Make every surface self-explaining in under five seconds: a user must see
what they earn and why; an advertiser must see what they get and when; a
reviewer must judge the artefact users will actually see. Implement the
signature modules with real data where endpoints exist, and honest empty
states where they do not.

## Scope, in implementation order
P0 (must land, verified):
1. S3 "How you'd see it" composer preview inside the advertiser campaign
   editor (routes/advertiser.tsx): split-screen, pixel-faithful extension
   widget replica using the REAL widget CSS from ad-widget.ts (13px single-line
   ellipsis headline, 2-line clamp body, "Ad · MeanTime" badge, progress bar,
   CTA). Live truncation, character-budget bars per field (neutral/amber/red),
   placement + light/dark host toggle + display-mode toggle. No network calls
   on keystrokes.
2. S5/S6 user dashboard: "earnings as time" hero stat (convert lifetime earned
   micro-dollars into seconds-of-attention-sold at 5s/verification, labelled
   with its formula), payout runway using the same bar component as the
   extension (motion + tokens only), expandable receipt rows (earning math +
   API-vocabulary status with plain-language beside it), "while you were away"
   card rendered only when /me/digest returns data.
3. S8 admin decision console: one-card-at-a-time review with the widget
   preview, 0–100 band bar with 40/85 tick-marks and needle, risk chips,
   policy-term underlines in copied text, keyboard J/K approve/reject with
   note, arrows to navigate, undo limited to re-queuing on screen (never
   rewriting audited history). Preserve every existing /admin route and the
   x-admin-key auth — you are re-skinning and restructuring the viewer, not
   inventing auth.
4. S9 cross-cutting: one-number headers per role, shared status ladder, and
   the dark "instrument panel" treatment (bg neutral-950 inside a bordered
   card) codified as reusable primitives in src/lib/instruments.tsx.

P1 (next pass, stub-allowed with empty states):
5. S2 meantime map (SVG-rect lattice ≤ ~1,100 cells, 2px gaps, semantic ramp
   neutral-800 → neutral-600 → accent → amber-400, hover tooltip with rounded
   counts, click-to-filter neighboring table, neutral cells under a 5-user
   k-anonymity floor, keyboard sibling <select> of clusters). Landing strip
   variant + advertiser analytics variant + user "you are here" variant.
6. S4 attention grid per campaign (day × hour heat rows; daily-only fallback
   when hourly data is unavailable).
7. S7 bid–delivery estimator panel bound to /advertiser/estimate when present;
   otherwise the labelled "not enough network data yet" empty state. Clearly
   an estimate. Never fabricate numbers.
8. S1 landing live demo (time-compressed replay of send → thinking → ad →
   5s bar → earned; replays; honest compression label) and the public
   "try your own ad line" strip using the S3 preview component.

## Hard rules
- Do not weaken, bypass, or re-skin away any server-side behavior. The
  composer's inline blocked-term underline is advisory only; submission and
  moderation stay exactly as they are. Moderation failing closed is an
  invariant, not a styling concern.
- No prompt text, no raw IPs, no third-party analytics/pixels/SDKs. Aggregates
  obey round-and-suppress (cells < 5 users render neutral; tooltip counts
  rounded).
- Respect AGENTS.md §4: TypeScript strict with noUncheckedIndexedAccess; no
  `any` or `@ts-ignore`; zod at any new HTTP boundary; ESM imports with .js
  extensions if shared/api code changes (prefer not to); no runtime deps added
  to web without stating why and checking the SSR bundle.
- Respect DESIGN-SYSTEM.md: sentence case, tabular numerals, no drop shadows
  on cards, one accent used as meaning, loading placeholders are "—", errors
  are inline text, empty states follow §6.7 with true next actions.
- Do not hand-edit apps/web/src/routeTree.gen.ts, apps/extension/.wxt/**,
  apps/api/drizzle/** (if a schema change is genuinely needed for hourly
  aggregates: pnpm db:generate, inspect SQL, report — do not migrate silently).
- Money/formatting only via src/lib/format.ts; micro-dollar math in integers.
- Accessibility per §8 of DESIGN-SYSTEM.md and §6 of DESIGN-VISION.md,
  including prefers-reduced-motion defenses for count-up/bar/map transitions.

## Data reality check (before building each module)
Inspect src/lib/api.ts and the API surface (ARCHITECTURE.md §7). If a needed
endpoint does not exist (/me/digest, /coverage, /advertiser/coverage,
/advertiser/estimate, hourly aggregates):
- Build the UI component fully, bind it to typed results the API would emit,
  gate rendering on a feature flag or data-presence check, and render the
  honest empty state.
- List the missing endpoints precisely (path, method, auth, shape, privacy
  guards) in your final report so the API side can add them next — do not
  invent fake data in code paths that run in production.

## Verification (definition of done)
1. pnpm install (root postinstall runs wxt prepare).
2. pnpm typecheck — must pass.
3. pnpm build — must pass; report the web bundle size delta vs. before.
4. Run the web dev server (pnpm --filter @meantime/web dev) and manually check
   at 1440px and 360px widths: landing (with demo + map strip or their empty
   states), /dashboard, /payouts, /referrals, /tasks, /advertiser (list, edit
   with live preview, analytics), /admin (with a real or test key).
5. Confirm no existing behavior broke: sign-up/sign-in, campaign create +
   moderation feedback panel, transparency log loads, payout threshold
   gating, admin queue decisions still POST to the real endpoints.
6. Final report: what was implemented, which signature modules are real vs
   empty-state-gated, endpoints you need added next, anything you could not
   verify and why.

Commit in focused increments: (a) instruments primitives + one-number headers,
(b) composer preview, (c) dashboard hero + receipts, (d) admin console,
(e) map, (f) grids/estimator, (g) landing demo. Never mix refactors with
behavior changes in one commit.
````

---

## 9. Why this is a competitive advantage

Every network shows a dashboard. Only MeanTime can ship these there components,
because they require data no competitor honestly has:

| Module | Requires | Why competitors can't copy |
|---|---|---|
| S3 exact-truncation composer | one ad format, one CSS, server-authoritative creative | display networks have thousands of formats/sizes |
| S5 earnings-as-time | paying users for *verified seconds* | impression- or click-based networks can't convert attention to time honestly |
| S6 receipt ledger | a server-authoritative per-impression ledger | attribution is inferred ad tech, not settled money |
| S7/S2 live inventory truth | telemetry-rich first-party data with privacy guards | third-party pixels are their measurement layer |
| S8 judge-the-artefact console | the exact widget DOM is the creative unit | their creatives are media blobs, not deterministic DOM |

The design language itself — "quiet instrument, honest receipt" — is also the
brand. In a market where every surface yells, calm precision is what
"craving" looks like for an audience that hates ads: they open the dashboard
because it tells them the truth about their time, and advertisers open theirs
because it tells them the truth about their spend.
