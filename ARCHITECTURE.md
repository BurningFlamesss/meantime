# MeanTime — Technical Architecture

**Status:** Implemented (v0.1), with documented gaps  
**Last updated:** 2026-11-03  
**Related docs:** [PRD.md](./PRD.md) · [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md) · [AGENTS.md](./AGENTS.md) · [TASKS.md](./TASKS.md)

---

## 1. System overview

MeanTime is a pnpm + Turborepo monorepo with four deployable workspaces and one
shared package.

```mermaid
flowchart LR
  subgraph Browser
    CS["Content script<br/>adapters + trigger"]
    W["Ad widget<br/>(closed Shadow DOM)"]
    BG["Background service worker<br/>prefetch + cache + telemetry queue"]
    POP["Popup<br/>settings + status"]
    CS --> W
    CS <--> BG
    POP <--> BG
  end

  subgraph Edge
    WEB["Web app<br/>TanStack Start + React 19"]
    API["API<br/>Fastify 5"]
  end

  subgraph Data
    PG[("PostgreSQL 16<br/>Drizzle schema")]
    RD[("Redis 7<br/>optional cache")]
    S3[("S3 / MinIO<br/>task proofs")]
    LAYA["Laya classifier<br/>laya-serve · POST /v1/systemone"]
  end

  AI["AI platforms<br/>ChatGPT · Gemini · Claude<br/>DeepSeek · Grok"]

  BG -- "prefetch / telemetry / clicks" --> API
  CS -- "reads DOM (never prompt text)" --> AI
  WEB -- "REST + bearer token" --> API
  API --> PG
  API --> RD
  API --> S3
  API -- "moderation" --> LAYA
  WEB -- "presigned upload" --> S3
```

### Key architectural properties

- **No server-rendered secrets.** The extension holds only a scoped bearer
  token and its own local settings.
- **Server-authoritative money.** The client reports view time; the server
  decides eligibility, revenue share, and ledger postings.
- **Single-use ad leases.** Every ad impression requires an HMAC-signed lease
  that the server consumes exactly once.
- **Privacy boundary at the API edge.** IP → coarse geo cluster in memory; raw
  IP is never persisted or returned.
- **Fail-safe moderation.** Policy checks run first; an unavailable classifier
  routes to human review, never auto-approval.
- **Bounded client storage.** The extension cache and telemetry queue have hard
  caps and survive service-worker suspension.

---

## 2. Monorepo layout

| Path | Package | Responsibility |
|---|---|---|
| `packages/shared` | `@meantime/shared` | TypeScript contracts, zod validators, WebCrypto lease helpers, Drizzle PostgreSQL schema, platform selector configs, constants. |
| `apps/api` | `@meantime/api` | Fastify API, auth, prefetch/lease issuance, telemetry ingestion, ledger, payouts, referrals, moderation, fraud engine, S3 presigning. |
| `apps/web` | `@meantime/web` | TanStack Start/React app: landing, dashboard, tasks, referrals, payouts, advertiser portal. |
| `apps/extension` | `@meantime/extension` | WXT Manifest V3 extension: background worker, content script, popup, adapters, widget, timers, local storage. |
| `apps/docs` | `@meantime/docs` | Astro Starlight documentation site, built to static files and served at `docs.meantime.tech`. Imports nothing from the other workspaces. |
| `infra/Caddyfile` | (deploy) | Caddy 2 reverse proxy: `meantime.tech` → web `:3000`, `api.meantime.tech` → API `:3001`, `docs.meantime.tech` → `apps/docs/dist`, `admin.meantime.tech` → web `:3000` limited to the console at `/`, automatic TLS. |
| `infra/laya-stub` | (dev only) | Dependency-free Node test double that speaks Laya's `/v1/systemone` protocol for offline development. Not a model. |
| root | — | Turbo pipeline, pnpm workspace, Drizzle config, Docker compose, docs. |

### Workspace dependency graph

```
@meantime/web ─┐
@meantime/api ─┼──> @meantime/shared
@meantime/extension ─┘
```

`@meantime/shared` is built to `dist/` and its `exports` map points at the
compiled output. This is required for production Node execution and for
`pnpm start`; the Turbo `build` and `dev` tasks depend on `^build`.

---

## 3. Technology stack

| Layer | Technology | Why |
|---|---|---|
| Language | TypeScript 5.x (strict, `noUncheckedIndexedAccess`) | Shared types across browser and server. |
| Monorepo | pnpm 9 + Turborepo 2 | Fast installs, cached task graph, workspace linking. |
| Extension | WXT 0.19, Manifest V3, `@types/chrome` | Modern MV3 build, HMR, typed `defineBackground`/`defineContentScript`. |
| Extension UI | Vanilla DOM + closed Shadow DOM | Tiny bundle, style isolation from host pages, no framework runtime in content scripts. |
| API | Fastify 5, `@fastify/cors`, `@fastify/compress` | Low overhead, schema-free routes, built-in structured logging. |
| Validation | zod 3 | Runtime validation at HTTP boundaries, shared with types. |
| ORM | Drizzle ORM 0.38 + `node-postgres` | Typed SQL, explicit schema, migration generation. |
| Database | PostgreSQL 16 | Relational integrity, transactions, JSONB, aggregate queries. |
| Cache | Redis 7 (`ioredis`) | Optional cache; lease replay protection is enforced by the database, so a Redis outage cannot admit a replay or reject a valid lease. |
| Object storage | S3-compatible (Adobe `s3mock` locally) | Presigned task-proof uploads. MinIO's community images are no longer published, so compose no longer depends on them. |
| Web | React 19, TanStack Router/Start 1.x, Vite 8, Tailwind 3 | File routes, SSR, small client bundle, utility-first styling. |
| Web production server | `srvx` | Serves the TanStack Start server entry plus static client assets. |
| Docs | Astro 7 + Starlight | Markdown content, built-in search, sidebar and dark theme; static output needs no runtime. |
| Edge proxy | Caddy 2 (`infra/Caddyfile`) | Subdomain routing and automatic TLS for the web app, API and docs. |
| Auth | Custom HMAC-SHA256 bearer tokens | Simple, dependency-free, symmetric; 30-day TTL for users. |
| Ad token | HMAC-SHA256 over canonical JSON (WebCrypto) | Works identically in extension, browser, and Node. |
| Moderation | Local HTTP classifier ("Laya") + deterministic policy | Non-chat structured output; no third-party data egress. |
| Infra | Docker Compose: Postgres, Redis, s3mock, Laya `laya-serve` | Reproducible local stack. |

---

## 4. Runtime topology

### 4.1 Local development

```mermaid
flowchart TB
  subgraph Host
    WEBDEV["web :3000<br/>vite dev"]
    APIDEV["api :3001<br/>tsx watch"]
    EXT["extension<br/>wxt build → .output/chrome-mv3"]
  end
  subgraph Compose
    PG[("postgres :5432")]
    RD[("redis :6379")]
    S3[("s3mock :9000")]
    LAYA["laya-serve :8000<br/>(laya-stub :8080 optional)"]
  end
  WEBDEV --> APIDEV
  APIDEV --> PG
  APIDEV --> RD
  APIDEV --> S3
  APIDEV --> LAYA
```

- Web dev server: `http://localhost:3000`
- API: `http://localhost:3001`
- Object storage (s3mock): `http://localhost:9000`, bucket `meantime`, any
  credentials
- Laya (`laya-serve`): `http://localhost:8000`
- Offline moderation test double: `http://localhost:8080` (`--profile stub`)
- Extension output: `apps/extension/.output/chrome-mv3`

### 4.2 Production-shaped local run

After `pnpm build`:

```bash
# API (needs env + reachable Postgres/Redis/S3)
pnpm --filter @meantime/api start

# Web (serves SSR + static assets)
pnpm --filter @meantime/web start
```

- API entry: `apps/api/dist/index.js`
- Web entry: `apps/web/dist/server/server.js` with static files in
  `apps/web/dist/client`
- Extension: load `apps/extension/.output/chrome-mv3` unpacked in Chrome.

### 4.3 Environment variables

API (`apps/api/.env`, loaded automatically by `loadEnv()` when present — parsed per
key, so one malformed line never silently drops the rest of the file; shell
environment values always win over the file):

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DATABASE_URL` | yes | — | PostgreSQL connection string. |
| `REDIS_URL` | no | `redis://localhost:6379` | Redis connection string. |
| `LEASE_HMAC_SECRET` | yes, ≥16 chars | — | Signs ad leases. |
| `JWT_SECRET` | yes, ≥16 chars | — | Signs bearer tokens (despite the name, not a JWT). |
| `S3_BUCKET` | yes | — | Task-proof bucket. |
| `S3_ENDPOINT` | yes | — | S3-compatible endpoint (`http://localhost:9000` for s3mock). |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | yes | — | Object storage credentials. |
| `S3_REGION` | no | `us-east-1` | S3 client region. |
| `PORT` | no | `3001` | API port. |
| `WEB_ORIGIN` | no | `http://localhost:3000` | CORS origin and referral link base. |
| `TRUST_PROXY` | no | `0` | Reverse-proxy hops in front of the API (`1` behind `infra/Caddyfile`). With `0` behind a proxy, every request looks like the proxy and rate limits, geo clusters and referral IP checks collapse onto one address. Production refuses `TRUST_PROXY<1`, and never treats `LOCAL_GEO_CLUSTER` as a match-anything cluster (`geo_local_in_production` is logged once if a request resolves to it). |
| `EXTENSION_ORIGINS` | prod | empty | Comma-separated `chrome-extension://<id>` origins CORS accepts in production. Development accepts any extension origin. |
| `IP_HASH_SALT` | yes, ≥16 chars | — | Salt for IP equality hashes, threaded from the validated env into every `resolveGeo`/`clusterForIp` call. A short or missing salt makes stored IP hashes brute-forceable over the IPv4 space. |
| `LAYA_ENDPOINT` | no | `http://localhost:8000` | Moderation classifier base URL. Validated as a URL; served routes build their `LayaConfig` from the validated env (`layaConfigFromEnv`), never from a module-scope read. |
| `LAYA_ENABLED` | no | `true` | Disable to force `needs_review`. |
| `LOG_LEVEL` | no | `info` | Fastify log level (validated against the pino set). |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | no | `smtp.gmail.com` / `465` / `true` | Nodemailer transport for verification and password-reset mail. |
| `SMTP_USER` / `SMTP_PASS` | no | — | SMTP credentials (for Gmail, an App Password). Leave empty in development: the mailer runs in console mode and prints the action link instead of sending; the recipient address is never logged. |
| `SMTP_FROM` | no | `MeanTime <noreply@meantime.tech>` | Sender header. |
| `SHIPPING_ENCRYPTION_KEY` | for shipped rewards | — | 32 bytes, base64 (`openssl rand -base64 32`). Seals merch shipping addresses with AES-256-GCM. Unset: physical claims return 503 rather than store a readable address. Rotating it makes open claims unreadable, so ship or reject them first. |
| `FUNDING_INSTRUCTIONS` | no | — | Bank-transfer details shown beside a top-up reference (≤2000 chars; a literal `\n` becomes a line break). Unset: the panel tells the advertiser to contact the operator. Bank, wire and other are always offered; card and Nepal QR appear only when configured. |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | for card top-ups | — | `sk_`/`rk_` key (Checkout Sessions write) and the endpoint's `whsec_` secret. Both or neither: without them the card rail is hidden. The webhook endpoint is `https://api.<domain>/webhooks/stripe`, subscribed to `checkout.session.completed`, `.async_payment_succeeded`, `.async_payment_failed` and `.expired`. |
| `STRIPE_FEE_BPS` / `STRIPE_FEE_FIXED_CENTS` | no | `0` / `0` | Optional card fee charged as its own checkout line (`290` + `30` = 2.9% + $0.30); never credited. Check local surcharge rules first. |
| `NEPAL_QR_IMAGE_URL` | for the QR rail | — | Static eSewa / Khalti / Fonepay QR: an `https://` URL or a path the web app serves (`/funding/qr.png` from `apps/web/public/funding/`). |
| `NEPAL_QR_INSTRUCTIONS` | no | — | Text under the QR (≤1000 chars, `\n` breaks). |
| `NPR_PER_USD` | for the QR rail and NPR payouts | — | Rupees per dollar (e.g. `136.25`, stored as paisa). Fixes the rupee amount of a QR request when it opens and shows admins the rupee figure for eSewa / Khalti payouts. The QR rail needs both this and the image. |
| `MFA_ENCRYPTION_KEY` | yes in production | derived from `JWT_SECRET` in development | 32 bytes, base64 (`openssl rand -base64 32`). Seals every authenticator (TOTP) secret with AES-256-GCM, bound to its owner. Production refuses to start without it, because the admin console requires 2FA. Rotating it disables every enrolled authenticator (see §10). |
| `GEOIP_DB_PATH` / `GEOIP_ASN_DB_PATH` | no (production warns) | `apps/api/data/geoip/dbip-*-lite.mmdb` when present | Offline DB-IP Lite country and ASN databases (`pnpm geoip:update`, CC BY 4.0). Read in-process; reloaded within 12 h when the file changes. Unset or missing: every public IP is `XX-UNKNOWN`. |

