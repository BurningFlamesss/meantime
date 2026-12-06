# AGENTS.md — Instructions for AI Coding Agents

This file is the operating manual for any AI agent working in this repository.
Read it before editing code. When in doubt, preserve the product invariants in
§3 over local convenience.

**Read order:** `AGENTS.md` → `PRD.md` → `ARCHITECTURE.md` → `DESIGN-SYSTEM.md` →
`TASKS.md` → the files you intend to change.

---

## 1. Repository at a glance

```
meantime/
├── apps/
│   ├── api/          Fastify 5 API (auth, ads, telemetry, ledger, payouts)
│   ├── web/          TanStack Start + React 19 + Tailwind web app
│   ├── docs/         Astro Starlight docs site (docs.meantime.tech)
│   └── extension/    WXT Manifest V3 extension (background + content + popup)
├── packages/
│   └── shared/       Types, zod validators, WebCrypto, Drizzle schema, configs
├── infra/
│   ├── laya-stub/    Offline test double for Laya's /v1/systemone protocol
│   ├── laya-host.sh  Run the real Laya server without Docker
│   └── Caddyfile     Production proxy: meantime.tech, api., docs., admin. subdomains
├── docker-compose.yml
├── drizzle.config.ts
├── turbo.json
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

- Package manager: **pnpm 9** (`packageManager` is pinned).
- Node: **>=20** (CI/authoring used Node 26).
- Monorepo runner: **Turborepo**.
- Language: **TypeScript strict** with `noUncheckedIndexedAccess`.
- Module system: ESM (`"type": "module"` in every workspace).

---

## 2. Commands

Run from the repository root unless noted.

```bash
# Install (required after changing package.json)
pnpm install

# Type generation for WXT (required once per clone / after wxt config changes)
pnpm --filter @meantime/extension exec wxt prepare

# Typecheck all workspaces
pnpm typecheck

# Build all workspaces
pnpm build

# Development
pnpm dev                                  # turbo: all workspaces; docs on :3000/docs
pnpm --filter @meantime/api dev           # tsx watch, port 3001
pnpm --filter @meantime/web dev           # vite dev, port 3000
pnpm --filter @meantime/extension dev     # WXT dev
pnpm --filter @meantime/extension build:dev  # unpacked build that talks to localhost:3001
pnpm --filter @meantime/docs dev          # Starlight docs alone, port 3002
pnpm --filter @meantime/docs build        # static site in apps/docs/dist

# Database
pnpm db:generate                          # drizzle-kit generate
pnpm db:migrate                           # apply migrations
pnpm db:seed                              # demo advertiser + campaigns
pnpm db:check                             # assert the double-entry ledger is zero-sum

# Production-shaped local run
pnpm --filter @meantime/api start
pnpm --filter @meantime/web start
```

### Command gotchas

- `wxt prepare` creates `apps/extension/.wxt/tsconfig.json`; without it the
  extension typecheck fails with `TS5083`.
- `pnpm build` builds `@meantime/shared` first. The shared package's `exports`
  point at `dist/`; production `node` cannot execute the raw TypeScript source.
- `pnpm dev` uses Turbo `dependsOn: ["^build"]`, so shared is built before dev
  servers start. A standalone `tsx` invocation that ignores package exports may
  still work, but do not rely on it.
- The web `start` script uses `srvx`:
  `srvx serve --prod --entry dist/server/server.js --static ../client`.
  The static path is resolved relative to the server entry directory. Do not
  change it back to `.output/server/index.mjs`; that path is not produced.
- `drizzle-kit` runs with its own bundled drizzle-orm. Use `import { sql } from
  "drizzle-orm"` (not from `drizzle-orm/pg-core`) for SQL defaults.
- Each app has a dev/prod switch: `VITE_APP_MODE` (web), `WXT_APP_MODE`
  (extension), `APP_MODE` (API). Unset, web and extension follow dev server vs
  build; the API defaults to development. Gate test aids (sample data, dev
  badges, admin shortcuts, console diagnostics) on `IS_DEV_MODE` from
  `lib/mode.ts`; production must never show sample figures or placeholder
  earnings. The full list lives in `apps/docs/src/content/docs/platform/modes.md`.
- With `APP_MODE=production`, `loadEnv` refuses a development-shaped env
  (`productionIssues` in `apps/api/src/env.ts`), for the API and the `db:*`
  scripts alike. Do not loosen a refusal into a warning to get a deploy
  started. A production extension build grants only its built-in API
  origin; use `WXT_API_BASE` at build time, not a popup setting.
- The web dev server hosts the docs at `/docs` (`apps/web/docs-dev.ts`): it
  runs `astro build` with `DOCS_BASE=/docs` and rebuilds on save, so `pnpm dev`
  leaves the standalone docs server out. Links between docs pages must be
  relative (`../rewards/`): Astro does not add the base to Markdown links.
- The dev server serves the admin console at the root of
  `admin.localhost:3000` (`apps/web/admin-host-dev.ts`), as Caddy does on
  `admin.meantime.tech`. The route file is still `routes/admin.tsx`; the
  router's `rewrite` in `src/router.tsx` maps the admin host's `/` to it.
  `localhost:3000/admin` redirects there on a full page load, so link to it
  with `<a href={adminUrl()}>`, not a router `<Link>`.
- Vite reads `postcss.config.js` once at startup. After changing it or
  `apps/web/light-theme.js`, restart the web dev server; HMR will not
  regenerate the light palette.
- Docker is not guaranteed to be installed in the agent environment. If it is
  missing, report it clearly instead of pretending compose ran.

---

## 3. Non-negotiable product invariants

Do not change these without an explicit product decision and corresponding doc
updates.

1. **Revenue split is 55% user / 45% platform** (`REVENUE_SHARE`).
2. **A verified view is the campaign's required view time of cumulative
   active viewport time:** 2–15 s per campaign, 5 s (`MIN_VIEWABLE_MS`) when
   unset (`CAMPAIGN_DURATION`, `requiredViewSec`). The lease carries the
   duration, so the server never takes it from the client.
3. **An ad must be ≥75% visible, the page visible, and the window focused** to
   accrue time (`VIEWABILITY_THRESHOLD`).
4. **Prompt text is never read, stored, or transmitted.** PoHI may count trusted
   keystrokes/pastes but must not inspect values.
5. **Raw IPs are never stored or returned.** Resolve to a coarse geo cluster in
   memory; hash for equality checks only.
6. **Every paid impression needs a valid, single-use HMAC lease.** Never trust a
   client-reported `earned` flag.
7. **Money is integer micro-dollars** (`$1 = 1_000_000`). Never use floats for
   ledger amounts.
8. **The ledger is double-entry.** Every credit has a matching debit; balances
   are sums, not mutable columns.
9. **Moderation fails closed.** Classifier unavailable ⇒ `needs_review`, never
   `auto_approved`.
10. **Policy checks run before the classifier** and can flag clear abuse. Laya
    also only recommends. An admin records every final moderation decision
    (`auto_approved` / `auto_rejected`); never auto-reject content.
11. **A/B variants share the campaign budget and bid.** Maximum 3 creatives
    total (base A + B + C).
12. **One ad at a time per tab.** No stacking.
13. **Ads are text ads and always labelled.** The only image is an optional
    static brand logo: a PNG, JPEG or WebP data URL of at most 24 KB, 128px
    square, never SVG (`AD_LOGO`, `sniffLogoDataUrl`). No other images, no
    video, audio, or disguised native placement. Laya cannot see the logo, so
    an admin checks it by eye.
14. **The extension must fail silent** when it cannot mount an ad or reach the
    API. Never show a broken container.
15. **Starter bonuses vest only after $5.00 of verified earnings** by the new
    user: the $0.50 welcome bonus, the referred user's $0.50 and the
    referrer's tiered bonus ($0.50 / $0.40 / $0.30, then $0.20). The model
    and the $0.50 minimum margin live in `packages/shared/src/economics.ts`.

---

## 4. Coding conventions

### TypeScript

- Strict mode is on. Do not add `any`, `@ts-ignore`, or non-null assertions to
  silence real errors. Prefer narrowing, zod parsing, or explicit guards.
- Respect `noUncheckedIndexedAccess`: array/record access returns `T | undefined`.
- Keep ESM imports explicit. In `apps/api` and `packages/shared`, relative
  imports use the `.js` extension (NodeNext build). In web/extension, follow the
  local style (extension also uses `.js`-less relative imports because WXT
  bundles them).
- Export types from `packages/shared` rather than duplicating contracts.
- Validate untrusted input with zod at HTTP boundaries (`*.parse(req.body)`).

### Package boundaries

- `packages/shared` must not import from `apps/*`.
- `apps/web` and `apps/api` must not import each other.
- The extension may import `@meantime/shared`; keep the content-script bundle
  free of Node-only dependencies.
- Do not add a runtime dependency to the extension content script unless the
  bundle-size and MV3 constraints are explicitly considered.

### Database

- The schema source of truth is `packages/shared/src/db/schema.ts`.
- After schema changes: `pnpm db:generate`, inspect the generated SQL in
  `apps/api/drizzle/`, then `pnpm db:migrate`.
- Never hand-edit generated migration snapshots.
- Use `bigint(..., { mode: "bigint" })` for money and SQL defaults
  (`.default(sql\`0\`)`) rather than BigInt literals (`0n`), which break
  drizzle-kit serialization.
- Add indexes for new query paths; follow existing naming
  (`<table>_<purpose>_idx` / `_uidx`).
- Transactions for any multi-row financial or state change.

### API

- Register routes in `src/index.ts`; keep route modules focused.
- Use `requireUser` / `requireAdvertiser` for auth; never read a user id from
  the request body.
- Return typed shapes from `@meantime/shared` where they exist.
- Use `ctx.db.transaction` for ledger + state updates together.
- Log fraud signals through `logFraud` with a stable `rule` name.
- Never log secrets, raw IPs, prompt text, or bearer tokens.
- Error handler: zod errors → 400 `validation_failed`; everything else → 500
  `internal_error`. Do not leak stack traces to clients.

### Web

- Routes are file-based in `src/routes`; `routeTree.gen.ts` is generated by
  TanStack Router — **do not hand-edit it**.
- Reuse the ported reference styles first: classes in `src/styles/*.css`
  (`.button`, `.panel`, `.kpi-card`, `.eyebrow`, `.mono`) and the utility-page
  classes in `src/index.css` (`.auth-*`, `.doc-*`, `.task-*`, `.verify-*`).
  New page components follow `src/experience/pages/*` as the pattern.
- Follow `DESIGN-SYSTEM.md`: dark surfaces, hairline `var(--line)` borders,
  one emerald accent, mono micro-labels, tabular money, sentence case.
- API calls go through `src/lib/api.ts`; do not scatter raw `fetch` calls.
- Route files import page components directly (`component: DashboardPage`).
  TanStack Start already splits each route into its own chunk; wrapping pages
  in `lazyRouteComponent` makes React 19 log a `use()` error on hydration.
- The navbar has two variants in `Layout.tsx`: `PUBLIC` (Insights, Reward
  path, Extension, Simulator, plus sign-in / sign-up / "For brands" CTAs) and
  `PERSONAL` / `ADVERTISER` for signed-in members. A page in `PUBLIC` must
  render usefully signed out (guest note, no saving, no earning).
- Link to the docs site through `docsUrl()` in `src/lib/mode.ts`, never a
  hard-coded host.
- Add a loading placeholder (`—`) and an inline error; do not add a toast system
  for v0.1.
- Client-only state is fine; the app is SSR-rendered but data loads in
  `useEffect`.

### Extension

- Content-script code runs in an isolated world; use `textContent`, never
  `innerHTML`, for ad copy.
- Keep the widget in a **closed** Shadow DOM.
- Trigger listeners must be passive and capture-only; do not prevent default.
- Do not add a document-wide `MutationObserver`. The generation observer is
  scoped to the response region and must always be torn down (3-minute hard
  cap).
- The widget timer must survive tab switches by pausing, not resetting.
- All persistent state goes through `lib/storage.ts`; keys are centralized in
  `STORAGE_KEYS`.
- Bound every cache/queue. The ad cache max is 25; the telemetry queue restore
  cap is 200.
- The service worker may be suspended at any time; do not keep critical state
  only in memory.
- Never add permissions beyond `storage`, `alarms`, `idle` without a product
  decision and doc update.

### Moderation

- Policy checks are deterministic and must run before any network call.
- Keep the 4s classifier timeout.
- A non-OK response, malformed body, timeout, or exception must return `null`
  and route to `needs_review`.
- Reputation adjustments are capped and must not turn flagged content into an
  approval. The admin sees the recommendation and decides.
- The real classifier is open-source Laya (`laya-serve`, TypeSafe Jev
  `/v1/systemone`), not a chat model. Keep the request/response mapping in
  `apps/api/src/moderation/laya.ts` aligned with upstream.
- Ask one neutral `choice` question: ads over `legitimate_ad` / `low_quality` /
  `deceptive` / `fraud`, tasks over `normal` / `promo` / `phishing` / `fraud`.
  Do not reintroduce per-offence `noul` questions; the real checkpoint scores
  essentially every ad as spam.
- Laya is text-only. It can judge ad copy and links, not advertiser logos or
  task screenshots. A new or replaced logo sends the campaign back to review,
  and the live queue previews it in the real pill. Do
  not auto-approve or auto-reject a screenshot-bearing task on a text-only
  verdict. Every submission waits for an admin.
- Payout trust scores are advisory risk signals. Every non-frozen payout waits
  for an admin; frozen requests are debited only on approval.
- The local `infra/laya-stub` is an offline test double, not a production
  classifier. Do not describe it as a real ML model.

### Style

- Prettier is available; match surrounding formatting (2-space indent, double
  quotes, semicolons, trailing commas).
- Prefer small, pure functions for fraud/cadence logic.
- Name booleans positively (`eligible`, `verified`), and use domain terms from
  the shared types.
- Keep comments for *why*, not *what*. Existing comments explain invariants and
  trade-offs; preserve that style.

---

## 5. What not to touch

| Path | Reason |
|---|---|
| `apps/web/src/routeTree.gen.ts` | Generated by TanStack Router. |
| `apps/extension/.wxt/**` | Generated by WXT. |
| `apps/api/drizzle/**` | Generated by drizzle-kit (safe to regenerate, not to hand-edit). |
| `dist/**`, `.output/**`, `.turbo/**` | Build artifacts. |
| `pnpm-lock.yaml` | Only change via pnpm; never hand-edit. |
| `package-lock.json` | Not the project lockfile; do not add it to the workflow. |
| `.env` / `.env.*` | Never commit secrets. Update `.env.example` instead. |

---

## 6. Workflow for a change

1. **Understand the surface.** Read the relevant route/module and the shared
   contract it uses. Check `TASKS.md` for known gaps.
2. **Decide whether shared types change.** If yes, update
   `packages/shared/src` first and rebuild.
3. **Implement in the owning workspace.** Keep cross-workspace edits minimal.
4. **Update docs** when behaviour, scope, API shape, or design tokens change:
   `PRD.md` (requirements), `ARCHITECTURE.md` (system/data flow),
   `DESIGN-SYSTEM.md` (visual rules), `TASKS.md` (status).
5. **Run the checks:**
   ```bash
   pnpm --filter @meantime/extension exec wxt prepare   # first time only
   pnpm typecheck
   pnpm build
   ```
6. **If the DB changed:** `pnpm db:generate`, inspect SQL, then migrate against
   a disposable database.
7. **If UI changed:** run the web dev server and check desktop + narrow widths.
   If the extension changed: rebuild and load
   `apps/extension/.output/chrome-mv3` unpacked.
8. **Report what you verified** and what you could not (e.g. no Docker).
9. **Commit** with a focused message. Do not mix refactors with behaviour
   changes.

---

## 7. Testing expectations

`pnpm test` runs the unit suite (`scripts/test-unit.mjs`, pure helpers) and the
extension suite (`scripts/test-extension.mjs`, fake DOM). `pnpm test:browser`
(`scripts/test-widget-browser.mjs`) runs the real ad widget in headless
Chromium; it needs `pnpm build` and a Playwright Chromium. Nothing covers the
web UI automatically. Do not claim tests pass unless you ran them.

When adding tests, prefer:

- **Unit:** pure fraud/cadence math, lease crypto, validators, formatting.
- **Integration:** API routes against a disposable Postgres, with Redis optional
  (the code has a DB fallback).
- **E2E:** web routes with Playwright; extension with Chrome loaded unpacked
  (harder — start with unit tests for cache/dedup/timer logic).

Minimum manual smoke test for API changes:

```bash
curl -s http://localhost:3001/health
# register
curl -s -X POST http://localhost:3001/auth/register \
  -H 'content-type: application/json' \
  -d '{"email":"test@example.com","password":"correct-horse-battery"}'
# use the returned accessToken as Authorization: Bearer <token>
curl -s http://localhost:3001/me/balance -H "Authorization: Bearer $TOKEN"
curl -s -X POST http://localhost:3001/ads/prefetch \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"deviceId":"device-12345678","count":5,"platforms":["openai"]}'
```

---

## 8. Security and privacy rules for agents

- Never print, commit, or transmit real secrets. Use `.env.example` placeholders.
- Do not weaken token verification, lease signing, timing-safe comparison, or
  single-use enforcement.
- Do not add third-party analytics, pixels, or telemetry SDKs.
- Do not add prompt-text capture "for debugging".
- Do not store raw IPs or user agents beyond what the schema already has.
- Do not add a path that auto-approves moderation on network failure.
- Do not bypass the payout threshold, trust score, or address-uniqueness check.
- If a task requires a security trade-off, stop and document it in `TASKS.md`
  and `ARCHITECTURE.md` rather than silently choosing.

---

## 9. Known gaps (do not build on broken assumptions)

These are real gaps in the current repository. Check whether they still apply
before relying on the related flow:

- Operator access is keys plus TOTP, not named accounts: `ADMIN_API_KEY` /
  `REVIEW_API_KEY` hold one key per person with an `admin` or `review` role,
  and the audit log records a key fingerprint. `POST /admin/session` takes
  the key and an authenticator code and returns an 8-hour server-side
  session; guarded routes accept only `x-admin-session`, never the key.
  `guard()` in `routes/admin.ts` defaults to `admin`; pass `"review"` only for
  content moderation, never for money. The console keeps the session token,
  never the key (`apps/web/src/lib/operator-session.ts`). A key's first
  sign-in enrols its authenticator (trust on first use, audited and emailed
  to ops). Do not add a route that accepts the bare key beyond
  `/admin/mfa/status|enroll|confirm` and `/admin/session`. Lost factors are
  reset in the console or with `pnpm --filter @meantime/api mfa:reset`.
- Two-step sign-in for members and advertisers is optional TOTP
  (`apps/api/src/mfa*.ts`). Secrets are sealed with `MFA_ENCRYPTION_KEY`;
  never return, log or store them unsealed after enrolment.
- No payout processor settlement, by decision: launch pays out by hand after
  admin review.
- GeoIP is offline DB-IP Lite (`apps/api/src/geo.ts`, `pnpm geoip:update`).
  Never send an IP to a lookup service; without the files the cluster is
  `XX-UNKNOWN`.
- No web/extension integration suite. `pnpm test` runs
  `scripts/test-unit.mjs` (pure helpers) and `scripts/test-extension.mjs`
  (the real extension ad cache, telemetry queue, `ViewportTimer` and
  `HoverTracker` against a fake `chrome.storage` and DOM);
  `pnpm test:browser` runs the real `AdWidget` in headless Chromium (menu
  keys, callbacks, timer); `scripts/smoke.mjs` (`pnpm smoke`) covers the API
  surface end to end (advertiser sessions, moderation, payment, referral
  vesting). Browser checks of the web app, the popup and the extension
  loaded on real AI sites are still manual.
- Task-proof image contents are not analysed by the text-only Laya model; only
  upload existence/type/size is validated, so approval still needs a human.
- Ledger reconciliation runs in the API every `LEDGER_CHECK_INTERVAL_MINUTES`
  (`src/ledger-check.ts`, shared with `pnpm db:check` and
  `GET /admin/ledger/reconcile`). An imbalance raises a critical
  `ledger_unbalanced` fraud log and emails `OPS_ALERT_EMAIL` when set. Laya
  outages alert the same way (`src/moderation/outage.ts`,
  `src/moderation-alerts.ts`): three failed calls in a row log an error, write
  a warning `moderation_unavailable` fraud log and email `OPS_ALERT_EMAIL`,
  with a daily reminder and a logged recovery. Detection is passive and per
  instance; `/admin/overview` shows it as `moderationService`. There is no
  pager or metrics backend.
- No secret has a previous-key slot; rotation is a cut-over. The runbook is
  "Rotating secrets" in `apps/docs/src/content/docs/platform/deployment.md`.
- Prefetch performs N+1 variant queries.
- `@meantime/shared` must be built before production start.
- Advertiser top-ups have three rails: Stripe Checkout (card), a static Nepal
  QR, and bank transfer. Only two paths may credit `advertiser:{id}`: the
  signature-verified `POST /webhooks/stripe` (card) and
  `POST /admin/funds/:id/review` (QR and bank, against the statement). Both
  go through `approveFundRequest`; never credit from a client redirect or the
  advertiser's "I've paid" claim. Open card checkouts stay out of the admin
  queue so nobody credits an unpaid one by hand.
- Payouts are sent by hand. eSewa / Khalti destinations are keyed by the
  wallet's mobile number (`normalizeNepalWalletId`); the ledger debit stays
  in USD and `NPR_PER_USD` only shows the admin a rupee figure.
- Milestone pricing and status are API-only (`/admin/milestones*`); there is
  no admin UI. Any change must pass `checkLivePlan` in
  `packages/shared/src/economics.ts`.
- Merch shipping addresses are sealed with `SHIPPING_ENCRYPTION_KEY`. Never
  return, log or store them decrypted outside the audited reveal route.

If you fix one of these, update `TASKS.md` and the relevant docs in the same
change.

---

## 10. Definition of done

A change is done when:

- [ ] It preserves every invariant in §3.
- [ ] `pnpm typecheck` passes.
- [ ] `pnpm build` passes.
- [ ] New untrusted input is validated.
- [ ] Financial changes are transactional and balanced.
- [ ] Privacy boundaries are intact.
- [ ] UI follows `DESIGN-SYSTEM.md`.
- [ ] Relevant docs and `TASKS.md` are updated.
- [ ] The final response states exactly what was run, what passed, and what
      could not be verified.