Extension (`apps/extension/.env.example`):

- `WXT_APP_MODE` (`development` | `production`; unset follows `wxt` dev vs
  `wxt build`). Production builds silence the content script's diagnostic
  `console.info` lines (`lib/mode.ts` `debugLog`).
- The API base is stored in `chrome.storage.local` under `api_config`
  (`{ baseUrl }`). It falls back to `WXT_API_BASE`, then to
  `http://localhost:3001` in development or `https://api.meantime.tech` in
  production. `WXT_WEB_BASE` follows the same pattern
  (`http://localhost:3000` / `https://meantime.tech`).
- Host permissions and `connect-src` allow one API origin: `http://localhost:3001`
  in a development build, `https://api.meantime.tech` in production, plus any
  `WXT_API_BASE` origin. A saved URL outside them is ignored.

Web (`apps/web/.env.example`):

- `VITE_APP_MODE` (`development` | `production`; unset follows `vite dev`
  vs `vite build`), read by `src/lib/mode.ts`. Development keeps the testing
  aids (sample labels, the example analytics campaign, the admin sample
  console, the simulator's preview earnings chip); production removes them.
- `VITE_API_BASE` wins; otherwise localhost hosts use `http://localhost:3001`
  and a production host uses its `api.` subdomain (`admin.` and `www.` are
  stripped first, so the console on `admin.meantime.tech` calls
  `api.meantime.tech`).
- `VITE_ADMIN_URL` (`/admin` in development, `https://admin.meantime.tech` in
  production) and `VITE_SITE_URL` (the current origin / `https://meantime.tech`)
  link between the console and the main site. The dev server mirrors the
  split: `apps/web/admin-host-dev.ts` serves the console on
  `admin.localhost:<port>` and redirects page loads of `/admin` there. The
  console is the admin host's root: the router's `rewrite`
  (`src/router.tsx`) reads `/` on an `admin.` host as the `/admin` route and
  writes `/admin` back as `/`, so the address bar shows
  `admin.meantime.tech/?section=…`. On the `/admin` route the `Layout` renders
  a slim shell (brand, "Admin" badge, section links, session countdown,
  **Lock**, a link back to the site, theme toggle) with no member wallet or
  footer. Sections are `?section=` views of the live queue; a review key sees
  only the content sections.
- Operator sign-in (`src/lib/operator-session.ts`, `OperatorSignIn.tsx`): the
  operator enters their key and a 6-digit authenticator code; the first
  sign-in with a key enrols the authenticator instead (QR code, then recovery
  codes). The API answers with a session token, and only that token is kept,
  in the admin origin's localStorage (`mt_operator_session`: token,
  `expiresAt`, role, `keyId`) for the API's `OPERATOR_SESSION_TTL_MS` (8 h),
  shared by every console tab. The key is never stored; a legacy entry that
  held one is deleted on sight. **Lock** calls `POST /admin/session/end`. Any
  `401` from `apiAsAdmin` (expired, revoked, key removed) ends the session; a
  `403 admin_role_required` (a review key on an admin route) does not. While a
  session is open the console sets the expiry-only cookie `mt_operator_until`
  (`Domain=meantime.tech` in production, `Secure` over HTTPS), and the site's
  workspace menu shows **Admin console** (an **Admin** nav link below 850 px).
  The cookie never holds the key or the token. Browsers will not share a
  cookie between `localhost` and `admin.localhost`, so the dev server keeps
  the expiry in memory instead at `/__operator-flag` (GET to read, POST
  `{until}` to set; 256-byte body cap, `apply: "serve"` so it is absent from
  builds).
- Operator session trade-offs, recorded rather than silently chosen: the
  token sits in localStorage, so a script on the admin origin could read it,
  which is why the console lives on its own origin with no member content; a
  stolen token is worth at most 8 hours and dies with **Lock**, a key reset or
  the key's removal. The dev flag is one per dev server, shared by every
  browser that reaches it. See §9.6 for trust-on-first-use enrolment.
- Colour mode: `data-color-mode` on `<html>`, set before paint by
  `COLOR_MODE_SCRIPT`; the light palette is generated at build time by the
  PostCSS plugin `apps/web/light-theme.js` (see DESIGN-SYSTEM.md §2.6).
- `VITE_DOCS_URL` defaults to `/docs` on the Vite dev server and
  `https://docs.meantime.tech` in production (a development-mode build falls
  back to a standalone docs server on `http://docs.localhost:3002`).
- The web dev server hosts the docs: the `docsDevServer` plugin
  (`apps/web/docs-dev.ts`) runs `astro build` with `base: "/docs"`, serves the
  static output under `/docs`, rebuilds when `apps/docs` changes and reloads
  open docs tabs over a small event stream. It does not proxy `astro dev`,
  because Astro serves its Vite internals (`/@vite/client`, `/@fs/…`) at the
  root whatever the base, where they collide with the web app's. Docs content
  links are relative so the same pages work at `/` and at `/docs`.
- Auth token is read from `localStorage["mt_token"]`.

---

## 5. Data flow

### 5.1 Prefetch and lease issuance

```mermaid
sequenceDiagram
  participant BG as Extension SW
  participant API as Fastify API
  participant DB as PostgreSQL
  participant R as Redis

  BG->>BG: idle / startup / cache < 5
  BG->>API: POST /ads/prefetch {deviceId,count,platforms}
  API->>API: requireUser → verify HMAC bearer token
  API->>DB: count consumed leases in last hour
  API->>API: pacingFor(promptsLastHour)
  alt tier 3 / capped
    API-->>BG: {ads: [], pacing}
  else allowed
    API->>DB: select active campaigns (bid desc)
    API->>API: filter budget, platform, geo cluster
    loop up to count
      API->>DB: select approved A/B variants
      API->>API: choose base or variant, sign lease token
      API->>DB: insert ad_leases row
    end
    API-->>BG: {ads, pacing, serverTime}
  end
  BG->>BG: dedupe by leaseId, ring-buffer to 25, store pacing
```

Notes:

- `cpiMicro` is serialized as a decimal string in the prefetch response
  (Postgres bigint → string, like every other money field), so a bid is never
  truncated at `Number.MAX_SAFE_INTEGER` micro-dollars. The advertiser-side
  campaign *input* stays a validated integer; only the server-authoritative
  ad payload on the wire is a string.
- Pacing at prefetch counts *consumed leases* in the last hour. The extension
  also enforces pacing against a local prompt counter.
- Selection is a bid-weighted sample **without replacement**
  (`src/ads-selection.ts`), scaled by remaining daily budget, per-user
  freshness, and the campaign's remaining per-day allowance. This keeps the
  top bidder from filling every lease and rotates creatives across the pool.
- Campaigns whose total budget, or today's daily budget, is already spent
  are left out of the candidate window (an `exhausted` campaign comes back on
  a new spend day), so they cannot crowd out
  fundable ones. Every candidate must also fit its budgets and the
  advertiser's balance after the price of its open leases is reserved
  (`openLeaseReservations`, `fitsReservation`).
- The server also applies the per-user daily cap and cooldown from the last
  24h of impressions (every shown view counts toward the cap, verified or
  not: the cap limits exposure, not pay), and skips campaigns the client already holds
  (`excludeCampaignIds`), so a cleared extension cache cannot bypass frequency
  caps and no lease is wasted on a duplicate.
- Prefetch only runs on the five supported hosts (ChatGPT, Claude, Gemini,
  DeepSeek, Grok); the content-script match list and adapter registry are the
  two activation gates. Grok is path-scoped to `x.com/i/grok`.
- Cache size and reads ignore expired, malformed, and duplicate leases, so a
  stale ring buffer cannot suppress the low-water refill. Every write
  normalizes the buffer, and prefetch merges re-read the pool inside the same
  serial chain as `takeAd`/`requeueAd`; an in-flight prefetch therefore cannot
  resurrect a lease that a tab consumed while the request was pending.
  Requeues append at the tail, matching the newest-kept trim policy.
- A prefetch `429` persists the server's `Retry-After` in `ad_request_limit`;
  background prefetch skips requests until it expires instead of retrying on
  every prompt. The popup renders that cooldown, plus local pacing, as an
  exhaustion bar and explicitly states that only ad requests are limited.

### 5.2 Trigger → impression → telemetry

```mermaid
sequenceDiagram
  participant U as User
  participant CS as Content script
  participant BG as Background
  participant API as API
  participant DB as PostgreSQL
  participant R as Redis

  U->>CS: Enter / send click
  CS->>CS: check enabled, snooze, pacing, one-at-a-time
  CS->>BG: take_ad
  BG->>BG: filter expiry, per-day cap, cooldown
  BG-->>CS: PrefetchedAd (single-use lease)
  CS->>CS: mount widget, start viewport + hover timers
  U->>CS: required active view, 2–15 s (or AI streams first)
  CS->>CS: finalize event, destroy widget
  CS->>BG: queue_impression
  BG->>BG: bounded queue (flush at 15 items or 15 min, max 50/batch)
  BG->>API: POST /telemetry/batch (deflate >1 KB)
  API->>DB: UPDATE ad_leases SET consumed_at WHERE id=? AND consumed_at IS NULL
  API->>API: PoHI, threshold, cadence checks
  API->>DB: tx: lock campaign + daily budget gate + insert impression (PK idempotency)
  API->>DB: ledger postings + campaign spend + referral vesting
  API-->>BG: {accepted, results[]}
  BG->>BG: ack only accepted events; 4xx poison dropped, network/5xx retried
```

### 5.3 View accounting

The extension combines three signals into one boolean:

```
activelyViewable = intersectionRatio >= 0.75
                && document.visibilityState === "visible"
                && document.hasFocus()
```

It integrates `performance.now()` deltas while that boolean is true. The
accumulated total is monotonic across pause/resume. Payout requires
`cumulativeVisibleMs >= 5_000`.

- `wait_time_only`: the ad is removed when the AI starts streaming.
- `persist_until_5s`: the ad remains anchored after streaming starts until the
  timer earns, then fades.
- Hover hold: in either mode, if the pointer is on the ad when its close is
  requested, the widget stays mounted (and the hover clock keeps accruing)
  until the pointer leaves, capped at `HOVER_HOLD_MAX_MS` (60 s). An explicit
  dismiss or snooze is never deferred. The full hover duration is sent as
  `hoverMs`, so advertisers are billed metrics on real attention.

#### Public view outcomes

Telemetry stores precise reason codes on each impression
(`rejection_reasons`: `below_threshold`, `no_trusted_input`, `lease_*`,
cadence rule names, `reversed`, ...). They never leave the API as-is.
`viewOutcome()` in `packages/shared/src/view-outcome.ts` maps them to one
coarse public outcome: `credited`, `too_short`, `no_input`, `no_reply`,
`expired`, `duplicate`, `campaign_ended`, `under_review`, `reversed` or
`not_counted`. When several reasons apply, a reversal or a fraud hold wins
over everything; `too_short` shows only when nothing else explains the miss.
Every cadence or fraud rule collapses to `under_review`, so the outcome
tells a member what to fix without telling a bot which rule fired.

- `/me/state` events carry the outcome as `status`; the dashboard ledger
  shows its label and member explanation.
- Advertiser `stats` and `analytics` add `filtered`, the unearned
  impressions of the campaign grouped by `(status, rejection_reasons)` on
  `impressions_campaign_idx` and folded by `summarizeFilteredViews()`.
  Lease failures that are rejected before a campaign is resolved are not
  stored as impressions, so they never appear there.
- `earned` in the event is advisory; the server recomputes eligibility.
- Close (×) is always available and always unpaid; pause options come from
  `PAUSE_OPTIONS` in `@meantime/shared/pill`. The pause list is on the pill
  menu and on the front screen of the popup (extension and web demo), and a
  paused state always shows a one-click resume. "Until the browser restarts"
  stores `PAUSE_UNTIL_RESTART`, which the service worker clears in
  `runtime.onStartup`.
- Content mode: `contentMode: "insights"` skips pacing, leases and prefetch
  entirely (the background prefetch returns early) and mounts an insight.
  An insight is watched by a short poll that closes it on the answer's first
  output, with the same hover hold. The previous document-wide re-anchor
  `MutationObserver` was removed; slot resolution and the generation observer
  stay scoped and time-capped.
- Per-site switches: `settings.platforms[platformId]`; `isSiteEnabled` gates
  every mount in the content script.
- One stylesheet: `PILL_CSS` is injected into the extension's shadow roots and
  globally in the web root route, so the web previews render the same pill.

### 5.4 Revenue and ledger flow

For a verified impression with campaign bid `b` (micro-dollars):

```
userShare     = floor(b * 5500 / 10000)
platformShare = b - userShare
```

Balanced postings in one transaction:

| Entry type | From | To | Amount |
|---|---|---|---|
| `advertiser_spend` | `advertiser:{id}` | `platform:float` | `b` |
| `ad_revenue_share` | `platform:float` | `user:{id}` | `userShare` |
| `ad_revenue_share` | `platform:float` | `platform:revenue` | `platformShare` |

Campaign counters (`spentTodayMicro`, `spentTotalMicro`, `spendDate`) are
updated in the same transaction, after the campaign row is locked and its daily
budget is checked. The impression row is inserted before any transfer: its
client UUID is the idempotency key, so a retried or duplicated event cannot
credit twice. The lease was claimed atomically before this transaction; a
failure here loses at most that one lease.

Other postings:

- Welcome bonus: `platform:promo_liability` → `user_pending:{id}`, $0.50 at
  signup.
- Referred bonus: `platform:promo_liability` → `user_pending:{referred}`,
  $0.50 at signup when the referral is attributed (`creditReferredBonus`).
- Starter vest: `user_pending:{id}` → `user:{id}`, the whole pending balance,
  once the user's lifetime `ad_revenue_share` credits reach $5.00
  (`maybeVestStarterBonuses`, inside the settlement transaction under a lock
  on the user row).
- Social task: `platform:promo_liability` → `user:{id}`, $0.10.
- Referral: `platform:promo_liability` → `user:{referrer}`, tiered by how many
  of the referrer's referrals have already paid: $0.50, $0.40, $0.30, then
  $0.20 (`maybeQualifyReferral`, counted under a lock on the referrer's row).
  Qualification reads lifetime `ad_revenue_share` credits to the referred user
  from the ledger (never the spendable balance, which includes promotional
  credits and falls on withdrawal), requires $5.00 of them, and requires the
  platform's share of that spend, less the referred user's starter bonuses,
  to cover the referrer's bonus.

Reward economics are one pure model in `packages/shared/src/economics.ts`
(constants, referrer tiers, `evaluateMilestonePlan`). Milestone thresholds are
`required_earnings_micro` (lifetime ad earnings, the user's share), and
`/admin/milestones/:id/status` and `/admin/milestones/:id/pricing` run the
live plan (active milestones plus the one being changed) through
`checkLivePlan`. Any checkpoint below the $0.50 margin is refused with 409
`milestone_unprofitable`. Migration `0013` adds the column with a default of 0,
which is never claimable; `pnpm db:seed` reprices only rows still at 0.
- Payout request: `user:{id}` → `platform:float`. Pending starter bonuses stay
  where they are; only the starter vest moves them. The whole request (balance re-check, open-request
guard, destination claim, request row and debit) runs inside one transaction
  under a `SELECT … FOR UPDATE` lock on the user row, so concurrent withdrawals
  cannot overdraw an account.

- Payout failure: `platform:float` → `user:{id}` (`adjustment`), the same
  amount, when an admin marks an approved payout as not sent
  (`POST /admin/payouts/:id/fail`). The open-payout guard counts `pending`,
  `auditing`, `frozen` and `approved` requests, so a member has one in flight
  at most.
- Impression reversal: compensating `adjustment` transfers for exactly what
  the view was charged (summed from its `advertiser_spend` rows, not the
  campaign's current CPI) and the shares it paid. `spentTodayMicro` drops only
  when the view settled on the current UTC spend day; `spentTotalMicro` always
  drops. If the member's verified earnings fall back under $5.00, vested
  starter bonuses move back to `user_pending:{id}`
  (`maybeRelockStarterBonuses`), and a referral bonus the view helped qualify
  is clawed back from the referrer (`maybeClawBackReferral`, sets
  `referrals.reversed_at`). Balances may go negative; payouts stay blocked
  until they recover.

- Advertiser top-up: `platform:cash` → `advertiser:{id}`
  (`advertiser_deposit`), posted only by `approveFundRequest`: from the signed
  Stripe webhook for a card top-up, or when an admin approves a pending QR or
  bank request with the receipt reference (see below). A card fee is never
  posted; only the top-up amount is credited.

Balances are derived by summing ledger rows; there is no mutable balance
column. This prevents drift but makes balance reads aggregate queries.

#### Advertiser prepaid funding

Campaigns are built, submitted and approved without any money in the account.
Approval sets the campaign `active`; it only *serves* once the prepaid balance
covers it (step 4), so "approved" and "live" are separate states. The studio
shows an approved, unfunded campaign as "Approved · pay to go live", and the
approval notification is `campaign_approved` (pay to go live) when the balance
is short and `campaign_live` when it already covers a view.

1. `POST /advertiser/funds` (bank or `nepal_qr`) or
   `POST /advertiser/funds/checkout` (card) records a `pending` request (min
   $10, max $100,000, at most 5 open) with a random Crockford-base32
   reference, `MT-XXXXXXXX`. `GET /advertiser/funds` reports which rails are
   on (`rails`). Nothing moves yet. An optional
   `campaignId` ties the request to the campaign it will put live; it must be
   one of the advertiser's own campaigns (404 otherwise) and is stored as
   `advertiser_fund_requests.campaign_id` (migration `0012`). The money is
   still account-wide; the link only drives the notification text and the
   admin's context.
2. The advertiser pays:
   - **Card.** The checkout route opens a Stripe Checkout Session (REST over
     `fetch`, no SDK; `metadata.fund_request_id`, 1 h expiry), stores its id
     in `processor_session_id` (unique) and returns the hosted URL. The
     browser's return to `/advertiser?funds=paid` credits nothing.
     `POST /webhooks/stripe` reads the raw body, verifies the
     `Stripe-Signature` HMAC (5-minute tolerance, timing-safe) and then:
     `checkout.session.completed` with `payment_status=paid` or
     `async_payment_succeeded` credits via `approveFundRequest` (from
     `pending` or `cancelled`, so a late payment on a swept request still
     lands, and idempotent on redelivery); `expired` / `async_payment_failed`
     cancels. An amount or currency mismatch is logged critical
     (`stripe_amount_mismatch`) and not credited; a paid session with no
     request is `stripe_paid_unmatched`. Requests left pending 15 minutes
     past the session expiry are swept to `cancelled` on the next funds read.
     Open card requests never appear in the admin queue.
   - **Nepal QR.** The request also stores `local_amount_minor` (paisa at
     `NPR_PER_USD` when it opened) and `local_currency = NPR`; the form shows
     the QR and the rupee amount. `POST /advertiser/funds/:id/paid` records
     the wallet transaction id and `paid_reported_at`: a claim, never a
     credit.
   - **Bank.** A transfer quoting the reference, per `FUNDING_INSTRUCTIONS`.
     An optional payer reference is accepted (strings that look like account
     numbers are refused).
3. For QR and bank, an admin approves with a required receipt reference
   (`POST /admin/funds/:id/review`); the queue flags requests the advertiser
   marked paid. In one transaction, and only from `pending`, the deposit
   transfer is posted and the decision audit-logged. Rejecting or a
   self-cancel posts nothing. A rejection needs a note (400
   `reason_required` otherwise): it is the reason the advertiser reads, in
   the `fund_rejected` notification and as `reason` on the request in
   `GET /advertiser/funds` (rejected and cancelled requests only). A card
   request is refused with 409 `card_credited_by_webhook`: only the Stripe
   webhook credits it.
4. Prefetch serves a campaign only while the advertiser's balance, minus the
   CPI of every unexpired unconsumed lease across their campaigns, still
   covers one more view. The reservation uses each lease's own price
   (`ad_leases.cpi_micro`), and the same check holds each campaign's daily and
   total budgets, so a burst of prefetches cannot lease past either.
5. Settlement locks the advertiser row and re-reads the balance; if it no
   longer covers the CPI the impression ends `advertiser_funds_exhausted`.

Trade-offs, recorded rather than silently chosen:

- A view that clears every other check can still go unpaid at step 5 if the
  balance moved between prefetch and settlement. The prefetch reservation
  makes this rare; paying it anyway would let spend push an advertiser
  account negative, which the ledger now forbids.
- Advertisers created before this change start at $0 and stop serving until a
  top-up is credited. The demo seed credits its own advertiser.
- Card crediting is automatic but trusts only Stripe's signed webhook; a
  lost webhook leaves the request pending until Stripe retries (it does, for
  up to three days). Stripe does not onboard Nepal-registered businesses, so
  the card rail needs an entity in a supported country.
- QR and bank crediting are manual: there is no bank-feed or wallet-statement
  reconciliation, so an operator must match the reference against the
  statement. The rupee rate is a static env value the operator updates.
- Pricing is quoted as a CPM bid (per 1,000 verified views) in the studio and
  stored per view as `campaigns.cpi_micro` = CPM / 1000: the default $2.50 CPM
  is $0.0025 a view. The floor is $0.0002 per second of required view time
  (`MIN_CPI_MICRO_PER_SEC`), a $1.00 CPM for a 5 s view. Serving is weighted
  by bid, so a higher CPM wins proportionally more views. The user's 55% of a
  $2.50 CPM is about $0.0014 per view.
- The admin overview's "Advertiser prepaid" can read negative on databases
  that spent before prepaid enforcement (seed and smoke advertisers). That is
  legacy overdraft, not a live liability: settlement now refuses any view the
  balance cannot cover, so no new overdraft can be created.

#### Notifications

Status changes reach people through an in-app inbox, not email, to keep
transactional email cost near zero. Email is only sent for address
verification and password reset.

- `notifications` rows belong to exactly one of `user_id` or `advertiser_id`
  (a check constraint enforces it) and carry `kind`, `title`, `body`, an
  optional in-app `link`, and `read_at`. Indexed by recipient and creation
  time for the newest-first page (30 rows).
- `notify(dbOrTx, recipient, …)` is called inside the same transaction as the
  admin decision that causes it (fund credit or rejection, campaign review,
  payout review and settlement, task review, reward review), so an inbox
  entry exists if and only if the decision committed.
- Kinds: `funds_credited`, `funds_not_received`, `campaign_approved`,
  `campaign_live`, `campaign_rejected`, `payout_approved`, `payout_paid`,
  `payout_rejected`, `task_approved`, `task_rejected`, `reward_approved`,
  `reward_shipped`, `reward_declined`.
- The web navbar bell polls every 60 s while the tab is visible, and again on
  focus and on open. There is no push channel; a status change can take up to
  a minute to appear. A failed poll hides the badge, never shows an error.
- Bodies never include secrets, addresses or payment details; links are
  in-app paths only (for example `/advertiser?pay=<campaignId>`).

### 5.5 Moderation flow

```mermaid
flowchart LR
  IN["Campaign copy / task proof"] --> POL["Policy scan<br/>blocked terms · URL · TLD · repetition"]
  POL -->|clear abuse| FLAG["needs_review<br/>recommendation:flag"]
  POL -->|pass| LAYA["POST /v1/systemone<br/>{state: {post}, questions: shape · severity}"]
  LAYA -->|unreachable/timeout| FLAG
  LAYA -->|answers| MAP["choice category<br/>0.95·P(fraud) + 0.55·P(deceptive)<br/>+ 0.15·P(low_quality) → 0–100"]
  MAP --> ADJ["reputation adjustment<br/>prior rejects · new advertiser · approvals"]
  ADJ --> REC{"advisory recommendation"}
  REC -->|">=85"| APPROVE["needs_review<br/>recommendation:approve"]
  REC -->|"<85"| FLAG
  APPROVE --> ADMIN["admin final decision"]
  FLAG --> ADMIN
```

Policy checks can flag clear abuse without calling the model, but they do not
make the final call. Reputation can nudge a score at the margins but cannot
rescue bad content. Every row is stored as `needs_review`; the admin's review
writes the final `auto_approved` or `auto_rejected` value and `fraud_logs`
entry.

Laya answers one `choice` question over four mutually exclusive categories
(`legitimate_ad`, `low_quality`, `deceptive`, `fraud`) plus a severity `score`.
Risk is `0.95·P(fraud) + 0.55·P(deceptive) + 0.15·P(low_quality)`; the low
quality category is not fraud and must never by itself trigger a flag.
The state includes an explicit context paragraph explaining that the artefact
is a short, labelled sponsor line in a browser extension and that ordinary
marketing language is permitted — without it the checkpoint reads any ad as
spam. If the model's own `legitimate_ad` probability is ≥0.5, the score is
floored at 60 (human review) so a residual tail cannot flag an ad the
model itself considers legitimate.

The alternative — a `noul` per offence ("Is this advertisement spam?") — is not
usable against the real checkpoint: it answers ~1.0 for any advertisement
because an ad is, by definition, an advertisement.

Task links use a second `choice` over `normal` / `promo` / `phishing` /
`fraud`, with risk `1.15·(P(phishing) + P(fraud))`. Promo links and the
severity head are not risk inputs for tasks: ordinary social URLs are commonly
promotional, and the severity head rates them "minor".

Laya is a text classifier, so the task path sends the claimed post URL rather
than the screenshot. It can flag an obvious phishing/scam link, but a clean
link also stops at `needs_review` with `screenshot_unverified`; there is no
automatic approval or rejection of task proofs.

The self-hosted server preloads `english,multilingual` and sets
`LAYA_DEFAULT_MODEL=english`. Laya's detector cannot identify a language from a
short task state (a URL plus a task type), and its own default is
`multilingual`; preloading both keeps an undecided state from triggering a lazy
multi-hundred-MB download that would exceed the client's 4 s timeout. English
is the fallback because it is the faster checkpoint.

**Non-English verdicts are advisory.** The client reads `routing.model` from
Laya's response; when the router chose a checkpoint other than `english`, the
score is still returned for ordering but the decision is forced to
`needs_review` with `non_english_review`. The multilingual checkpoint is not
calibrated for these ad/task prompts: on the labelled set in
`scripts/laya-bench-cases.json` it scored most clean Spanish, Chinese, Hindi,
and Arabic ads as `fraud` (several above p=0.99), so trusting it would reject
legitimate advertisers. Deterministic policy checks still run first and can
flag abuse independently of the model.

### 5.6 Geo and privacy flow

```
request.ip
   │
   ▼
resolveGeo(ip)                 offline lookup in local DB-IP Lite files
   ├── cluster: coarse region label (e.g. NA-EAST, APAC-SE)
   ├── asn: network operator number (fraud scoring only), or null
   └── ipHash: SHA-256(salt + ip) for equality checks
   │
   ▼
store cluster + hash only; discard raw IP and country
```

- The lookup is in-process (`mmdb-lib` over DB-IP's free "IP to Country
  Lite" and "IP to ASN Lite" files, CC BY 4.0). No visitor IP is sent to a
  lookup service, so no third party learns who uses MeanTime.
  `pnpm geoip:update` downloads the public files (no account, no key, no user
  data in the request) and validates them before swapping them in;
  `startGeoIp` in `src/geo.ts` re-reads a changed file within 12 hours
  without a restart. DB-IP publishes monthly, so production runs it from a
  monthly cron.
- The country code exists only inside `resolveGeo`: `clusterForCountry`
  (`packages/shared/src/geo-clusters.ts`) folds it into one of nine clusters,
  falling back to the continent, then `XX-UNKNOWN`. Loopback, private,
  link-local and CGNAT addresses are `XX-LOCAL` without a lookup.
- Without the files every public IP is `XX-UNKNOWN`, so geo-targeted
  campaigns match nobody; `productionIssues` warns. Attribution ("IP
  Geolocation by DB-IP") is on the docs privacy page.

- `impressions.geoCluster` and `click_events.geoCluster` store labels.
- `users.signupIpHash` stores a salted SHA-256 of the signup IP for sybil and
  self-referral equality checks; the raw IP is never persisted.
- `user_network_events` stores hashed IP + cluster + day for trust scoring.
- Fastify request logs redact `remoteAddress`, `remotePort`, `authorization`,
  and `cookie`; handlers still receive `req.ip` in memory for geo resolution.

---

## 6. Modules and responsibilities

### 6.1 `packages/shared`

| File | Responsibility |
|---|---|
| `constants.ts` | Money units, 55/45 split, thresholds, viewability, pacing, cadence, trust bands, cache and telemetry limits, platform IDs. |
| `types.ts` | API and extension contracts: prefetched ad, lease payload, impression event, batch, balance, analytics, trust breakdown. |
| `validators.ts` | zod schemas for auth, prefetch, telemetry, campaigns, tasks, payouts, clicks; `sniffLogoDataUrl` / `adLogoSchema` check a logo's declared type, magic bytes and decoded size (`AD_LOGO`). |
| `view-outcome.ts` | Public view outcomes: maps internal rejection reasons to coarse member/advertiser copy without naming fraud rules (`viewOutcome`, `summarizeFilteredViews`). |
| `pill.ts` | `PILL_CSS`, badge and close labels, pause options, `isSafeLogoSrc` and `adMonogram`: the one ad pill shared by the extension and the web. |
| `crypto.ts` | WebCrypto base64url + HMAC-SHA256 lease signing/verification with timing-safe compare; SHA-256 hex. |
| `platforms.ts` | Selector config per AI platform and hostname resolver. |
| `db/schema.ts` | 30 Drizzle tables, enums, indexes, inferred row types. |
| `db/index.ts` | `createDb()` returning a Drizzle client over a `pg.Pool`. |

### 6.2 `apps/extension`

| Module | Responsibility |
|---|---|
| `entrypoints/background.ts` | Alarm-driven cache prefetch, telemetry flush, message router (`take_ad`, `queue_impression`, `ad_click`, `flush_now`, `cache_status`). |
| `entrypoints/content.ts` | Controller: attach to composer, detect submission, mount widget, watch generation, finalize event, client pacing. |
| `lib/adapters/base.ts` | `PlatformAdapter` interface and default anchor resolution. |
| `lib/adapters/platforms.ts` | Five adapter implementations; Grok has path-scoped `x.com/i/grok` matching, and DeepSeek/Grok anchor after their message rows. |
| `lib/ad-cache.ts` | Self-healing ring buffer, lease deduplication, expiry/cap/cooldown filtering, atomic pop, local impression history. |
| `lib/ad-widget.ts` | Ad pill DOM (`mt-*` markup) in a closed Shadow DOM, bottom-edge view-progress bar, pause menu, unpaid close, CTA. |
| `lib/pill-host.ts` | Creates the shadow host for either placement and injects `PILL_CSS` from `@meantime/shared/pill`; `above_composer` is a zero-height overlay so nothing on the page moves. |
| `lib/viewport-timer.ts` | IntersectionObserver + visibility + focus integration and `performance.now()` accounting. |
| `lib/hover-tracker.ts` | 500 ms intentional-hover gate. |
| `lib/pohi.ts` | Trusted keystroke/paste counts only; never reads input value. |
| `lib/telemetry-queue.ts` | Bounded local queue, batch builder, drain/restore on failure. |
| `lib/api-client.ts` | Auth header injection, optional deflate compression, base URL resolution. |
| `lib/storage.ts` | Typed `chrome.storage.local` helpers, settings defaults, pause sentinels, pacing snapshot, prefetch-cooldown state, UUIDv4. |
| `entrypoints/popup/*` | Enable toggle, content mode, display mode, placement, per-site switches, shared pause list (`PAUSE_OPTIONS`), cache/pending/balance stats, ad rate-limit exhaustion bar, website/privacy/terms links. |
| `entrypoints/depiction/*` | The `/extension` route's depiction, bundled inside the extension: renders the chat workspace + popup replica using the real `AdWidget`/`InsightWidget` classes (inert lease, no-op callbacks — no impression is reported) beside live settings controls (`applyControlPatch`) and fail-silent balance/views from `/me/balance` + `/me/impressions/summary`. Opened from the popup footer via `web_accessible_resources`; no new permissions. |
| `lib/extension-page.ts` | Shared helpers for extension-shaped pages (web `/extension` + `depiction`): content modes, balance fetch wrapper, money/count/reclaimed formatting, settings patches. |
| `lib/insight-widget.ts` | Insight pill: the ad pill's shell and stylesheet with a "Tip"/"Sponsored" badge and no timer; http(s)-only CTA, no-op-capable callbacks. |

### 6.3 `apps/api`

| Module | Responsibility |
|---|---|
| `src/index.ts` | Fastify bootstrap, CORS, compression, error handler, route registration, `/health` and `/health/ready`, graceful SIGTERM/SIGINT shutdown. |
| `src/env.ts` | zod environment validation (fail fast on missing secrets) and `productionIssues`, which refuses a development-shaped configuration when `APP_MODE=production`. |
| `src/context.ts` | DB/Redis context, HMAC bearer token sign/verify, `requireUser`/`requireAdvertiser`. |
| `src/geo.ts` | Coarse geo resolution and salted IP hashing. |
| `src/ledger.ts` | Account names, balanced postings, balance derivation. |
| `src/referrals.ts` | Self-referral checks, referral vesting. |
| `src/fraud/cadence.ts` | CV analysis, viewport clustering, pacing tiers. |
| `src/fraud/trust.ts` | Composite trust score, verdict bands, fraud logging. |
| `src/moderation/laya.ts` | Policy scan, classifier client, decision bands, reputation adjustment. |
| `src/moderation/outage.ts` | Pure Laya outage tracker (`stepOutage`): 3 failures in a row is an outage, daily reminder, recovery. |
| `src/moderation-alerts.ts` | Turns outage transitions into an error log, a `moderation_unavailable` fraud log and an `OPS_ALERT_EMAIL` email. |
| `src/ads-selection.ts` | Pure bid-weighted, budget- and freshness-aware campaign selection for prefetch. |
| `src/routes/auth-ads.ts` | Register/login, prefetch + lease issuance, A/B rotation. |
| `src/routes/telemetry.ts` | Batch ingestion, lease replay checks, PoHI/cadence, ledger credit, impression persistence. |
| `src/routes/users-advertisers.ts` | Balance, transparency log, tasks, payouts, referrals, campaign CRUD/stats/analytics/variants, click tracking. |
| `src/routes/advertiser-list.ts` | Advertiser campaign listing. |
| `src/routes/advertiser-auth.ts` | Advertiser register/login, refresh rotation, logout revocation. |
| `src/routes/advertiser-funds.ts` | Prepaid top-up requests (`MT-` reference, optional own `campaignId`) on the bank, Nepal QR and card rails; "I've paid"; cancel; balance read; the Stripe webhook. |
| `src/stripe.ts` | Stripe REST client (Checkout Session create / expire), webhook signature verification, and the event schema. |
| `src/funding.ts` | Which top-up rails the env turns on, and their public settings. |
| `src/notifications.ts` / `src/routes/notifications.ts` | `notify()` writer used inside admin-decision transactions; member and advertiser inbox read / mark-read routes. |
| `src/db/migrate.ts` / `seed.ts` | Migration runner and demo advertiser/campaign seed. |

### 6.4 `apps/web`

| Module | Responsibility |
|---|---|
| `src/routes/__root.tsx` | Document shell, meta, global CSS. |
| `src/routes/index.tsx` | Landing page. |
| `src/routes/dashboard.tsx` | Balance stats, threshold progress, transparency table. |
| `src/routes/tasks.tsx` | Proof upload via presigned URL, submit, history. |
| `src/routes/referrals.tsx` | Referral link, copy button, stats. |
| `src/routes/payouts.tsx` | Method/address form, threshold gating, trust result. |
| `src/routes/profile.tsx` | Account page (`ProfilePage.tsx`): profile photo and display name, email verification state with a resend button, member-since date, payment sources (one row per payout rail, preferred marker, `DestinationSettings` to add or edit), shipping addresses held for physical reward claims (country and status only; the address itself stays sealed), and two-step sign-in. `/security` redirects here, since older emails link to it. |
| `src/routes/advertiser.tsx` | Campaign form, geo chips, moderation panel, campaign table, analytics, A/B variants, geo table. |
| `src/routes/privacy.tsx` / `terms.tsx` | Plain-language legal pages describing the data the stack actually stores and the earning/payout terms of this deployment. |
| `src/lib/api.ts` | Fetch wrapper, bearer token from localStorage. |
| `src/lib/auth-form.tsx` | Shared sign-in/sign-up form (email + password, referral code on register), `PasswordField` with a labelled show/hide toggle, and the decorative `AuthAside` scene. |
| `src/routes/forgot-password.tsx` / `reset-password.tsx` | Request a reset link; choose a new password from `?token=`. |
| `src/experience/components/Shortcuts.tsx` | `?` help dialog and `g`-then-letter navigation; `isTypingTarget` keeps shortcuts out of fields, menus and dialogs. |
| `src/experience/components/ThunderField.tsx` | Hero canvas ribbon (decorative, `aria-hidden`): DPR ≤ 1.5, ~30 fps, paused off-screen and in hidden tabs, one still frame under reduced motion. |
| `src/lib/utils.ts` | `cn` class-merge helper for the experience UI primitives. |
| `src/experience/components/Layout.tsx` | Dark navbar + footer shell around every route: skip link, `main#main` focus on route change (not on first load), footer shortcuts button. Each route sets its own `head` title (`<Page> \| MeanTime`). The navbar renders a `PUBLIC` link set with sign-in / get-started CTAs for visitors and the `PERSONAL` or `ADVERTISER` set with balance and profile menu for members; while the stored session is still being checked it renders neither, so a member never sees the visitor CTAs flash. Docs links use `docsUrl()`. |
| `src/experience/pages/*.tsx` | Ported reference pages (home, dashboard, insights, rewards, referrals, payouts, advertiser, advertiser analytics, extension, simulator, admin). |
| `src/experience/components/NotificationBell.tsx` | Navbar inbox for members (`/me/notifications`) and advertisers (`/advertiser/notifications`): unread badge, mark read, deep links; polls every 60 s while visible; fails silent. |
| `src/experience/components/studio/AdvertiserFunds.tsx` | Funds strip and the four-step top-up form (Amount with quick picks and the CPM view estimate, How to pay with each rail's timing, Pay, Status), a per-request status timeline with the rejection reason, the issued `MT-` reference panel, and the `?pay=<campaignId>` pay-to-go-live entry. |
| `src/experience/pages/AdvertiserPage.tsx` | Campaign studio: 1–3 creatives (add/remove B and C), daily cap plus optional total cap, and the weekly forecast range (high = daily cap × 7 limited by the total cap, low = a quarter of it). A live campaign's bid/cap edits go through `PATCH …/settings` without re-review. `/advertiser?campaign=<id>` (validated in `routes/advertiser.index.tsx`) preselects a campaign, then drops the parameter. |
| `src/experience/components/RangeStepper.tsx` | Range input flanked by − / + buttons that step, hold-to-repeat and clamp; used by every slider. |
| `src/lib/operator-session.ts` | Timed operator session on the admin origin and the `mt_operator_until` flag (see §4.3). |
| `public/rewards/*.webp` | Reward-path product photos bundled with the app (no third-party image host). |
| `src/experience/components/AdBox.tsx` | React twin of the extension pill (`mt-*` markup, full container width) and `LogoTile`; used by the landing chat, `/extension`, `/simulator`, the advertiser studio, the admin queue and the auth aside. |
| `src/experience/components/studio/CreativeFields.tsx` | Creative inputs plus `LogoField`; `encodeLogo` wraps `encodeSquareImage`. |
| `src/lib/square-image.ts` | `encodeSquareImage`: cover-crops an upload to a 128px canvas and re-encodes it (WebP, then PNG, then JPEG) until the shared sniffer accepts it. Used for advertiser logos and member profile photos. |
| `src/experience/chatResponses.ts` | Demo chat replies: three pinned answers for `STARTER_PROMPTS`, one generic reply for anything else. Pure, no imports, unit-tested. |
| `src/experience/chat/ChatWorkspace.tsx` | The demo chat used by the landing page, `/extension` and `/simulator`. The AI host choice sets `data-platform`, which only changes the colour scheme; a finished, dismissed or unverified view ends with a `.chat-toast` at the container edge. |
| `src/experience/ui/` | Radix-based primitives (dropdown menu, dialog, sheet). |
| `src/styles/*.css` | Ported reference stylesheets (tokens, components, pages, responsive). |

---

## 7. API surface

All routes are JSON. User routes require `Authorization: Bearer <token>`
(`kind: "user"`); advertiser routes require `kind: "advertiser"`; operator
routes require `x-admin-session`, a token that `POST /admin/session` issues
against an operator key plus that key's authenticator code (§9.6). The key is
matched in constant time against every entry of `ADMIN_API_KEY` (role `admin`,
all routes) and `REVIEW_API_KEY` (role `review`, content moderation only;
anything else is `403 admin_role_required`). The key alone no longer opens a
guarded route; it only reaches the sign-in routes marked "key" below. In the
table, "admin key" and "review key" mean an operator session opened with a key
of that role. A route without an explicit role needs `admin`, so a
new money route is never reachable by a reviewer by accident. Admin audit
entries carry `actorRole` and `actorKeyId` (first 10 hex of the key's SHA-256). Auth, prefetch, telemetry, payouts, clicks,
tasks, and reviewer routes are rate-limited per IP/user.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/health` | — | Liveness. |
| `GET` | `/health/ready` | — | Readiness: 200 when Postgres answers within 2 s, else 503. Redis is reported but optional. |
| `POST` | `/auth/register` | — | Create user, optional device, referral attribution, welcome bonus, token. |
| `POST` | `/auth/login` | — | Verify Argon2 hash, upsert device, token. With two-step sign-in on, returns `{mfaRequired, mfaToken}` instead (5-minute challenge). |
| `POST` | `/auth/mfa/verify` | challenge | Second step: `{mfaToken, code}` with a TOTP or recovery code, then the usual token + refresh session. |
| `GET` | `/me/mfa` | user | Two-step status: enabled, recovery codes left. |
| `POST` | `/me/mfa/enroll` · `/confirm` | user | Start enrolment (secret + `otpauth://` URI), then confirm with a code; confirm returns 10 recovery codes once and emails a notice. |
| `POST` | `/me/mfa/recovery-codes` · `/disable` | user | Replace recovery codes, or turn two-step off; both need a current code. Disable emails a notice. |
| `PATCH` | `/me/profile` | user | `{displayName?, avatar?}`; `null` clears a field. The avatar follows the ad-logo rules (`avatarSchema`: PNG/JPEG/WebP data URL, ≤ 24 KB, never SVG). 30 per hour. |
| `POST` | `/auth/verify-email` | — | Verify email token and activate user emailVerified status. |
| `POST` | `/auth/resend-verification` | optional user | Resend a 24-hour verification token email via Nodemailer. |
| `POST` | `/auth/request-password-reset` | — | Mail a 30-minute reset link if the address has an account; the response is identical either way (5 per 10 min per IP). |
| `POST` | `/auth/reset-password` | — | Verify the reset token, set a new Argon2 hash, and revoke every refresh session in one transaction. |
| `POST` | `/auth/refresh` | — | Rotate a single-use refresh session. |
| `POST` | `/auth/logout` | — | Revoke a refresh session. |
| `POST` | `/ads/prefetch` | user | Pacing, targeting, lease issuance, A/B rotation. |
| `POST` | `/telemetry/batch` | user | Validate and settle up to 50 impressions. |
| `GET` | `/me/balance` | user | Available/pending/lifetime/threshold. |
| `GET` | `/me/impressions` | user | Last 100 transparency entries. |
| `GET` | `/me/impressions/summary` | user | `{verifiedViews, verifiedSeconds}` over every verified view (the depiction and popup totals). |
| `POST` | `/tasks/presign` | user | Presigned S3 PUT URL (15 min). |
| `POST` | `/tasks/submit` | user | Moderate a proof and hold it for an admin decision. |
| `GET` | `/tasks/mine` | user | Last 50 submissions. |
| `POST` | `/payouts/request` | user | Threshold, uniqueness, advisory trust check, debit unless frozen. |
| `GET` | `/me/referrals` | user | Code, link, counts, earned. |
| `POST` | `/advertiser/register` | — | Create advertiser, token + refresh session. |
| `POST` | `/advertiser/login` | — | Verify Argon2 hash, token + refresh session; `{mfaRequired, mfaToken}` when two-step is on. |
| `POST` | `/advertiser/mfa/verify` | challenge | Advertiser second step, as `/auth/mfa/verify`. |
| `GET` / `POST` | `/advertiser/me/mfa` (+ `/enroll`, `/confirm`, `/recovery-codes`, `/disable`) | advertiser | Same as the member `/me/mfa*` routes. |
| `POST` | `/advertiser/refresh` | — | Rotate a single-use advertiser refresh session. |
| `POST` | `/advertiser/logout` | — | Revoke an advertiser refresh session. |
| `POST` | `/advertiser/campaigns` | advertiser | Create as draft + moderate campaign; optional `variants` (at most 2, so 3 creatives). Returns `{campaign, moderation, variants}`. |
| `GET` | `/advertiser/campaigns` | advertiser | List own campaigns. |
| `POST` | `/advertiser/campaigns/:id/activate` | advertiser | Activate own campaign. |
| `POST` | `/advertiser/campaigns/:id/pause` | advertiser | `active` → `paused` for an approved campaign; 409 otherwise. |
| `POST` | `/advertiser/campaigns/:id/resume` | advertiser | `paused` → `active` for an approved campaign; no new review. |
| `PATCH` | `/advertiser/campaigns/:id/settings` | advertiser | Change any of `cpiMicro`, `dailyBudgetMicro`, `totalBudgetMicro` (`null` clears the total cap); strict body (`CampaignSettingsUpdate`), same floor and limits as create. No re-review; returns the campaign. 400 `no_settings` / `cpi_below_minimum_for_duration`, 404 not own, 409 `campaign_changed` if the view length changed concurrently. |
| `DELETE` | `/advertiser/campaigns/:id/variants/:variantId` | advertiser | Stop serving an own B/C variant without re-review; ledger history kept. Returns `{variants}`. |
| `GET` | `/advertiser/campaigns/:id/stats` | advertiser | Aggregate performance. |
| `GET` | `/advertiser/campaigns/:id/analytics` | advertiser | Totals + per-geo breakdown. |
| `POST` | `/advertiser/campaigns/:id/variants` | advertiser | Add moderated B/C variant (max 2). |
| `GET` | `/advertiser/campaigns/:id/variants` | advertiser | Variants + per-variant stats. |
| `POST` | `/ads/click` | user | Verify the lease, then record an idempotent CTA click. CTR counts only clicks whose view was verified (`countedClicksFor`). |
| `POST` | `/admin/mfa/status` | key | Whether this key has an authenticator yet. |
| `POST` | `/admin/mfa/enroll` · `/confirm` | key | First sign-in only: enrol an authenticator, confirm with a code; returns recovery codes and a session, audit-logs `operator_mfa_enrolled` and emails `OPS_ALERT_EMAIL`. 409 once enrolled. |
| `POST` | `/admin/session` | key | `{code}` (TOTP or recovery code) → 8-hour session token. A recovery code is audit-logged and emailed to ops. 10 codes per 10 min per key. |
| `POST` | `/admin/session/end` | session | Revoke the presented session (the console's Lock button). |
| `POST` | `/admin/mfa/reset` | admin session | Remove an authenticator: `{kind: operator\|user\|advertiser, id, notes}`; `id` is a key id, or an account id or sign-in email (case-insensitive; 409 `email_ambiguous` on two matches). Not your own key. Ends that key's sessions or emails the account; audited. |
| `GET` | `/admin/queue` | admin key | Campaigns, variants, and tasks awaiting review, with each creative's copy, CTA, link and logo for the pill preview. |
| `POST` | `/admin/campaigns/:id/review` | admin key | Approve/reject a campaign; audited. |
| `POST` | `/admin/variants/:id/review` | admin key | Approve/reject an A/B variant; audited. |
| `POST` | `/admin/tasks/:id/review` | review key | Reviewers may reject; approving (it pays) or reversing an approved task needs the admin role. The row is locked and the update conditional on status, so it pays once (`409 already_resolved`). |
| `POST` | `/admin/payouts/:id/review` | admin key | Final approve/reject; approval of a frozen request debits, rejection of an auditing request refunds. |
| `GET` | `/admin/insights` | admin key | Insights awaiting review, plus rejected/suspended rows. |
| `POST` | `/admin/insights/:id/review` | admin key | Publish, reject, or suspend an insight; audited. |
| `GET` | `/advertiser/funds` | advertiser | Prepaid balance, lifetime spend, last 25 top-up requests, payment instructions. |
| `POST` | `/advertiser/funds` | advertiser | Open a top-up request and issue its `MT-` reference (10 per hour); optional own `campaignId`. |
| `POST` | `/advertiser/funds/checkout` | advertiser | Card top-up: open a request and a Stripe Checkout Session; returns its hosted `url` (503 when Stripe is not configured). |
| `POST` | `/advertiser/funds/:id/paid` | advertiser | Record the wallet/bank transaction id for an own pending QR or bank request. Never credits. |
| `POST` | `/advertiser/funds/:id/cancel` | advertiser | Cancel an own pending request (an open card checkout is expired at Stripe too). |
| `POST` | `/webhooks/stripe` | Stripe signature | Credits or cancels a card top-up from a verified Checkout event; 400 on a bad signature. |
| `GET` | `/advertiser/notifications` | advertiser | Newest 30 inbox entries and the unread count. |
| `POST` | `/advertiser/notifications/read` | advertiser | Mark `{ids}` or `{all:true}` read; returns the unread count. |
| `GET` | `/me/notifications` | user | Newest 30 inbox entries and the unread count. |
| `POST` | `/me/notifications/read` | user | Mark `{ids}` or `{all:true}` read; returns the unread count. |
| `GET` | `/admin/funds` | admin key | Top-up requests with the advertiser's current balance, the rupee amount for QR requests and the "marked paid" time. |
| `POST` | `/admin/funds/:id/review` | admin key | Credit (receipt reference required) or reject (note required, shown to the advertiser) a pending top-up; audited. |
| `GET` | `/admin/payouts` | admin key | Payout requests by status with trust breakdown; eSewa / Khalti rows carry the rupee amount to send. |
| `POST` | `/admin/payouts/:id/settle` | admin key | Record the processor reference for an approved payout (`approved` only). |
| `POST` | `/admin/payouts/:id/fail` | admin key | An approved payout that could not be sent: `rejected` with `failureReason`, refund `platform:float` → `user:{id}`, `payout_rejected` notification, audited as `admin_payout_failed`. |
| `GET` | `/admin/overview` | admin key | Reserve health: cash, advertiser prepaid, user liabilities, open payouts; `ledgerCheck`; `moderationService` (this instance's Laya status). |
| `GET` | `/admin/rewards` | admin key | Reward claims, country only. |
| `POST` | `/admin/rewards/:id/shipping` | admin key | Decrypt one shipping address; audited, 30/hour, `no-store`. |
| `POST` | `/admin/rewards/:id/review` | admin key | Approve, mark shipped (purges the address), or reject a claim. |
| `GET` | `/admin/milestones` | admin key | Every milestone with its `economics` check (margin, max cost, minimum threshold) against the live plan. |
| `POST` | `/admin/milestones/:id/status` | admin key | Activate, pause, or retire; activation runs `checkLivePlan`, 409 `milestone_unprofitable` below the $0.50 margin. |
| `POST` | `/admin/milestones/:id/pricing` | admin key | Change threshold, landed cost or bonus; the same 409 while the milestone is active. |

Advertiser access tokens live one hour and are backed by a persisted refresh
session, so a portal session can be rotated and revoked. `/r/:code` is a web
redirect into `/sign-up?ref=<code>`; registration is the only place the code is
consumed.

---

## 8. Data model

**32 tables** (the list below covers the core ones). Money is `bigint` micro-dollars (`$1.00 = 1_000_000`).

```mermaid
erDiagram
  users ||--o{ devices : has
  users ||--o{ auth_sessions : has
  users ||--o{ user_network_events : emits
  users ||--o{ ad_leases : receives
  users ||--o{ impressions : views
  users ||--o{ social_tasks : submits
  users ||--o{ payout_requests : requests
  users ||--o{ payout_destinations : owns
  users ||--o{ referrals : refers
  users ||--o{ referrals : referred
  advertisers ||--o{ advertiser_sessions : has
  advertisers ||--o{ campaigns : runs
  campaigns ||--o{ campaign_variants : has
  campaigns ||--o{ ad_leases : leased
  campaigns ||--o{ impressions : shown
  campaigns ||--o{ click_events : clicked
  telemetry_batches ||--o{ impressions : contains
  ad_leases ||--o| impressions : consumed_by
  payout_destinations ||--o{ payout_requests : receives
```

| Table | Purpose | Notable constraints |
|---|---|---|
| `users` | Earner accounts. | Unique email; Argon2 password hash; trust score; frozen flag. |
| `devices` | Extension device identities. | Unique `(user_id, fingerprint_hash)`. |
| `auth_sessions` | Refresh sessions. | Hashed token, expiry, revocation; rotated on every refresh. |
| `user_network_events` | Geo/network fraud signal. | Unique `(user_id, ip_hash, seen_on)`; stores hash, not IP. |
| `advertisers` | Advertiser accounts + balance. | Unique email; balance micro. |
| `advertiser_sessions` | Portal refresh sessions. | Hashed token, expiry, revocation; rotated on every refresh. |
| `campaigns` | Ad copy, optional logo, budget, bid, targeting, moderation. | Status enum; daily/total spend; geo/platform JSONB; `logo_data_url` text (null = monogram, migration `0010`). |
| `campaign_variants` | A/B/C creatives. | Independent moderation; share campaign budget and the campaign's logo and link. |
| `referrals` | Attribution + vesting. | One row per referred user. |
| `ad_leases` | Single-use impression permits. | Consumed timestamp + impression id; TTL. |
| `telemetry_batches` | Ingest audit. | Event/accepted/flagged counts; cadence findings. |
| `impressions` | One row per event. | Client UUID PK (idempotency); status enum; PoHI JSON. |
| `ledger_entries` | Double-entry postings. | Account + signed amount; reference index. |
| `social_tasks` | Proof submissions. | Status enum; moderation fields; reward micro. |
| `payout_destinations` | Normalized payout addresses. | Unique `(user, method, address)` and unique `(method, address)` globally. |
| `payout_requests` | Withdrawal state machine. | Status enum; trust snapshot; processor reference. |
| `fraud_logs` | Fraud/audit signals. | Severity + rule + JSON detail. |
| `click_events` | CTA clicks. | Campaign + optional impression/user + geo cluster; unique per verified impression. |
| `advertiser_fund_requests` | Prepaid top-up requests. | Unique `MT-` reference; status enum; method `bank_transfer` / `wire` / `card` / `other` / `stripe` / `nepal_qr`; optional own `campaign_id` (migration `0012`); unique `processor_session_id`, `surcharge_micro`, `local_amount_minor` + `local_currency`, `paid_reported_at` (migration `0014`); credited only by admin review or the signed Stripe webhook. |
| `mfa_factors` | TOTP authenticators for members, advertisers and operator keys. | Unique `(subject_kind, subject_id)`; secret sealed with AES-256-GCM (`MFA_ENCRYPTION_KEY`); `confirmed_at` null = enrolment pending; `last_used_step` blocks replays; recovery codes as SHA-256 hashes (migration `0015`). |
| `operator_sessions` | Admin console sessions. | SHA-256 of the token only; `key_id`, 8-hour expiry, revocation; the role is re-read from the key list on every request (migration `0015`). |
| `notifications` | In-app inbox in place of status email. | Exactly one of `user_id` / `advertiser_id`; `read_at` null = unread; recipient + time indexes (migration `0012`). |

### Enums

`task_platform`, `task_status`, `payout_method`, `payout_status`,
`campaign_status`, `moderation_decision`, `ledger_entry_type`,
`referral_status`, `fraud_severity`, `impression_status`.

---

## 9. Security model

### 9.1 Ad leases

- Payload: `{v,lid,uid,did,aid,cid,iat,exp}`, plus `dur` (required view
  seconds) and `vid` (A/B variant) when present, serialized with a fixed field
  order. Legacy tokens without `dur` or `vid` still verify.
- The lease row stores `variant_id`, `cpi_micro` and `duration_sec` as served.
  Settlement charges the leased price (`cpi_micro`, falling back to the
  campaign's current CPI for legacy rows) and requires the leased duration,
  so a bid or duration change after prefetch cannot reprice an open lease,
  and the variant is attributed from the signed lease, not the client.
- Telemetry rejects a lease presented by another device, before the claim,
  so the lease stays usable on its own device. The device is resolved as
  prefetch resolved it: the access token's device row, or the batch's client
  `deviceId` when the session has none. One `lease_device_mismatch` warning
  per batch goes to the fraud log.
- `POST /ads/validate-leases` marks a lease stale when its campaign stopped,
  its budget ran out, or its variant was rejected or deleted.
- Token: `base64url(payload) + "." + base64url(HMAC-SHA256(secret, payload))`.
- TTL 12 hours; verification allows 120 s clock skew.
- Single use: one conditional `UPDATE ad_leases SET consumed_at = now()
  WHERE id = ? AND consumed_at IS NULL`; the database row is authoritative, so
  lease enforcement works identically with or without Redis.
- Server re-checks the token user against the authenticated user and the lease
  row before crediting.

### 9.2 User/advertiser auth

- Custom HMAC bearer token over `{sub,kind,did,exp}`; 30-day TTL for users.
- Tokens are verified with `timingSafeEqual`.
- Passwords use Argon2.
- `requireUser` / `requireAdvertiser` enforce token kind.
- Refresh tokens are persisted as SHA-256 hashes in `auth_sessions` and
  rotated in one transaction; presenting an already-rotated token fails with
  `401`. A rotated row keeps `rotated_at`: the same token presented again
  within 30 s (a client race, such as the extension and a tab refreshing at
  once) is a plain `401`, but after that it is treated as theft: every live
  session on that device (every session of the account when the token had no
  device) is revoked and `refresh_token_reuse` is logged.
  Logout revokes the session.
- Rate limits cover registration, login, refresh, prefetch,
  telemetry, task submission, payout requests, clicks, and reviewer routes.
  Responses include `Retry-After`, `x-ratelimit-limit`,
  `x-ratelimit-remaining`, and `x-ratelimit-reset`; prefetch limits are
  ad-only and never block the host AI site's own requests. Counters live in
  Redis when it is up, so every API instance shares them; keys are
  HMAC-salted (no raw address or account id in Redis), and a Redis call
  that takes over 150 ms or fails falls back to the bounded per-process
  counter rather than blocking the request.
- CORS accepts the configured web origin and `*.meantime.tech`. Outside
  production it also accepts loopback `localhost`/`127.0.0.1` origins and any
  `chrome-extension://` origin; production accepts only the extension ids
  listed in `EXTENSION_ORIGINS`.
- Email verification and password reset send mail through Nodemailer
  (`src/email.ts`). Reset tokens are stateless:
  `base64url(userId.expiresAt).base64url(HMAC)`, where the HMAC also binds a
  SHA-256 digest of the *current* password hash. Changing the password
  therefore invalidates the used link and every older one without a token
  table. Verification is constant-time, and unknown, expired and tampered
  tokens all return the same `invalid_or_expired_token`.
- A reset revokes all refresh sessions. **Gap:** access tokens already issued
  are stateless and stay valid until they expire (30 days for users); there is
  no per-user token epoch yet. The reset page says so rather than claiming
  every device is signed out.
- **Gap:** no account lockout beyond per-IP rate limits.
- Optional two-step sign-in (TOTP, RFC 6238: SHA-1, 30 s, 6 digits, ±1 step)
  for members and advertisers, in the web settings and the extension popup.
  The password step returns a 5-minute challenge token (HMAC, bound to the
  current password hash, so a password change voids it) instead of a session;
  `/auth/mfa/verify` or `/advertiser/mfa/verify` takes the code. Code checks
  are rate-limited per IP and per account (10 per 10 min), and an accepted
  step is recorded so the same code cannot be replayed. Ten single-use
  recovery codes are shown once and stored as SHA-256 hashes; using one is
  logged as `mfa_recovery_code_used`. Turning two-step on or off emails the
  account. Secrets are sealed with AES-256-GCM under `MFA_ENCRYPTION_KEY`
  (required in production; development derives one from `JWT_SECRET`).
- Lost authenticator and recovery codes: an admin resets the factor in the
  console (§9.6) after confirming who is asking; the account is emailed.

### 9.3 Ledger integrity

- Every movement is a pair of rows summing to zero.
- No mutable balance columns; balances are sums.
- Revenue split uses integer arithmetic, so rounding stays on the platform side.
- Payout requests debit the user before settlement; a failed processor
  settlement must post a compensating entry (not yet implemented).
- Reconciliation (`apps/api/src/ledger-check.ts`) asserts the whole ledger and
  every `(reference_type, reference_id)` group sum to zero, reading one
  `REPEATABLE READ`, read-only snapshot so an in-flight posting cannot look
  like drift. `pnpm db:check`, `GET /admin/ledger/reconcile` and a scheduled
  in-API job share it. The job runs a minute after boot and then every
  `LEDGER_CHECK_INTERVAL_MINUTES`; `pg_try_advisory_xact_lock` lets one
  instance run each round. An imbalance logs at `fatal`, writes a critical
  `ledger_unbalanced` fraud log (reference ids only, no member data) and
  emails `OPS_ALERT_EMAIL`, repeating daily while it lasts. The last result
  is on `/admin/overview` as `ledgerCheck`.

### 9.4 Moderation safety

- Deterministic blocked terms and URL validation run before the classifier.
- Classifier timeout is 4 s; errors and non-2xx responses return `null`.
- `null` always maps to `needs_review` with score 50 and `recommendation:flag`.
- Every attempted classifier call reports its outcome to
  `src/moderation/outage.ts`. Three failures in a row (timeout, unreachable,
  non-2xx, malformed body) mark Laya down: the API logs an error, writes a
  warning-level `moderation_unavailable` fraud log and emails
  `OPS_ALERT_EMAIL` when set (`src/moderation-alerts.ts`). While it stays down
  it reminds once a day; the first success logs the recovery. Detection is
  passive and per API instance: an outage with no submissions goes unnoticed
  until the next one. `/admin/overview` returns the state as
  `moderationService`, shown as "Laya" in the admin reserve panel. None of
  this changes an outcome: items still wait for an admin.
- No score auto-approves or auto-rejects: every campaign, variant, task, and
  insight is stored as `needs_review` with an advisory recommendation.
- `needs_review` campaigns, variants, tasks, and payouts are surfaced in
  `/admin`; the human review writes the final stored decision and a
  `fraud_logs` entry with the reviewer note.
- Task proofs must exist in object storage, be PNG/JPEG/WebP, and be at most
  5 MB before they can enter review; the image contents are still not
  interpreted by the text-only classifier.
- Advertiser logos are not seen by the classifier either. Every campaign
  create or edit (including a new or cleared logo) is re-moderated and goes
  back to draft, and `/admin/queue` returns each campaign's and variant's
  copy, link and logo so the live queue renders the real pill for the
  reviewer to check by eye.

### 9.5 Extension safety

- Content scripts are host-scoped to the five supported domains.
- Ad UI is isolated in a closed Shadow DOM.
- `:host { all: initial }` prevents host styles from leaking in.
- Only passive listeners are used for trigger detection.
- No prompt text is read; PoHI reads only trusted event counts.
- CTA links use `rel="noopener noreferrer sponsored"` and open in a new tab.
- Logos only become an `<img src>` when `isSafeLogoSrc` matches an inline
  PNG/JPEG/WebP base64 data URL. They ride inside the prefetched ad, so no
  cross-origin image is fetched from the host page; if the host's CSP still
  blocks `data:` images, the `error` handler swaps in the monogram.
- **Gap:** the extension has no login/onboarding flow; the `identity` storage
  record must be created manually for local testing.

### 9.6 Operator sign-in

- An operator key alone opens nothing but the sign-in routes. `POST
  /admin/session` takes the key plus a TOTP code from that key's
  authenticator and issues a random 8-hour token; guarded routes accept only
  `x-admin-session`. Only the token's SHA-256 is stored (`operator_sessions`),
  and the role is re-read from `ADMIN_API_KEY` / `REVIEW_API_KEY` on every
  request, so removing a key ends its sessions at once.
- **Trade-off: trust on first use.** A key with no authenticator enrols one
  at its first sign-in. Whoever holds a fresh key first therefore owns its
  second factor. Mitigations: enrolment is audit-logged
  (`operator_mfa_enrolled`) and emailed to `OPS_ALERT_EMAIL`, and a second
  enrolment is refused (409). Hand a new key over and have its owner sign in
  straight away; an unexpected enrolment email means the key leaked: remove
  it from the env and issue another.
- Recovery codes work in place of a code; each use is audit-logged and
  emailed to ops.
- Reset: an admin session (never the key's own) removes a factor with
  `POST /admin/mfa/reset`, from the console's "Authenticator reset" panel.
  The break-glass path when no admin can sign in is the server-side CLI
  `pnpm --filter @meantime/api mfa:reset`, which needs database access.
- Operators are still keys, not named accounts: the audit trail shows a key
  id, not a person. One key per person keeps that attributable.
- The web console keeps `{token, expiresAt, role, keyId}`, never the key, in
  localStorage. A stolen token is worth at most 8 hours and dies on Lock or
  key removal.

---

## 10. Privacy model

| Data | Stored? | Form |
|---|---|---|
| Prompt content | **Never** | — |
| Chat history / AI responses | **Never** | — |
| Raw IP | **Never** | — |
| IP equality signal | Yes | Salted SHA-256 hash + day. |
| Location | Coarse cluster only | e.g. `NA-EAST`, `EU-WEST`. |
| Device | Yes | User-scoped fingerprint hash; no raw browser fingerprint. |
| Ad engagement | Yes | Duration, hover ms, click, platform, placement. |
| Payout address | Yes | Normalized + display form. |
| Profile photo | Optional | 128px raster data URL in `users.avatar`, shown only to its owner (navbar, profile page). It is not reviewed, so it must stay owner-only; showing it to anyone else needs the admin logo check first. |
| Task proof | Yes | S3 object; key stored in Postgres. |

- Geo lookup runs offline in the API process against DB-IP's free Lite
  country and ASN databases (`mmdb-lib`, §5.6). No IP leaves the server; only
  the coarse cluster, the ASN number (fraud scoring) and a salted hash are
  kept. Without the files every request resolves to `XX-UNKNOWN`.
- The raw IP is resolved in memory at request time and never returned to the
  client.
- Analytics expose cluster labels and counts only.

### Retention

v0.1 has no automated deletion job. Rows are kept while the demo ledger is
reconciled: `ledger_entries` and payout rows indefinitely (accounting record),
`impressions` / `fraud_logs` / `telemetry_batches` until an operator prunes
them, signed task proofs in object storage until deleted, and every row except
the ledger belongs to a user row with `ON DELETE CASCADE`. `pnpm db:check`
asserts the ledger still sums to zero after any manual prune. A product-decided
retention window and an account-deletion flow remain open in `TASKS.md`
(PRIV-06).

### `IP_HASH_SALT` rotation

`IP_HASH_SALT` is mixed into every IP hash (`users.signup_ip_hash`,
`user_network_events.ip_hash`, referral `referred_ip_hash`). Rotating it
invalidates equality between old and new hashes: historical accounts stop
matching a referral or a shared-signup-IP sybil check, and previously recorded
network events can no longer be compared with new ones. Rotate it only with a
clean cut-over (new salt for new rows, old rows expire with their retention
window); the raw IPs cannot be re-hashed because they were never stored.

### Secret rotation

No secret has a previous-key slot: the API verifies with the one current
value, so rotating is a cut-over, not an overlap. The operator runbook is in
the docs site (`platform/deployment.md`, "Rotating secrets"). What each
rotation breaks:

| Secret | Effect of rotating |
|---|---|
| `JWT_SECRET` | Every user access token (30 days), advertiser access token (1 h) and password-reset link stops verifying. Refresh tokens are random values stored hashed, so the clients' refresh still works and issues new access tokens. |
| `LEASE_HMAC_SECRET` | Outstanding leases (up to `LEASE.TTL_SECONDS`, 12 h) fail verification and earn nothing; extensions evict them and prefetch new ones. |
| `IP_HASH_SALT` | See above: hash equality with old rows is lost. |
| `MFA_ENCRYPTION_KEY` | Every sealed authenticator secret becomes unreadable: members, advertisers and operators with two-step on cannot sign in until their factor is reset. Do not rotate it without a re-seal step; treat a leak as "reset every factor". |
| `SHIPPING_ENCRYPTION_KEY` | Sealed addresses of open merch claims can no longer be opened. Ship or reveal them first. |
| `ADMIN_API_KEY` / `REVIEW_API_KEY` | Comma lists: add the new key, hand it over, then drop the old one. No downtime. |
| `STRIPE_WEBHOOK_SECRET` | The webhook accepts any matching `v1` signature, so Stripe's roll-with-overlap works; swap the env value inside the overlap. |
| `STRIPE_SECRET_KEY`, `SMTP_PASS`, `S3_SECRET_KEY` | Provider credentials: create the new one at the provider, deploy, then revoke the old one. |

Password reset already revokes every refresh session of that user. There is no
"sign out everywhere" for a leaked `JWT_SECRET` beyond rotating it, and no
dual-key verification; adding one is a product decision (`TASKS.md`).

---

## 11. Performance and scale

| Concern | Current design | Limit / note |
|---|---|---|
| Ad injection | Local cache read + DOM mount | Target <8 ms; no network in the trigger path. |
| Extension storage | 25-ad ring buffer | ~15 KB target; `chrome.storage.local`. |
| Prefetch | Batches of 15, low-water 5 | Only while idle/startup or cache low. |
| Telemetry | 15 min alarm or 15 queued events | Max 50 events/batch; queue bounded to 200 on failure restore. |
| Compression | `deflate` if >1 KB and supported | `@fastify/compress` accepts br/gzip/deflate. |
| Pacing | 12/hour full, 13–25 throttled (every 3rd prompt), >25 cap | Protects budget without banning power users. |
| Cadence | CV over ≥15 prompts; 50-impression viewport cluster | Pure functions; history limited to 200 recent impressions. |
| API scaling | Stateless; Postgres + Redis | Prefetch does N+1 variant queries per campaign today. |
| Analytics | Aggregate SQL per campaign | Indexed on `(campaign_id, created_at)`. |
| Ledger reads | `SUM` per account | Fine at demo scale; materialized balances are a future optimisation. |
| Fraud history | Last 200 impressions / 1 hour | Older signals fall out of the window. |

---

## 12. Failure modes and fallbacks

| Failure | Behaviour |
|---|---|
| Redis down | Lease replay falls back to the `ad_leases.consumed_at` database check. |
| PostgreSQL down | Requests fail 500; no credit is issued. |
| Moderation service down/timeout | Content routes to `needs_review` with a flag recommendation; an admin decides. Three failures in a row raise a `moderation_unavailable` alert (§9.4). |
| Object storage down | Task proof upload fails; no task can be submitted. |
| API unreachable from extension | Prefetch is skipped; existing cached ads continue to serve. |
| Telemetry flush fails | Events are restored to the bounded local queue. |
| Extension service worker suspended | State is in `chrome.storage.local`; alarms wake it for flush. |
| AI DOM changes | Adapter selectors fail; no ad is injected (fails silent). |
| AI streams before the required view time | `wait_time_only` closes early and earns nothing; `persist_until_5s` keeps the ad until earned. |
| User switches tab/window | Viewport clock pauses; accrued time is preserved. |
| Duplicate telemetry event | `impressions.id` PK + `onConflictDoNothing` makes persistence idempotent; the lease is consumed once. |
| Referral self-dealing | Blocked by fingerprint/IP overlap; bonuses vest only after $5.00 of verified earnings. |

---

## 13. Deployment notes

- **Current compose** starts infrastructure only: PostgreSQL, Redis, s3mock
  (bucket created on boot), and the real Laya `laya-serve` container. API, web,
  and extension run from the host via pnpm. `--profile stub` swaps Laya for the
  offline test double on `:8080`.
- **Database migrations** live in `apps/api/drizzle` (generated and tracked).
  Run `pnpm db:migrate`; regenerate only after schema changes with
  `pnpm db:generate`.
- **Seed** creates `demo@advertiser.test` with password
  `demo-advertiser-pass-123`, $50 balance, and two active campaigns.
- **API start** requires a built `@meantime/shared` because package exports
  point at `dist/`. Turbo `build` handles ordering; `dev` depends on `^build`.
- **Web start** uses `srvx` to serve the SSR entry and static assets.
- **Extension** builds to `.output/chrome-mv3` and is loaded unpacked.
- **Reverse proxy/TLS:** `infra/Caddyfile` routes `meantime.tech`,
  `api.meantime.tech`, `docs.meantime.tech` and `admin.meantime.tech` with
  automatic certificates. The admin host serves only the console, at its
  root, from the web process (other paths redirect to the apex, `noindex`),
  and `meantime.tech/admin` redirects to it so the operator key is stored on its
  own origin.
  Run the API with `TRUST_PROXY=1` behind it. Secret management, backups and
  a real object-storage bucket are still the operator's job.
- **Docs** build with `pnpm --filter @meantime/docs build` to `apps/docs/dist`;
  `DOCS_SITE` / `DOCS_APP_URL` override canonical and app URLs for staging.
- **Modes:** build web with `VITE_APP_MODE=production` (the default for
  `vite build`), the extension with `wxt build`, and run the API with
  `APP_MODE=production` so it stops printing email links and refuses
  localhost CORS origins. `APP_MODE` defaults to development, so it must be
  set on deploy.
- **Production guard:** with `APP_MODE=production`, `loadEnv` (API start,
  `db:migrate`, `db:check`, `db:seed`) refuses a local or non-https
  `WEB_ORIGIN`, `TRUST_PROXY=0`, secrets under 32 characters, placeholder or
  shared secrets, placeholder operator keys, an empty `ADMIN_API_KEY`, and
  missing SMTP credentials. Optional gaps (Stripe half-configured or in test
  mode, no `OPS_ALERT_EMAIL`, ledger check off, no
  `SHIPPING_ENCRYPTION_KEY`, Laya off, default database credentials) are
  logged as `production:` warnings. Messages never include values.
- **Health and shutdown:** `/health` is liveness, `/health/ready` gates on
  Postgres. SIGTERM/SIGINT stop the ledger timer, drain in-flight requests
  via `app.close()`, close the pg pool and Redis, and exit 0; a 10 s timer
  forces exit 1 if a request never ends. Startup failures exit 1 so a
  supervisor restarts or alerts.
- **Proxy headers:** every Caddy host sends HSTS (no `preload`), `nosniff`,
  `Referrer-Policy`, `X-Frame-Options: DENY`, `frame-ancestors 'none'` and
  a restrictive `Permissions-Policy`, and drops `Server`. Hashed Vite and
  Astro assets are cached immutable.
- **Extension manifest:** `wxt.config.ts` builds the manifest per mode. A
  production build grants only `https://api.meantime.tech` (plus any
  `WXT_API_BASE` / `WXT_WEB_BASE` origin given at build time); localhost
  grants exist only in development builds. Production builds also ignore a
  stored API base and hide the popup's server field, so nobody can be talked
  into pointing a store install at another server.
- **Verification** is documented per service in `docs/VERIFY.md`; with the API
  running, `pnpm smoke` checks the money and auth paths end to end.

---

## 14. Known technical gaps

These are tracked as tasks in [TASKS.md](./TASKS.md).

1. Operator access is per-person keys with an `admin` or `review` role, each
   behind its own TOTP authenticator and an 8-hour session (§9.6). There are
   still no named accounts: the audit log shows a key id. First sign-in
   enrols the authenticator (trust on first use, alerted to ops).
2. No payout processor, by decision: at launch every payout is reviewed and
   sent by hand, which keeps a person between the ledger and the money.
   Requests stop at `approved`/`auditing` until an operator records the
   reference.
3. `pnpm test` runs the unit suite and the extension suite (cache, telemetry
   queue, viewport timer, hover tracker against a fake DOM);
   `pnpm test:browser` runs the real ad widget in headless Chromium.
   `scripts/smoke.mjs` (`pnpm smoke`) covers the API surface end to end.
   There is no web DOM suite; web checks and the loaded extension on real AI
   sites are still manual.
4. CSRF protection is unnecessary for the bearer-only flow today. Email
   verification and password reset are implemented; a password reset ends
   refresh sessions but cannot revoke already-issued access tokens (no token
   epoch).
5. ~~`users.signupIp` stores a raw IP.~~ Resolved: only a salted hash is stored.
6. Prefetch performs an N+1 query for variants and loads all active campaigns
   before filtering in memory.
7. Laya is a text model, so task-proof image contents are not interpreted;
   upload existence/type/size are validated, but approval always needs a human
   (`screenshot_unverified`).
10. The local `infra/laya-stub` is an offline protocol test double, not a
    classifier; production must run the real upstream image.
11. `@meantime/shared` is built output-linked, so a fresh clone must build
    before starting production artifacts (Turbo handles this).
12. Referral attribution rejects signups whose hashed IP overlaps the
    referrer's, so a successful referral cannot be exercised from a single
    machine/egress IP.
13. Card top-ups settle through Stripe Checkout; QR and bank top-ups, and
    every payout (including eSewa / Khalti), are confirmed or sent by hand.
    There is no bank-feed or wallet-statement reconciliation.

---

## 15. Verification status (2026-11-04)

**2026-12-05 rerun (two-step sign-in, operator sessions, offline GeoIP).**
Against a scratch API on a disposable Postgres, Redis and s3mock with the
Laya stub, migrations `0000`–`0015` (32 tables): `pnpm typecheck` and
`pnpm build` pass; `pnpm test` unit 96/96 (with the SMTP port and test-address checks added after) and extension 21/21;
`pnpm test:browser` 13/13; `pnpm smoke` 57/57, with the operator key signing
in through `POST /admin/session` and an authenticator code; the verification
layer passes; `pnpm db:check` is zero-sum afterwards. TOTP was exercised by
script (RFC 6238), not with a phone app, and the two-step screens were not
rechecked in a browser in this run. `pnpm geoip:update` downloaded the DB-IP
Lite country and ASN files.

External services the same day, loaded from `apps/api/.env` the way the API
starts: one email through Gmail SMTP (465, implicit TLS) was accepted; the
real Laya (`laya-serve` 0.4.21 via `infra/laya-host.sh`, both checkpoints,
CPU) passed `pnpm laya:check` 46/46 with every inference under 2.2 s; a
presigned PUT, HEAD and delete worked against s3mock on `localhost:9002`.
Production storage and the production Laya host were not reachable from here
and are still unverified.

The 2026-11-04 run below is kept for its Docker and real-Laya coverage.

The full stack was run on a Docker-capable host: compose brought up PostgreSQL
16, Redis 7, s3mock, and the pinned upstream `v0.4.21` Laya image, which loaded
both the English and multilingual checkpoints (`convaiinnovations/laya` revision
`7b928d8`, ~808 MB, plus `convaiinnovations/laya-multilingual` revision
`1720e3e`, ~678 MB). The API and web server ran from the host via pnpm.
`LAYA_MODELS=english,multilingual` with `LAYA_DEFAULT_MODEL=english` keeps both
undecided short task states and detected non-English content away from a lazy
checkpoint download; without a loaded target the first request exceeded the 4 s
budget.

Verified:

- `pnpm typecheck` and `pnpm build` pass for all workspaces, uncached.
- First-run onboarding: a fresh Chromium profile signed up in the popup, stored
  identity/device/refresh tokens, prefetched 25 ads, mounted and earned on an
  ad, stayed signed in across a popup reload, and sign-out cleared the session
  and cached ads (19/19 checks).
- Web auth: `/sign-up` → dashboard with the $1.00 pending balance, sign-out
  clears the token, and sign-in restores the session (7/7 checks).
- Device footprint: the complete MV3 bundle is 189.2 KB (94.5 KB content
  script, 74.4 KB service worker, 9.5 KB popup); no model or LLM runtime ships
  to the browser. Laya runs only on the API host.
- Auth: registration/login issue rotating refresh sessions; reuse of a rotated
  token is rejected; logout revokes it; the register and login limits return
  `429` at their bounds.
- Reviewer: queue requires the operator key; campaign approval activates it;
  repeated task approval is `409` after one credit; payout rejection refunds
  the auditing debit; the ledger remains zero-sum.
- The built extension was loaded in real Chromium (Playwright) against a
  ChatGPT-shaped fixture: the ad mounted under the newly sent prompt, survived
  a completed answer in persist mode, reached 5 s, queued telemetry, flushed
  after server acceptance, and credited 55% of the bid.
- Task proofs: a real presigned PUT was uploaded to an S3-compatible server and
  accepted; missing, non-image, and >5 MB objects were rejected; reviewer
  approval paid exactly once.
- The reviewer UI loaded at both `localhost` and `127.0.0.1` origins and
  rendered live queue rows after the loopback CORS fix.
- `pnpm db:migrate` applies all 27 tables (migrations `0000`–`0008`);
  `pnpm db:seed` inserts the demo advertiser, two active campaigns, five
  editorial insights, and three paused reward milestones; re-runs are idempotent
  and print `Seed complete (demo advertiser/campaigns, editorial insights,
  reward milestones).`
- `POST /auth/register` and `/auth/login` return tokens; `/me/balance` starts at
  the $1.00 pending welcome bonus.
- `POST /ads/prefetch` issues signed leases with pacing info.
- `POST /telemetry/batch`:
  - a 5.5 s view with valid PoHI is `verified` and credits 55% of the bid;
  - replaying the same lease is `lease_already_consumed`;
  - a tampered token is `lease_bad_signature`;
  - a 3 s view is `below_threshold`;
  - a low interaction score is `no_trusted_input`.
- The ledger stays balanced: user credit + platform revenue equals the
  advertiser debit, and replay adds nothing.
- `/me/impressions`, `/me/referrals`, `/tasks/presign`, and the payout threshold
  guard respond as expected.
- Advertiser routes (campaign create/list/variants/stats/analytics) work when
  given a signed advertiser token. `POST /ads/click` records a click.
- Advertiser auth: register/login issue a 1-hour access token plus a rotating
  refresh session; a spent refresh token and a revoked one both return `401`;
  the portal rotates on `401` and revokes on sign-out.
- `pnpm smoke` (29 passed, 1 classifier-dependent skip in the 2026-11-08 run, against the live API and real checkpoint): advertiser
  sessions and token scoping, a clean campaign through moderation, a verified
  5 s view paying 55%, referral attribution across two client networks, the
  $1.00 vesting threshold, the $0.50 referrer bonus, and the reviewer surface:
  operator-key rejection, queue buckets, the advertiser self-activation guard,
  and campaign/task/payout decisions with their reward credit and payout debit.
- `docker compose up -d` brings Postgres 16, Redis 7, s3mock, and the real
  Laya image up healthy; `pnpm db:migrate` and `pnpm db:seed` apply to the
  compose database, and `pnpm smoke` passes against it. A presigned `PUT`
  into s3mock is accepted, `HeadObject` validates it, and `/tasks/submit`
  records the proof.
- Moderation against the **real checkpoints** (`pnpm laya:check` 46/46,
  including real-model probes): `GET /health` reports
  `loaded: ["english","multilingual"]` on CPU; clean English ad copy scores 82
  and lands in `needs_review` with `recommendation:approve`; a crypto scam
  scores 10 and is flagged with `recommendation:flag`; a benign task link
  scores 93 and stays in `needs_review` with `screenshot_unverified`; a
  phishing link scores 7 and is flagged, never auto-rejected.
  Non-English probes are routed to `multilingual`, kept in `needs_review` with
  `non_english_review`, and still carry the model's fraud/phishing reason for
  the reviewer. Every ad and task inference stays under 650 ms, well inside the
  4 s budget, and a timeout still routes to `needs_review`.
- Labelled decision benchmark (`pnpm laya:bench`, 26 cases across English,
  Spanish, Chinese, Hindi, and Arabic): zero auto-approvals or auto-rejections;
  every case is `needs_review`, 11 of 12 labelled fraud/phishing items are
  flagged (92%, gate 80%), and max inference is under 1.5 s. The multilingual
  checkpoint had the worse calibration — 5 of 6 clean non-English ads scored as
  fraud — which is why non-English verdicts are advisory rather than decisive.
- Task moderation flags a suspicious link and leaves a clean link in
  `needs_review` with `screenshot_unverified`; neither is paid without an admin.
- The end-to-end earn loop on the rebuilt API: prefetch → 5.2 s verified
  telemetry event → `earnedMicro: 11000` (55% of a 20,000 µ$ bid) → balance and
  impression list.
- Hardening checks (22/22): lease replay, forged HMAC, duplicate impression,
  exhausted campaign budget, forged/duplicate/foreign clicks, concurrent payout
  requests (exactly one debit), duplicate task submissions, non-http URLs,
  foreign screenshot keys, unauthenticated advertiser routes, and a zero-sum
  ledger.

Not verified:

- A payout above the $5 threshold to a real processor (no funded account or
  processor), and referral traffic from two genuine external networks (the
  loopback source-binding test stands in for that).
- Task-proof image *contents* are still reviewed by a human, because Laya is
  text-only.
- Multilingual **precision** at production scale. The checkpoint is loaded,
  routed, and latency-tested, but its verdicts are not trusted for automatic
  decisions; the 26-case labelled set is a regression gate, not a public
  accuracy benchmark.

Two bugs found during this run were fixed: BigInt money columns now serialize
as decimal strings (the web client already types them as strings), and the
referral lookup no longer depends on `pgcrypto`.

---

## Growth surfaces (v0.2)

### Ad rotation lifecycle

`POST /ads/prefetch` issues a normal single-use lease per ad. During a long
generation the content script may request another ad after the current one has
settled, then mounts the replacement only after destroying the previous widget.
`ImpressionEvent.waitingSessionId` groups the ads from one prompt and
`rotationIndex` orders them (0 = first). Telemetry persists both fields plus the
lease's creative variant id, so rotation and A/B reporting are queryable without
new money paths. Rotation is bounded by `ROTATION` (three rotations, 180 s
session) and stops on response completion, blur, snooze, or pacing.

### Insight delivery path

`insights` stores editorial and advertiser-contributed content. Delivery goes
through `insightPreferences` → `insightDeliveries`; reads/clicks write
`interestInteractions` and update the delivery row. This path deliberately does
not touch `adLeases`, `impressions`, `ledgerEntries`, or campaign spend, so an
insight can never be billed as an ad. `POST /advertiser/insights` runs the same
policy/Laya moderation as campaigns and always stores `needs_review` with an
advisory recommendation; an operator publishes it through
`/admin/insights/:id/review`.

### Interest inference

`apps/api/src/interests.ts` scores only MeanTime insight interactions
(`insight_delivered` 1, `insight_read` 1.5, `insight_cta_click` 2.5,
`interest_dismissed` −2) with a 30-day exponential decay. Discovered interests
below 60 confidence never affect targeting. `loadTargetingInterests` combines
declared interests with high-confidence discovered ones; prefetch filters
interest-targeted campaigns against that set. No prompt or conversation content
is read.

### Referral funding and reversals

`maybeQualifyReferral` sums only `ad_revenue_share` credits and
`adjustment` entries that reference an impression. A reversed impression posts a
negative adjustment to the user and refunds the advertiser, so it nets out of
qualifying earnings. Funding requires platform margin (45/55 of qualifying
earnings) minus the referred user's starter bonuses to cover the referrer's
tiered bonus (`referralFundingCoversBonus`); the lifecycle
timestamps are persisted before the one-time bonus transfer.

### Rewards and admin review

`rewardMilestones` defines a threshold in lifetime ad earnings
(`requiredEarningsMicro`), a landed cost, an optional cash bonus and a status.
`userRewards`
stores one claim per user/milestone. For a physical reward the structured
address is sealed in `shippingSealed` (AES-256-GCM, random 96-bit IV, the claim
id as additional data so a ciphertext cannot be moved to another claim); only
the country stays in plaintext for cost estimates. `GET /admin/rewards` never
returns the address, only `hasShippingAddress`. `POST /admin/rewards/:id/shipping`
decrypts it for one operator view: audited through `logFraud`
(`admin_shipping_revealed`, no address in the log), limited to 30 reveals an
hour, sent `Cache-Control: no-store`, and hidden again by the admin deck after
60 seconds. Fulfilling or rejecting the claim nulls the sealed copy.
Claims require the milestone to be `active` and the user's lifetime
`ad_revenue_share` earnings to meet the threshold. Operators review insight contributions, reward claims, referral
funding, and impression reversals through the admin API; every decision writes an
`insightReviews` row and/or a `logFraud` audit entry. An impression reversal is a
set of compensating ledger transfers plus a status change, never a deletion.

### Advertiser intelligence

`GET /advertiser/estimate` aggregates the last seven days and returns
`eligible: false` below 20 verified views. `GET .../hourly` groups impressions by
hour. `GET .../recommendations` requires at least 50 views and returns
explanations, not black-box scores. `GET .../experiment` uses a two-proportion
z-test with a 100-view floor per side and a 90% confidence / 5-point difference
bar before naming a winner.
