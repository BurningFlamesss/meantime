# MeanTime — Tasks and Roadmap

**Last updated:** 2026-12-05 (widget browser test in CI, HoverTracker tests, Laya outage drill, production readiness pass, Laya outage alerts, secret rotation runbook, extension tests, exact number fields, copy buttons, studio drafts, slider steppers, analytics quick edit, funds flow, admin workspace, campaign budget caps, rewards path)  
**Status legend:** `[x]` done · `[~]` partial · `[ ]` not started · `[!]` blocked  
**Priority:** P0 = required for a testable end-to-end demo · P1 = required for
private beta · P2 = post-launch / polish

---

## 0.1 Evolution programme — Phase 0 audit (2026-11-08)

Full verified audit, gap analysis, invariant conflicts, and dependency-ordered
plan: [docs/EVOLUTION-AUDIT.md](./docs/EVOLUTION-AUDIT.md).

| Spec phase | Status | Notes |
|---|---|---|
| Phase 0 — repository audit | `[x]` | Baseline green; gaps and decisions recorded. |
| Phase 1 — ad rotation | `[ ]` | No waiting-session or replacement-lease code yet. |
| Phase 2 — daily insights | `[ ]` | No insight schema, API, UI, or fallback. |
| Phase 3 — advertiser insights | `[ ]` | No submission or dual-review pipeline. |
| Phase 4 — interests | `[ ]` | No taxonomy, declared/discovered split, or targeting. |
| Phase 5 — referral economics | `[~]` | Direct-only qualification and promo exclusion fixed; funding cost model and lifecycle states remain. |
| Phase 6 — milestones/rewards | `[ ]` | No claim, reserve, or fulfillment model. |
| Phase 7 — advertiser intelligence | `[~]` | Aggregate analytics only; no forecast, estimate, or significance. |
| Phase 8 — advertiser education | `[ ]` | No public resource centre. |
| Phase 9 — integration | `[ ]` | Follows the feature phases. |

Open product decisions before Phase 1 can land: verification duration
(per-campaign 2–15s vs fixed 5s), rotation cadence, referral threshold/funding
reserve, and insight content source. See audit §8.

---

## 0.2 Production readiness pass (2026-12-05)

| Item | Status | Notes |
|---|---|---|
| Production env guard | `[x]` | `APP_MODE=production` refuses a local/non-https `WEB_ORIGIN`, `TRUST_PROXY=0`, short/placeholder/shared secrets, placeholder operator keys, no `ADMIN_API_KEY`, no SMTP. Optional gaps log `production:` warnings. 8 unit tests. |
| Health and shutdown | `[x]` | `/health` liveness, `/health/ready` (Postgres gates, Redis reported). SIGTERM drains requests, closes pools, exits 0; startup failure exits 1. |
| Proxy hardening | `[x]` | Caddy sends HSTS, nosniff, Referrer-Policy, frame denial, Permissions-Policy; hashed assets cached immutable. `caddy validate` passes. |
| Extension store build | `[x]` | Production manifest grants only `https://api.meantime.tech`; popup server field and stored API base are dev-only. |
| Lockfile | `[x]` | `pnpm-lock.yaml` was out of sync with `apps/docs/package.json`; `pnpm install --frozen-lockfile` now passes. |
| CI workflow | `[x]` written, not yet run on GitHub | `.github/workflows/ci.yml`: frozen install, typecheck, build, manifest check, unit tests, migrate + ledger check on Postgres 16, migration drift. |
| Deployment runbook | `[x]` | `apps/docs/.../platform/deployment.md`: secrets, production checks, systemd units, health checks, shutdown, proxy. |
| Secret rotation runbook | `[x]` | "Rotating secrets" in `deployment.md`, effects table in `ARCHITECTURE.md` §10. No secret has a previous-key slot, so each rotation is a cut-over; operator keys and the Stripe webhook secret rotate without downtime. |
| Laya outage alerting | `[x]` | `src/moderation/outage.ts` (pure `stepOutage`, 3 unit tests) + `src/moderation-alerts.ts`: 3 failed calls in a row log an error, write a `moderation_unavailable` fraud log and email `OPS_ALERT_EMAIL`; daily reminder; recovery logged. Passive and per instance. `/admin/overview` `moderationService`, shown as "Laya" in the reserve panel. 2026-12-05 drill on a disposable stack with a dead `LAYA_ENDPOINT`: the third failure logged one error (none at the fourth), wrote one `moderation_unavailable` row and sent the alert over SMTP to a local sink (subject, heading, failure count and the operator-queue link present); every submission stayed `needs_review` with `laya_unavailable`. Pointing the endpoint back at the stub logged the recovery. |
| Operator two-step sign-in | `[x]` | Every operator key needs a TOTP authenticator: `POST /admin/session` takes key + code and returns an 8-hour session token (only its SHA-256 stored, `operator_sessions`); guarded routes take only `x-admin-session`. First sign-in enrols (trust on first use: audit-logged `operator_mfa_enrolled` and emailed to `OPS_ALERT_EMAIL`). Recovery codes, each use audited and emailed. Admin console "Authenticator reset" panel and `pnpm --filter @meantime/api mfa:reset` CLI. 10 codes per 10 min per key. Verified on the scratch stack 2026-12-05: enrol, sign in, replay refused, session revoked on Lock, reset by key id and by email. |
| Member and advertiser two-step sign-in | `[x]` | Optional TOTP in web settings (members, advertisers) and the extension popup's sign-in. Password step returns a 5-minute challenge bound to the password hash; `/auth/mfa/verify`, `/advertiser/mfa/verify` rate-limited per IP and per account. 10 recovery codes (SHA-256 hashes), email notice on enable/disable. Secrets sealed with `MFA_ENCRYPTION_KEY` (AES-256-GCM; required in production). Migration `0015` (`mfa_factors`, `operator_sessions`). |
| GeoIP | `[x]` | `apps/api/src/geo.ts` reads DB-IP Country Lite + ASN Lite (`mmdb-lib`) in process; no IP leaves the server and only the cluster, ASN and salted hash are kept. `pnpm geoip:update` downloads the monthly files into `apps/api/data/geoip/` (gitignored); the API reloads them every 12 h. Missing files ⇒ `XX-UNKNOWN`. CC BY 4.0, attributed on the privacy page. |
| Profile page | `[x]` 2026-12-06 | `/profile` replaces `/security` (which now redirects, for old email links). One page for the photo, display name, email with its verification state and a resend button, member-since date, payout destinations with the preferred one, shipments of merch claims, and two-step sign-in. `PATCH /me/profile` (strict zod, 30/hour) sets `displayName` and `avatar`; migration `0016` adds `users.avatar`. The photo follows the logo rules (`AD_LOGO`: PNG/JPEG/WebP data URL, ≤24 KB, 128px square, no SVG, sniffed) through the shared `encodeSquareImage`; it is owner-only, so it is not reviewed, and must pass the admin logo check before it is ever shown to others. Shipping addresses stay sealed per claim: the page shows only country, status and whether one is held. A saved address book is PRD open question 10. Verified: typecheck, build, `pnpm test`, migration and an API smoke on a throwaway Postgres; no browser pass yet. |
| Registration throttles | `[x]` existing | `auth_register` and `advertiser_register` already allow 8 attempts per 10 minutes per IP. |
| Extension tests | `[x]` | `scripts/test-extension.mjs` (21 tests) runs the real ad cache, telemetry queue, `ViewportTimer` and `HoverTracker` against a fake `chrome.storage` and DOM. `scripts/test-widget-browser.mjs` (`pnpm test:browser`, 13 tests, in CI) bundles the real `AdWidget` into headless Chromium: pause-menu keys (Enter, arrows with wrap, Home/End, Escape refocus, Tab), `aria-expanded`, outside click, snooze and close callbacks, keys passing through to the page while the menu is closed, the accessibility tree (region, button and menu names, `expanded`, the focused item, read through CDP because the shadow root is closed), and the timer earning a 2 s view only while on screen. It found and fixed two bugs: `takeAd` called `pruneAdServeHistory()` inside its own `serial()` step and deadlocked every later cache operation in the worker; `ViewportTimer` dropped the time since the last frame on blur, tab hide or scroll-out instead of settling it first. |

Decided 2026-12-05: Laya runs self-hosted in an LXC container
(`infra/laya-host.sh`, no Docker needed; point `LAYA_ENDPOINT` at it over the
private network). Real SMTP credentials are set in the deploy env. Stripe is
not configured yet, so card top-ups stay off and advertisers top up by QR or
bank transfer.

Decided 2026-12-05: payouts launch as a manual process. Every payout waits for
an admin, who checks the trust breakdown and sends it by hand (eSewa, Khalti,
bank); no processor integration before launch. The same day added two-step
sign-in (TOTP) for the admin console, required, and for members and
advertisers, optional; and an offline GeoIP lookup (DB-IP Lite) in place of
the first-octet table.

Still open before launch: Stripe keys, and a browser E2E suite for the web
app in CI (it needs a running API, web server and object store per run).
Operators are still keys with an authenticator each, not named accounts.

## 0.3 Audit fixes (2026-12-06)

A self-audit found 27 bugs and inconsistencies; all are fixed. Migration
`0017_talented_maria_hill` adds `ad_leases.variant_id`, `cpi_micro`,
`duration_sec`, `auth_sessions.rotated_at`, the open-lease, refresh-token and
impression-lease indexes, and a unique variant label per campaign.

| # | Item | Status | Notes |
|---|---|---|---|
| 1 | Variant attribution | `[x]` | The lease signs `vid` and its row stores `variant_id`; settlement attributes the variant from the lease, never the client. |
| 2 | Reversal refund amount | `[x]` | Refunds what was actually charged, read from the `advertiser_spend` ledger lines, not the campaign's current CPI. |
| 3 | Double task approval | `[x]` | Row locked `FOR UPDATE` and resolved by a conditional update; a second approval gets 409 `already_resolved` and pays nothing. |
| 4 | Extension refresh race | `[x]` | Concurrent refreshes share one in-flight request, so a rotated token no longer signs the user out. |
| 5 | Reviewer could approve paid tasks | `[x]` | Approving a task needs the admin role; a review key can only reject. |
| 6 | Card top-up credited by hand | `[x]` | Admin review of a card request returns 409 `card_credited_by_webhook`; only the Stripe webhook credits cards. |
| 7 | Payout settle and failure | `[x]` | Only `approved` payouts settle. New `POST /admin/payouts/:id/fail` refunds the debit and notifies the member (409 `payout_not_failable` otherwise). |
| 8 | Wallet number in fraud log | `[x]` | Removed from the fraud-log detail. |
| 9 | Prefetch over-reserves budget | `[x]` | Prefetch counts open leases at their own price against both budgets (`openLeaseReservations`, `fitsReservation`). |
| 10 | Duplicate variant labels | `[x]` | Unique index on `(campaign_id, label)`; a race returns a clean conflict (23505). |
| 11 | Open-payout check | `[x]` | Includes `frozen` and `approved`, so a member cannot stack requests. |
| 12 | Geo in production | `[x]` | `LOCAL_GEO_CLUSTER` never acts as a wildcard in production; warns once; production refuses `TRUST_PROXY<1`. |
| 13 | Extension sign-out | `[x]` | A session the server ends clears the same keys as sign-out: identity, cached ads, frequency history and the prompt counter. |
| 14 | Depiction totals | `[x]` | New `GET /me/impressions/summary`; the depiction page no longer sums a capped list. |
| 15 | Required view time | `[x]` | One source, `requiredViewSec`, for prefetch, widget and settlement. |
| 16 | Repricing an open lease | `[x]` | The lease row stores the price and duration; settlement uses them. |
| 17 | Reversal and bonuses | `[x]` | A reversal that drops earnings below $5.00 re-locks starter bonuses and claws back the referral (`maybeRelockStarterBonuses`, `maybeClawBackReferral`). |
| 18 | Daily spend on reversal | `[x]` | `spentToday` drops only for a view settled the same day; total spend always drops. |
| 19 | Stale variant leases | `[x]` | `validate-leases` marks a lease stale when its variant was rejected or deleted. |
| 20 | CTR inflation | `[x]` | Only clicks on earned impressions count toward CTR. |
| 21 | Double activation | `[x]` | Campaign activation is a conditional update. |
| 22 | Exhausted campaigns served | `[x]` | Prefetch skips campaigns out of total or daily budget; a daily-exhausted one returns on the next spend day. |
| 23 | Frequency cap meaning | `[x]` comment | Documented that the cap counts every shown view, verified or not. Behaviour unchanged. |
| 24 | Payout review race | `[x]` | Status is read inside the transaction with the row locked. |
| 25 | Hardening | `[x]` | Refresh-token reuse after a 30 s grace ends the device's sessions (or all, for a deviceless token) and logs `refresh_token_reuse`. Leases are bound to the presenting device (`lease_device_mismatch`, also for sessions without a device row). Rate limits shared through Redis. Production CORS takes only `EXTENSION_ORIGINS`. |
| 26 | Duration docs | `[x]` | PRD, architecture and docs agree on 2–15 s, default 5 s. |
| 27 | Payout threshold name | `[x]` | `PAYOUT_THRESHOLD_USD` renamed `PAYOUT_THRESHOLD_MICRO`, which is what it holds. |

Verified 2026-12-06: `pnpm typecheck`, `pnpm build`, `pnpm test` (97 unit,
21 extension), migration 0017 on the dev database, and a focused API smoke
(18 checks: refresh rotation, fast and late reuse, the summary endpoint,
signed `dur`, device binding with and without a device row, a rejected lease
staying usable on its own device).

Also verified 2026-12-06, against a second API on the dev database with
throwaway operator keys and their own TOTP: the full `pnpm smoke` (57/57),
and an operator pass over HTTP (41 checks):
- Reversal: refunds the advertiser exactly the charge, rolls back total and
  same-day spend, re-locks the starter bonus, and refuses a second reversal.
  The review role gets 403.
- Variants: every lease signs `vid` exactly when it carries a variant. The
  impression and lease rows record it. Withdrawing the variant turns its open
  lease stale, and settlement then refuses it (`variant_withdrawn`).
- Payouts: settle and fail return 409 before approval. A fail refunds the full
  amount and notifies the member. Neither can repeat, and a settled payout
  settles once.
- Tasks: the review role can reject but not approve. A repeat approval is a
  no-op, and two concurrent approvals pay once.
- Top-ups: a card request cannot be credited by hand (409), and a bank top-up
  cannot be credited twice.
- Fraud log: `lease_device_mismatch` rows are written without raw values.
- Limiter: the login limit is shared by two API processes on one Redis.
- The ledger stays balanced.

Not verified: a browser pass on real AI sites, a real Stripe webhook (Stripe is
not configured in dev), and the Redis limiter across separate hosts.

QR frames (2026-12-06): the light theme repainted the white frame around the
authenticator QR (`.mfa-qr`) and the Nepal top-up QR (`.funds-qr>img`) near
black, which leaves a scanner no quiet zone. Both now keep `#fff` through a
`data-color-mode="light"` rule. Checked in headless Chromium against mocked
responses: white in dark and light, and `rgb(18, 18, 18)` in light with the
two rules removed. Not checked: a real phone scan.

## 0. Current snapshot

| Area | Status | Evidence |
|---|---|---|
| Shared contracts, schema, crypto, selectors | `[x]` | `pnpm typecheck` + `pnpm build` pass. |
| Fastify API and fraud engine | `[x]` verified | Against PostgreSQL 18: register/login, prefetch, telemetry (verified, replay, forged lease, low PoHI, below threshold), balance, impressions, referrals, tasks presign, payouts threshold, advertiser create/list/variants/stats/analytics/click. |
| TanStack Start web app | `[x]` verified | Production SSR bundle serves all routes with 200. `/sign-up`, `/sign-in`, dashboard, sign-out, and sign-in-again passed 7/7 in Chromium. Advertiser sign-up/sign-in with rotating sessions, and `/r/:code` attribution. |
| API smoke suite | `[x]` verified | 2026-12-05: `pnpm smoke` 57/57 against a scratch API on a disposable Postgres, Redis and s3mock with the Laya stub and an operator key signed in with its authenticator, including the reviewer path and referral vesting; `pnpm db:check` zero-sum afterwards. |
| WXT extension | `[x]` verified | `.output/chrome-mv3` builds (189.2 KB; 94.5 KB content, 74.4 KB worker, 9.5 KB popup) and was loaded in real Chromium: first-run popup sign-up, prefetch, ad injection, 5 s payment, reload persistence, and sign-out all passed 19/19. |
| Database migrations | `[x]` applied | `apps/api/drizzle/0000`–`0015`, 32 tables, applied to a disposable scratch PostgreSQL on 2026-12-05 (earlier sets to PostgreSQL 16 compose and 18). |
| Demo seed | `[x]` run | 1 advertiser + 2 active campaigns inserted; re-runs are idempotent. |
| Docker compose | `[x]` services verified | 2026-11-25: Postgres 16, Redis 7, and s3mock started on alternate host ports; API `/health` returned 200 against them. Existing schema was present. Full Laya-container smoke was not rerun. |
| Laya moderation | `[x]` advisory mapping | `node scripts/laya-check.mjs`: 36 passed, 0 failed, 1 skipped (real-model probes need `LAYA_ENDPOINT`). Every outcome is `needs_review` with an advisory `approve`/`flag`; blocked terms, fraud, phishing, unverified screenshots, and non-English verdicts flag. No Laya verdict is final. |
| Labelled moderation benchmark | `[~]` script updated | The 26-case benchmark now scores advisory `approve`/`flag` and fails on any automatic decision. Last recorded model run flagged 11/12 fraud/phishing items; rerun against real `laya-serve` is pending. |
| Automated tests | `[~]` harnesses | `pnpm test` (unit 96/96 + extension 21/21), `pnpm test:browser` (widget 13/13), `pnpm smoke` (57/57 on 2026-12-05 against a disposable Postgres, Redis, s3mock and the Laya stub), `pnpm laya:check` (46/46), and `pnpm laya:bench` (26 cases) run against the real API, database, and classifier. The extension cache, queue, timer and hover tracker run against a fake DOM, and the widget runs in headless Chromium in CI; no browser E2E of the web app in CI. |
| Auth/onboarding UX | `[x]` | Web sign-up/sign-in/sign-out and first-run popup onboarding work without manual storage edits. 2026-12-03: redesigned auth pages, password reset by email (Nodemailer, console mode without SMTP credentials), signed-out `/extension` preview. |
| Web accessibility | `[~]` heuristic audit | 2026-12-03, Playwright against the dev server, `/`, `/sign-in`, `/sign-up`, `/forgot-password`, `/reset-password`, `/extension` at 1366 and 390 px: 0 unnamed controls, 0 unhidden SVGs, distinct titles; skip link, route focus and shortcuts behave as specified. No axe or screen-reader pass yet; signed-in pages were not audited. The extension ad pill's accessibility tree (names, roles, `expanded`, menu focus) is checked in `pnpm test:browser`; that is not a screen-reader pass either. |

---

## 1. Completed

### Phase 1 — Database schema and shared contracts

- [x] 19-table Drizzle schema with enums, indexes, and foreign keys.
- [x] Money as `bigint` micro-dollars.
- [x] zod validators for auth, prefetch, telemetry, campaigns, tasks, payouts,
      and clicks.
- [x] HMAC-SHA256 lease signing/verification on WebCrypto.
- [x] Shared constants for revenue split, viewability, pacing, cadence, trust,
      cache, telemetry, and moderation.
- [x] Platform selector configs for five AI platforms; all five (ChatGPT, Claude, Gemini, DeepSeek, Grok) are activated.
- [x] Double-entry ledger helpers.

### Phase 2 — Extension core and multi-LLM adapters

- [x] WXT MV3 background service worker.
- [x] Idle/startup prefetch with ring-buffer cache and low-water mark.
- [x] Local deduplication (expiry, per-day cap, cooldown).
- [x] Passive Enter/send-button trigger detection.
- [x] Five platform adapters registered: ChatGPT, Claude, Gemini, DeepSeek, and Grok. Grok is path-scoped to `x.com/i/grok`; DeepSeek covers `chat.deepseek.com` and its apex domain.
- [x] Closed Shadow DOM ad widget with a bottom-edge view-progress bar, CTA,
      dismiss, snooze menu, and placement options.
- [x] Cumulative viewport timer (IntersectionObserver + visibility + focus).
- [x] Configurable campaign duration (2s–15s, default 5s) with duration-based CPI pricing ($0.002/sec minimum bid).
- [x] User maximum ad duration preference (2s–15s, default 15s) in extension popup and web dashboard (`/dashboard` via `/me/settings`).
- [x] Hover retention: a close requested while the pointer is on the ad is deferred until pointer leave (capped at 60 s), in both display modes; explicit dismiss/snooze stays immediate. Transitions between internal ad elements are ignored and the hover clock keeps running, so the full hover duration is reported as a campaign metric.
- [x] Two ad placements only: `thinking_indicator` ("In the thinking bubble", a full-width flow row immediately after the user turn where the reasoning indicator renders) and `above_composer` ("Above prompt box", a zero-height overlay that never shifts the composer). Legacy saved `under_prompt` / `ai_footer` values migrate to the thinking slot.
- [x] Clean ad content hierarchy: removed the "AD · MEANTIME" branding and earned badge. The only chrome is a bottom-border view-progress bar that fills 0→100% from the viewport timer instead of taking a content row.
- [x] Cache correctness: reads ignore expired, malformed, and duplicate leases; every write normalizes the ring buffer; prefetch merges re-read the pool inside the cache serial chain so an in-flight request cannot resurrect a lease a tab just consumed; requeued leases append so a full cache cannot trim them away.
- [x] Ad-only rate-limit meter: server 429 `Retry-After` is persisted, prefetch backs off during the cooldown, and the popup shows a green→amber→red exhaustion bar for both server and local pacing limits with "AI chats are unaffected" copy.
- [x] Strict `wait_time_only` mode closing immediately on the first streamed AI reply token via thread-level container observing and 50ms polling loop.
- [x] Intentional hover tracking (500 ms gate).
- [x] PoHI keystroke/paste counters (no prompt text).
- [x] Batched telemetry queue with deflate compression.
- [x] Popup settings, cache/pending/balance stats.
- [x] First-run popup sign-up/sign-in with a random install id; stores identity
      and refreshes tokens automatically. Sign-out flushes telemetry, clears
      cached ads and frequency history, and signed-out installs never show ads.

### Phase 3 — Backend API and anti-fraud engine

- [x] Fastify bootstrap, CORS, compression, error handling, `/health`.
- [x] Environment validation.
- [x] Register/login with Argon2 and HMAC bearer tokens.
- [x] Email verification system with Nodemailer, secure token hashing, 24h expiration in `email_verifications`, and endpoints `/auth/verify-email` and `/auth/resend-verification`.
- [x] Prefetch with pacing, platform/geo targeting, budget filtering, A/B
      rotation, and lease issuance.
- [x] Bid-weighted selection without replacement, scaled by remaining daily
      budget, per-user freshness, and per-day allowance; server-side frequency
      cap/cooldown and client cache exclusions.
- [x] Variable withdrawals: any amount from the $5.00 minimum up to the
      available balance (e.g. $7.00 of $10.00), with the minimum enforced on
      the requested amount as well as the balance.
- [x] Advertiser hover metrics: total and average intentional hover time in
      analytics totals and the per-geo breakdown, plus hover rate
      (intentional hovers ÷ views, same denominator as CTR) in both the
      totals and the per-geo rows.
- [x] Every campaign appears as a draft in the advertiser portal's
      collapsible "Under review" section until an admin decides. The reviewer
      queue includes flagged campaigns and variants. Development builds keep
      the raw verdict visible for tuning.
- [x] Clearer Laya ad prompt (artifact context, concrete categories, low
      quality separated from fraud, legitimate-majority review floor, severity risk integration).
- [x] Admin decisions are final in both directions: approve a flagged draft or reject an active item (with automatic in-flight lease revocation on rejection).
- [x] In-flight lease reservation quota in prefetch preventing budget over-issuance (e.g. 750 views reserved for 750 users; unconsumed leases recycle after TTL expiration).
- [x] Extension stale lease verification (`POST /ads/validate-leases` and `evictLeases`), ensuring cached ads are verified and revoked/expired ads are evicted before display.
- [x] Telemetry batch ingestion with lease verification and single-use checks.
- [x] PoHI, viewport threshold, cadence, and pacing enforcement.
- [x] 55/45 revenue share through the ledger.
- [x] Campaign spend counters and lease consumption in one transaction.
- [x] Referral self-dealing checks and $1.00 vesting.
- [x] Composite trust score as advisory payout risk; admin approval is the final verdict.
- [x] Payout address uniqueness and frozen-state checks.
- [x] S3 presigned task-proof uploads.
- [x] Policy-first moderation with fail-safe classifier fallback.
- [x] Campaign analytics, per-geo breakdown, click tracking, A/B variant stats.

### Phase 4 — Web app

- [x] Landing page.
- [x] `/sign-up` and `/sign-in` with inline errors, token persistence, shell
      sign-out, and redirect to the dashboard.
- [x] `/verify-email` route for confirming registration tokens with resend form fallback, plus verification banner on `/dashboard`.
- [x] Dashboard with balance, threshold progress, and transparency log.
- [x] Task center with screenshot upload and history.
- [x] Referral page with link copy and stats.
- [x] Payouts page with method, destination, and threshold gating.
- [x] Advertiser portal with campaign creation, geo chips, moderation feedback,
      analytics, A/B variants, and geo table.
- [x] Advertiser register/login (`POST /advertiser/register`, `POST
      /advertiser/login`) with Argon2 and a `kind: "advertiser"` token, plus a
      portal sign-in/up gate that stores the advertiser token separately from
      the viewer token.
- [x] `/r/:code` referral landing that forwards the code to `/sign-up?ref=`
      and attributes it at registration.
- [x] Advertiser sessions: 1-hour access token plus a rotating refresh token
      (`advertiser_sessions`, migration `0003`), `POST /advertiser/refresh`
      (single-use rotation) and `POST /advertiser/logout` (revocation). The
      portal rotates on 401 and revokes on sign-out.
- [x] `scripts/smoke.mjs` (`pnpm smoke`): advertiser auth, token scoping,
      moderation, 55% payment, referral attribution and vesting, plus the
      reviewer queue and campaign/task/payout decisions.
- [x] `docs/VERIFY.md`: how to verify every service plus the money and privacy
      invariants.
- [x] Shared UI primitives and design tokens.

### Build, tooling, and docs

- [x] `pnpm install` succeeds.
- [x] `wxt prepare` generates extension types.
- [x] `pnpm typecheck` passes all four workspaces.
- [x] `pnpm build` passes all four workspaces.
- [x] Fixed API production build (`ioredis` named import).
- [x] Fixed shared package exports to point at `dist/` so production Node runs.
- [x] Added Turbo `dev` `dependsOn: ["^build"]`.
- [x] Fixed web production start with `srvx` (SSR + static).
- [x] Fixed Drizzle config to use absolute paths.
- [x] Replaced BigInt literal defaults with SQL defaults so `db:generate` works.
- [x] Generated initial migration for 17 tables.
- [x] API production bundle boots and serves `/health`.
- [x] Web production bundle serves the landing page (HTTP 200).
- [x] Wrote `PRD.md`, `ARCHITECTURE.md`, `DESIGN-SYSTEM.md`, `AGENTS.md`,
      `TASKS.md`.
- [x] Added `apps/api/.env.example`.
- [x] Integrated the real open-source Laya classifier (`laya-serve`,
      `POST /v1/systemone`) into the moderation client and Docker compose,
      pinned to upstream `v0.4.21`.
- [x] Reworked `infra/laya-stub` into an offline test double that speaks the
      same `/v1/systemone` protocol (it is not a model).
- [x] Object storage in compose. MinIO's community images are no longer
      published, so the stack uses Adobe `s3mock` (bucket created on boot), and
      presigned uploads were verified against it.
- [x] Applied migrations and seed to a real PostgreSQL 18 instance.
- [x] Fixed API 500 when serializing BigInt money columns (global string
      serializer; matches the web client's `string` types).
- [x] Replaced `pgcrypto`'s `digest()` in the referral lookup with core
      `sha256(convert_to(...))` so registration works on a stock Postgres.
- [x] Blocked advertiser self-activation of `needs_review` / rejected campaigns
      (`409 moderation_required`); preserves the fail-closed invariant.
- [x] Silenced unhandled `ioredis` error events when Redis is absent.
- [x] Verified fraud layers: forged lease → `lease_bad_signature`, lease replay
      → `lease_already_consumed`, <5s view → `below_threshold`, low PoHI →
      `no_trusted_input`.
- [x] Verified ledger is balanced after a verified view (user credit + platform
      revenue = advertiser debit) and that replay does not credit twice.
- [x] Verified moderation over Laya's real `/v1/systemone` protocol: classifier
      down → `needs_review`/`draft` + flag; clean copy → advisory approve +
      reputation adjustment; crypto/prize scams → flagged; suspicious TLD →
      `needs_review` with a `suspicious_tld` reason; blocked term → flagged
      without network. The admin always records the final decision.
- [x] Ran the real Laya `v0.4.21` server both from upstream source (Python
      3.13 venv, `torch==2.15.0+cpu`, `[serve]` extra) and from the pinned
      Docker image, with the English checkpoint (`convaiinnovations/laya`,
      revision `7b928d8`, ~808 MB) and the multilingual checkpoint
      (`convaiinnovations/laya-multilingual`, revision `1720e3e`, ~678 MB).
- [x] Preloaded `english,multilingual` in compose and `infra/laya-host.sh` so
      neither an undecided short task state nor detected non-English content
      triggers a lazy checkpoint download that would exceed the 4 s budget;
      `LAYA_DEFAULT_MODEL=english` is the faster fallback.
- [x] Verified `/health` reports `loaded: ["english","multilingual"]` on CPU and
      that ad, task, and non-English inference all stay well under the 4 s
      budget (<650 ms warm, multilingual <250 ms).
- [x] Made non-English verdicts advisory: the client reads `routing.model` and
      forces `needs_review` with `non_english_review`, because the multilingual
      checkpoint scored most clean Spanish/Chinese/Hindi/Arabic ads as fraud on
      the labelled set. Policy flags still run first.
- [x] Added `scripts/laya-bench.mjs` + `scripts/laya-bench-cases.json`
      (`pnpm laya:bench`): 26 labelled ads and task links across five languages;
      gates on zero auto-approvals/rejections, ≥80% unsafe flag recall, and the 4 s budget.
- [x] Replaced the per-offence `noul` questions with one `choice` over
      legitimate/low-quality/deceptive/fraud: against the real checkpoint the
      old questions scored **every** ad as spam (~1.0), so all campaigns were
      rejected. Clean ad copy now scores 92 and gets an advisory approve.
- [x] Switched task links to a neutral `normal`/`promo`/`phishing`/`fraud`
      choice and dropped the severity head from task risk; the previous
      `legitimate`/`spam` prompt labelled ordinary X and Chrome Web Store links
      as spam. Clean links now stay in `needs_review`; prize/phishing URLs are
      flagged for an admin.
- [x] Added `infra/laya-host.sh` so the real server can be run without Docker.
- [x] Updated `infra/laya-stub` to answer the same choice protocol with
      deterministic probabilities.
- [x] Hardening pass: payout requests are transactional under a user-row lock
      (concurrent withdrawals debit once); telemetry claims leases with one
      conditional UPDATE, inserts the impression as an idempotency gate, and
      enforces the campaign daily budget under a row lock; clicks require a
      valid HMAC lease and a verified impression owned by the caller; task
      rewards are unique per (user, post URL).
- [x] Added http(s)-only validation for campaign/task URLs, a global payout
      destination uniqueness index, and a screenshot-key ownership check.
- [x] Extension: stable document-level passive listeners across SPA nav,
      in-flight/mount/watchdog guards, pagehide flush, platform-targeted ads,
      and a bounded peek/ack telemetry queue with a flush lock and poison-batch
      handling.
- [x] 22/22 adversarial checks pass (replay, forged lease, duplicate
      impression, budget exhaustion, click forgery, concurrent payouts, task
      duplicates, URL/key validation, zero-sum ledger).
- [x] Added bounded rate limits for register/login/refresh, prefetch,
      telemetry, task submission, payouts, clicks, and reviewer routes;
      verified 429 at the register/login bounds. Since 2026-12-06 the counters
      are shared through Redis (HMAC-salted keys), with a per-process
      fallback when Redis is slow or down.
- [x] Persisted refresh sessions with single-use rotation and logout
      revocation; verified reuse of a rotated token returns 401.
- [x] Added the reviewer API and a live `/admin` queue for campaigns, A/B
      variants, tasks, reader/advertiser insights, and auditing/frozen payouts.
      Every decision is written to `fraud_logs`; task approval pays once and
      payout rejection refunds.
- [x] Verified the built extension in real Chromium against a ChatGPT-shaped
      fixture: mount under the new prompt, persist after a completed answer,
      earn at 5 s, flush telemetry, and credit 55% of the bid. Fixed a race
- [x] One ad pill everywhere (extension + web):
      - `PILL_CSS`, badge/close/pause labels, `PAUSE_OPTIONS`, and display/content
        mode copy live in `packages/shared/src/pill.ts` (`@meantime/shared/pill`).
        The extension injects the CSS into its closed shadow roots
        (`lib/pill-host.ts`); the web root route injects it globally, so the
        landing hero, `/extension`, and the depiction page render the same `mt-*`
        markup the user sees on ChatGPT, Claude, Gemini, DeepSeek, and Grok.
      - Badge "Ad" at 11px; close labelled "Close ad — no payout for this view"
        and never paid; narrow viewports (≤480px) wrap the CTA under the copy.
      - Display modes renamed in UI: "Until the ad finishes" (`persist_until_5s`)
        and "Only while thinking" (`wait_time_only`, closes on first token
        unless hovered, paid only if the threshold was met).
      - Insights mode for cold start: "Ads and insights" / "Insights only";
        insights-only skips pacing, leases, and prefetch. Insights close on the
        first output token unless hovered.
      - Per-site switches in the popup settings; `isSiteEnabled` gates mounts.
      - Removed the document-wide re-anchor `MutationObserver` from the content
        script. (The pre-existing composer-wait observer on
        `document.documentElement` is still there, capped at 15 s — worth
        scoping in a follow-up.)
      - Not yet verified on the live AI sites or as an unpacked extension.
- [x] Extension popup & Landing page simulation experience:
      - Increased `.hero-chat-demo .chat-workspace` height to 640px to eliminate the inner conversation scrollbar on prompt submission and response completion.
      - Enabled chat simulation submission for landing page visitors without requiring active session state.
      - Unified the extension popup UI across `/extension` and the browser simulation popover via `<ExtensionPopupCard />`.
      - Replaced the front view power switch with a turn-off icon + textual accordion ("Making time count" / "Taking a pause · X left" / "Turned off").
      - Added explicit indefinite "Turn off (until turned on)" option in addition to timed options to prevent user deletion/uninstallation, with clear "Turn on" resumption.
      - ~~Implemented stackable pause durations (`5min`, `10min`, `30min`, `1hour`, `2hour`, and `custom`)~~ Superseded: the web popup now uses the extension's single `PAUSE_OPTIONS` list (see "One ad pill everywhere" above); timed pauses still auto-resume with a live countdown.
      - Refined visual hierarchy, alignment, dark instrument surfaces, and eliminated header duplication in the configuration view; verified `SUPPORTED SITES` toggles for ChatGPT, Claude, Gemini, DeepSeek, and Grok.
      where a fast model's answer arriving during mount was treated as the
      baseline and rejected as `no_ai_mutation`.
- [x] Task proofs are now verified in object storage at submit time (must
      exist, be PNG/JPEG/WebP, and be ≤5 MB); verified a real presigned PUT,
      plus rejection of missing, non-image, and oversized objects.
- [x] Fixed presigned PUTs carrying an empty-payload CRC32 checksum (which
      made real uploads fail) and allowed both loopback CORS spellings.
- [x] Removed the last raw-IP column: `users.signup_ip` is now
      `signup_ip_hash` (salt + SHA-256), and the trust score and referral check
      compare hashes only.
- [x] Added `pnpm db:check` (ledger reconciliation; exits non-zero unless the
      double-entry books sum to zero) and documented it.
- [x] Prefetch now loads all A/B variants for the selected campaigns in one
      query instead of one query per campaign.
- [x] Early-answer handling: in `persist_until_5s` (the default) an AI answer
      that finishes before 5 s no longer tears the ad down early; only
      `wait_time_only` closes with the wait.
- [x] Extension popup: a one-time "How MeanTime works" explainer (what shows,
      the 5 s rule, the 55% share, prompt privacy, and why each permission is
      needed) plus an explicit "Ads paused" banner with a one-click resume that
      reflects both the enable toggle and a snooze started in the page widget.
- [x] Pause durations: 5, 10, 15, and 60 minutes, until the browser restarts,
      or until re-enabled — from both the in-page menu and the popup. The
      "until restart" sentinel (`-2`) is cleared by the service worker on
      `onStartup`/`onInstalled`, so it does not survive a browser relaunch.
- [x] `/privacy` and `/terms` web routes, linked from the landing footer, the
      signed-in shell footer, and the extension popup (which also links to the
      website and the earnings dashboard).
- [x] Docker compose actually executed: Postgres 16, Redis 7, s3mock, and the
      real `laya-serve` run healthy; migrations, seed, and `pnpm smoke`
      pass against the compose stack.
- [x] Extension apex domain match patterns: Fixed content script match pattern
      omission where `*://*.chatgpt.com/*` failed to match naked/apex domain
      `https://chatgpt.com/c/*`. Added explicit apex patterns (`*://chatgpt.com/*`,
      `*://claude.ai/*`, `*://gemini.google.com/*`, `*://grok.com/*`, `*://x.com/i/grok*`,
      `*://chat.deepseek.com/*`, etc.) to both `apps/extension/entrypoints/content.ts`
      and `apps/extension/lib/adapters/registry.ts`.
- [x] ChatGPT DOM resilience & fallback mount: Hardened selectors in `packages/shared/src/platforms.ts`
      (removed tag restrictions on `[data-message-author-role='user']` and
      `[data-message-author-role='assistant']`, expanded `sendButtonSelector` and
      `promptInputSelector`), loosened trigger detection in `content.ts`, and added
      a fallback mount to the composer container if the message turn isn't
      immediately found. Proactively refilled cache on depleted `take_ad` calls
      and popup opening.
- [x] UI port (2026-11-09): the reference dark frontend in `ui/frontend/` was
      ported wholesale into production. Web: ported stylesheets
      (`apps/web/src/styles/{app,pages,responsive,refresh,workflow}.css`) +
      experience pages (`apps/web/src/experience/`) for home, dashboard,
      insights, rewards, referrals, payouts, advertiser, advertiser analytics,
      extension, and admin, wrapped by the new dark `Layout` in `__root.tsx`.
      Utility routes with no reference counterpart were re-skinned in the same
      language: `/sign-in`/`/sign-up` (`.auth-*`), `/privacy`/`/terms`/
      `/resources` (`.doc-*`), `/tasks` (`.task-*`), `/verify-email`
      (`.verify-*`), plus the existing `.studio-auth` advertiser gate. The
      pre-port light `lib/shell.tsx`, `lib/ui.tsx`, and `lib/format.ts` were
      removed (zero importers after migration). Extension: popup rewritten to
      the reference dark design (340px `#141418` sheet, power toggle, radio
      tiles for display mode/placement, settings/overview flip, 3-decimal
      vault), ad widget restyled dark (`#15171af2`, emerald CTA, gradient
      progress laser), insight widget restyled cyan. `DESIGN-SYSTEM.md` was
      rewritten to match the ported dark system.
- [x] UI port follow-up (2026-11-09): fixed two SSR/render regressions the port
      introduced, caught by a live dev-server check (the build alone did not
      surface them).
  - Experience-page routes (`/`, `/dashboard`, `/payouts`, `/referrals`,
    `/insights`, `/rewards`, `/advertiser`, `/advertiser/analytics`, `/admin`,
    `/extension`, `/simulator`) used
    `component: () => import(...).then((m) => m.Page)`. That returns a Promise
    resolving to a *function*, which React renders as text (SSR: "Functions
    are not valid as a React child"; the page body never rendered). Switched to
    `lazyRouteComponent(() => import(...), "PageName")`, which keeps the
    code-split chunks and renders correctly in SSR and the browser.
  - Extension popup fixes found by the same review: the Payouts control is a
    `<button id="open-payouts">` but its rule targeted `.popup-balance > a`
    (unstyled UA button) — the rule now also matches `#open-payouts`; the
    placement-diagram `i`/`b`/`em` bars were XML-self-closed (`<i /><b /><em />`)
    which HTML nests (b/em never matched the child selectors) — now explicit
    empty siblings; `.placement-tiles > span` caption selector corrected to
    `> label > span`; footer buttons no longer carry the legacy `.link` class
    (cascade override); decorative radio inputs (`opacity:0`) had no keyboard
    focus indicator — added a visible `:has(input:focus-visible)` ring on the
    tile labels. Insight widget: added the missing `above_composer` absolute
    wrap rule (card overlaid the composer), added the same http/https
    `destinationUrl` guard as the ad widget, and ad-widget `destroy()` no longer
    checks a dead `id` — it removes an emptied above-composer portal by its
    `[data-above-composer-portal]` attribute. Settings-tab observations
    (1) "Open payouts" verbosity vs reference "Payouts" and (2) theme select
    in overview vs settings were verified as intentional/not defects and left.
  - Resolved gap B-21: restored a compact 9px mono uppercase "Ad" badge
    (`.mt-badge`) alongside the headline inside the widget's closed Shadow DOM
    to satisfy invariant §3.13 ("Ads are text-only and always labelled").
- [x] UI port completion (2026-11-10): every remaining reference file was
      given a production counterpart and the generated shadcn primitives were
      rewritten as typed TSX ports (36-file workflow; `pnpm typecheck` and
      `pnpm build` pass clean across the monorepo).
  - Extension: the `/extension` route's depiction now also exists inside the
    extension itself — `entrypoints/depiction/` renders the chat workspace +
    popup replica using the *real* `AdWidget`/`InsightWidget` classes (inert
    lease, no-op callbacks, so no impression is reported) with live settings
    wiring via `applyControlPatch`, balance/views from `/me/balance` +
    `/me/impressions` (fail-silent "—"), and a `chrome.storage.onChanged`
    listener so popup edits reflect. Reachable from the popup footer
    ("How it looks on a page") via `web_accessible_resources` — no new
    permissions; CSP unchanged.
  - Intentional omissions (verified against the reference tree):
    `ChargeExperience.jsx` is dead code in the reference (no importer — Home
    uses `ChatWorkspace` + `ThunderField`, and the port matches);
    `lib/viewLifecycle.js` is a demo-only `X-Demo-Token` backend flow with no
    production counterpart; `constants/testIds/home.js` is an emergent.sh
    third-party link, not ported by policy; `map-points.json` is a build-script
    input (`scripts/enrich-world-map.mjs`) — the derived `world-activity.json`
    is what the port consumes; CRA shell files (`App.js`, `App.css`, `index.js`)
    are replaced by the TanStack Start routes + `__root.tsx`; `react-router`
    navigation is replaced by TanStack Router file routes.
  - Reference money display used `mills` (1/1000 of a dollar) as a demo
    shorthand; production keeps the invariant integer micro-dollars
    (`$1 = 1_000_000`) and renders the same 3-decimal display via
    `money(micro, 3)`. No ledger semantics changed.
  - Resolved gap B-21: restored a compact 9px mono uppercase "Ad" badge
    (`.mt-badge`) alongside the headline inside the widget's closed Shadow DOM
    to satisfy invariant §3.13 ("Ads are text-only and always labelled").

---

## 2. P0 — Make the system testable end-to-end

### T-01 · Web authentication screens · done

- [x] `/sign-in` and `/sign-up` routes.
- [x] Call `POST /auth/login` / `POST /auth/register`.
- [x] Persist `accessToken` in `localStorage["mt_token"]`.
- [x] Redirect to `/dashboard` after auth.
- [x] Show signed-in state in the shell; add sign-out.
- [x] Surface API errors inline (invalid credentials, email taken).
- [x] Capture `?ref=` / `/r/:code` into signup (T-04).

**Acceptance:** met — verified 7/7 in Chromium: sign-up lands on the dashboard
with the $1.00 pending balance, sign-out clears the token, and sign-in restores
the session.

### T-02 · Extension onboarding and identity bootstrap · done

- [x] Popup signed-out state with email/password.
- [x] Generate/persist a random install id; derive a fingerprint hash without
      canvas/hardware fingerprinting.
- [x] Call `/auth/register` or `/auth/login` with `deviceId` +
      `fingerprintHash`.
- [x] Store `identity` (`userId`, `deviceId`, `accessToken`, `refreshToken`,
      `tokenExpiresAt`, `email`) in `chrome.storage.local`.
- [x] Configure the API base URL (`api_config`) from the popup, defaulting to
      `http://localhost:3001` for local setup.
- [x] Trigger prefetch immediately after sign-in and rotate refresh tokens on
      401.

**Acceptance:** met — verified 19/19 in Chromium: a fresh profile signs up in
the popup, stores identity, prefetches 25 ads, earns on a prompt, survives a
popup reload, and sign-out clears the session and cache.

### T-03 · Advertiser authentication · done

- [x] `POST /advertiser/register` and `POST /advertiser/login`.
- [x] Argon2 verification and `kind: "advertiser"` token.
- [x] Web advertiser sign-in/up form.
- [x] Persist the advertiser session separately from the viewer token
      (`localStorage["mt_advertiser_session"]`), rotate the 1-hour access token
      with the stored refresh token, and revoke the session on sign-out.
- [x] Gate `/advertiser` behind advertiser auth; a rejected token returns to
      the form.

**Acceptance:** the seeded advertiser (`demo@advertiser.test` /
`demo-advertiser-pass-123`) can sign in and list campaigns.

### T-04 · Referral landing and attribution · done

- [x] `/r/:code` route that redirects to `/sign-up?ref=<code>`.
- [x] Sign-up reads the code from the URL search params (bounded to 32 chars).
- [x] Pass `referralCode` to `/auth/register`; self-referral checks unchanged.
- [x] Show a clear "bonus vests after $1.00 verified earnings" explanation on
      the sign-up form when a code is present.

**Acceptance:** two distinct users can complete referral attribution, and the
referrer sees a pending referral in `/me/referrals`.

### T-05 · Run and validate Docker compose

- [x] Compose file defines Postgres, Redis, s3mock, and the real Laya
      `laya-serve` service with healthchecks.
- [x] Laya integration uses upstream's `POST /v1/systemone` contract.
- [x] Offline test double under `--profile stub` speaks the same contract.
- [x] `docker compose up -d` starts Postgres, Redis, s3mock, and the real
      `laya-serve` healthy (verified on a Docker-capable host).
- [x] `pnpm db:migrate` and `pnpm db:seed` succeed against the compose
      PostgreSQL 16 instance, and `pnpm smoke` passes against it.
- [x] The pinned `v0.4.21` Laya container image builds (PyTorch CPU) and serves
      both the English and multilingual checkpoints; preloading both avoids a
      lazy download for undecided task states or non-English content, and
      `pnpm laya:bench` gates the decision bands on a labelled set.
- [x] `docs/VERIFY.md` describes how to verify each service.
- [x] Object upload path verified end to end against s3mock: presigned PUT,
      HeadObject validation, and task submit.
- [x] MinIO replaced: its community images are no longer published
      (`docker.io/minio/minio` reports the repository does not exist, and
      `quay.io/minio/minio` answers 401).

**Acceptance:** from a clean machine with Docker, the documented commands bring
up infra and seed data without manual edits.

### T-06 · End-to-end smoke script · partial

- [x] `scripts/smoke.mjs` (`pnpm smoke`): registers accounts, prefetches a real
      lease, submits a real telemetry batch, and asserts the 55% payment.
- [x] Covers advertiser register/login/refresh/logout, token scoping, campaign
      creation through moderation, referral attribution and vesting.
- [x] Covers the reviewer surface: operator-key rejection, the queue buckets,
      the advertiser self-activation guard, and campaign/task/payout/insight
      decisions (including the reward credit and payout debit). `ADMIN_API_KEY`
      is read from `apps/api/.env` when present (the first key of the list),
      so a plain `pnpm smoke` exercises it.
- [x] Playwright coverage for the web flow and the extension artifacts
      (`playwright-tests/test-system.spec.ts`, run with `npx playwright test`
      against a running web build): public routes at desktop and phone widths
      with zero page errors, protected-route redirects, the auth forms, the
      built-extension manifest/HTML integrity, and the extension loaded
      unpacked in headed Chromium rendering popup.html and depiction.html.
      Found and fixed two real bugs: the port had orphaned the TanStack Start
      document shell (`__root.tsx` had no `<Scripts />`, so no client hydration
      at all in production) and auth pages wrapped `Logo` (itself a Link) in a
      second Link, nesting anchors and throwing React #418 on hydration.

**Acceptance:** met for the API surface. `pnpm smoke` reports pass/fail per
check and exits non-zero on failure; an environment limit (the register rate
limit) is reported as `SKIP`, never as a pass.

### T-07 · Privacy cleanup

- [x] Removed `users.signup_ip`; the signup IP is now stored only as a salted
      SHA-256 (`users.signup_ip_hash`, migration `0005`) used for equality
      checks. The referral overlap check and the trust score read the hash.
- [x] Redact `req.remoteAddress`, `req.remotePort`, authorization, and cookie
      values from Fastify request logs.
- [x] Added a data-retention section to `ARCHITECTURE.md` §10.
- [x] Documented `IP_HASH_SALT` rotation implications in `ARCHITECTURE.md` §10.

**Acceptance:** a database dump contains no raw IP addresses and logs contain no
raw IPs.

### T-08 · Make `pnpm dev` reliable from a fresh clone

- [x] Turbo `dev` builds shared first.
- [x] Root `postinstall` runs `wxt prepare`, so a fresh `pnpm install` generates
      the extension types with no extra step.
- [ ] Verify `pnpm dev` starts API + web without a prior manual build (needs a
      migrated database and `apps/api/.env`; not run in this pass).

**Acceptance:** clean clone → `pnpm install` → `pnpm dev` works.

---

## 3. P1 — Private beta hardening

### Security

- [x] Rate limiting on auth, prefetch, telemetry, tasks (presign + submit),
      payouts, clicks, and reviewer routes.
- [x] Persist and rotate refresh tokens; logout revokes the session.
- [~] Revoke all sessions on password change: password reset revokes every
      refresh session; there is no signed-in password-change flow yet.
- [x] Email verification shipped (register → verify → resend, enumeration-safe).
      Password reset remains open.
- [x] Verify the lease signature in `POST /ads/click` before recording a click.
- [x] Use the verified lease payload in `persist()` instead of re-parsing the
      token.
- [x] Explicit Fastify `bodyLimit` (1 MiB, enforced on decompressed bodies) and
      zod validation on every route body, including `/tasks/presign`.
- [x] All config (`IP_HASH_SALT`, `LAYA_*`, `LOG_LEVEL`) validated through the
      env schema and threaded from `AppContext` — no module-scope `process.env`
      reads that silently ignore `.env`.
- [x] Server-authoritative view duration: the signed lease's `dur` is the only
      requirement consulted at settlement; the client-reported `durationSec`
      is diagnostic only.
- [x] Payout trust score computed inside the request transaction, under the
      user row lock, matching the recorded `trustScoreAtRequest`.
- [ ] Add CSRF strategy if cookies are introduced (bearer-only today).
- [x] Secret rotation runbook: "Rotating secrets" in
      `apps/docs/.../platform/deployment.md`; effects in `ARCHITECTURE.md` §10.
      Dual-key (previous secret) verification is not built; adding it is a
      product decision.
- [x] Per-IP throttles on registration (8 per 10 minutes for members and
      advertisers). No per-user throttle: there is no user before sign-up.

### Correctness and money

- [x] Reconciliation job: assert every ledger transaction sums to zero (`pnpm db:check`), plus programmatic operator reconciliation probe (`GET /admin/ledger/reconcile`) and the scheduled in-API check (`src/ledger-check.ts`), all three sharing one snapshot query.
- [ ] Payout processor integration with idempotency keys and compensating
      entries on failure. Deferred by decision (2026-12-05): launch pays out
      by hand after admin review.
- [x] Payout state machine transitions (`requested → auditing → approved → paid`
      or `rejected/frozen`) with settlement endpoint (`POST /admin/payouts/:id/settle`),
      admin listing (`GET /admin/payouts`), and audit logging.
- [x] Campaign budget enforcement at telemetry time under a campaign row lock.
- [x] Handle campaign exhaustion (`spentTodayMicro >= dailyBudgetMicro`) by
      pausing/exhausting status.
- [x] Use `bigint`/string in prefetch `cpiMicro` (serialized as a decimal
      string; the extension never consumes it).
- [x] Campaign/variant moderation status transitions after human review.
- [x] Uniqueness/idempotency for task submissions (one live reward per post URL).

### Trust and safety

- [x] Variant moderation uses the advertiser's real reputation (age, rejected
      and approved campaign counts) — same inputs as base-campaign moderation.
- [x] Live reviewer/admin UI and API for campaigns (`needs_review` →
      active/rejected), variants, and tasks (`pending` → approved/rejected).
- [x] Payout review queue for `auditing` and `frozen` requests, with refund on
      rejection and debit-on-approval for frozen requests.
- [ ] Appeal flow for rejected tasks and frozen payouts.
- [x] Store reviewer notes and timestamps.
- [x] Operator roles: `ADMIN_API_KEY` and `REVIEW_API_KEY` take one key per
      person (comma separated). Reviewer keys moderate campaigns, variants,
      tasks and insights only (`403 admin_role_required` elsewhere, empty
      money buckets in the queue); `GET /admin/whoami` tells the web queue
      which tabs to show. Audit entries carry `actorRole` and `actorKeyId`.
- [x] Operator two-step sign-in: TOTP per key, server-side 8-hour sessions,
      recovery codes, admin reset in the console and a break-glass CLI.
- [ ] Named operator accounts (a person's name in the audit log rather than
      a key id).
- [x] Audit log for manual decisions (`fraud_logs`).
- [ ] Document fraud-rule thresholds and tuning process.

### Extension

- [x] Add `aria-label` to icon-only controls and Escape/outside-click menu close.
- [x] Keyboard menu: opening the pause menu focuses its first item; arrows,
      Home and End move between items; Escape closes and returns focus to the
      button; Tab closes it (menu-button pattern rather than a hard trap). Keys
      are handled only while focus is inside the open menu.
- [x] Add a first-run explainer and permissions rationale.
- [x] Harden selector fallbacks for the two placements: "In the thinking bubble" and "Above prompt box", including Claude/Gemini/ChatGPT-specific anchors. Widget buttons are `type="button"` so they can never submit the host composer form.
- [ ] Add an options page for frequency and placement. (The API base is
  fixed in production builds since 2026-12-05; only dev builds may change it.)
- [x] Add an explicit "ads paused" indicator.
- [x] Add a popup pause picker and "until browser restart" mode, matching the
      in-page menu.
- [x] Add popup quick links to the website, privacy policy, and terms.
- [x] Popup light mode (header sun/moon, saved in `POPUP_COLOR_MODE`, follows
      the system until chosen), available signed out. Signed-out form adds
      "Forgot password?" (opens the website's reset page), show/hide
      password, and a Caps Lock hint; the settings icon hides until signed
      in. Readability: no text under 8px, brighter greys, font-rendering
      hints (smoothing applies on macOS only). 2026-12-06.
- [x] Unit tests for `filterEligible`, `takeAd`, `ViewportTimer`,
      `HoverTracker` and the telemetry queue (`scripts/test-extension.mjs`),
      plus a headless-Chromium test of the real widget
      (`scripts/test-widget-browser.mjs`).
- [ ] Consider Firefox MV3 support (out of scope for v0.1).

### Web

- [ ] Add error/loading states to all routes.
- [ ] Add form validation messages and disabled states.
- [ ] Add pagination or virtualisation for the transparency log.
- [x] View transparency: the dashboard ledger filters Credited / Not counted
      and explains each miss; advertiser analytics show "Filtered, not
      charged" by reason. Both use `viewOutcome()` from `@meantime/shared`, so
      fraud rule names stay server-side.
- [ ] Add a dedicated campaign detail page.
- [ ] Add per-variant stats for the base creative (A).
- [ ] Add accessible table captions and sortable columns.
- [ ] Add a mobile nav treatment.
- [~] Live regions for async results: inline errors use `role="alert"` and
      notes `role="status"` (auth forms, tasks, verify-email, funds, admin
      queue, account load). No screen-reader pass yet.
- [x] Auth card shadow removed (`.auth-shell`): on the near-black page its
      80px blur banded into a visible halo, and light mode turned it into a
      grey smudge. Cards are border-only, per `DESIGN-SYSTEM.md`. 2026-12-06.
- [x] Sign-in / sign-up: the aside is a flat panel (no radial washes), its
      demo pill is the real `AdBox` (close control included) rather than a
      hand-built copy, and a member whose account loads is sent to
      `/dashboard`. A stale token is cleared by the store, so the form stays;
      forgot/reset password still open while signed in. 2026-12-06.
- [x] Light mode: `light-theme.js` also remapped colours inside hand-written
      `[data-color-mode="light"]` rules, so the light chart, map and road
      variables were inverted back to dark (black rewards road, dark radar
      tooltip, black radar grid). Declarations inside a light rule are now
      left as written. 2026-12-06.
- [x] Recharts tooltips share `chartTooltip`
      (`experience/components/chart-tooltip.ts`): themed background and
      border, tight line spacing. Used by the interest radar and the earnings
      timeline. 2026-12-06.
- [x] Merch photos (`public/rewards/tee|hoodie|stickers.webp`) are
      transparent cutouts. A local segmentation model
      (`@imgly/background-removal-node`, run offline, not a dependency)
      supplied only the alpha; every visible pixel is the original. The
      studio-shadow haze was trimmed, and enclosed see-through spots (the
      stickers' black ink) were filled back in. The drawer image no longer
      uses `mix-blend-mode: screen`, so the black garments stay visible on the
      dark sheet. Originals are kept byte-for-byte in
      `apps/web/originals/rewards/`. 2026-12-06.

### Observability

- [x] Add structured request IDs to client errors.
- [ ] Add metrics for prefetch, telemetry acceptance, fraud flags, and payout
      verdicts.
- [ ] Add tracing across API → DB/Redis/moderation.
- [x] Alert on ledger imbalance: the API reruns the reconciliation every
      `LEDGER_CHECK_INTERVAL_MINUTES` (default 60, one instance per round via a
      Postgres advisory lock, read on one snapshot). A failure logs a critical
      `ledger_unbalanced` fraud log and emails `OPS_ALERT_EMAIL`, repeating
      daily while it lasts; `/admin/overview` carries the last result.
- [x] Alert on a Laya outage: three failed classifier calls in a row log an
      error, write a `moderation_unavailable` fraud log and email
      `OPS_ALERT_EMAIL`, with a daily reminder and a logged recovery.
      Passive and per API instance; `/admin/overview` carries
      `moderationService`.
- [ ] Redact sensitive fields in logs.

### Testing

- [x] Unit tests (`scripts/test-unit.mjs`, 83 checks) for shared crypto,
      validators, cadence, trust, formatting, economics, production env
      checks and Laya outage tracking.
- [ ] API integration tests against a disposable Postgres.
- [x] Playwright tests for the public landing, auth, tasks, referrals, and
      payouts routes (desktop + phone), plus the extension popup/depiction
      loaded unpacked. Signed-in flows (dashboard data, advertiser studio) need
      seeded accounts and are still to add.
- [x] Extension test harness for cache/dedup/timer/hover logic
      (`scripts/test-extension.mjs`, 21 checks, part of `pnpm test`).
- [x] Widget browser test (`scripts/test-widget-browser.mjs`,
      `pnpm test:browser`, 13 checks): the real `AdWidget` in headless
      Chromium, keyboard menu, accessibility tree, callbacks and viewport
      timer.
- [x] CI workflow: install, typecheck, build, test, widget browser test,
  migration check (`.github/workflows/ci.yml`, 2026-12-05; not yet run on
  GitHub).

---

## 4. P2 — Post-launch / polish

- [ ] Real classifier integration and model evaluation harness.
- [x] GeoIP dataset behind `resolveGeo`: DB-IP Lite country + ASN, offline.
- [ ] Config endpoint for platform selectors so DOM changes can be patched
      without an extension release.
- [ ] Advertiser billing: invoices, spend caps, receipts, Stripe refunds
      mirrored in the ledger.
- [ ] Wallet payout APIs (eSewa / Khalti / PayPal) and jurisdiction handling.
- [ ] Brand tasks (after the first launch): brands set their own tasks, fund
      the reward in advance like a campaign, same moderation as ads, payout
      split 55% user / 45% platform. Specified in PRD §6 and the
      `earning/tasks` docs page as planned.
- [ ] Campaign scheduling and dayparting.
- [ ] Frequency-cap UI and per-user controls.
- [ ] Referral leaderboard (privacy-safe, opt-in).
- [ ] Localisation and multi-currency.
- [ ] Dark mode for the web app.
- [ ] Account deletion and data export.
- [ ] Admin analytics dashboard.
- [ ] Load testing for prefetch and telemetry.
- [ ] Improve N+1 variant queries and pre-filter campaigns in SQL.
- [ ] Materialised ledger balances if `SUM` becomes a bottleneck.

---

## 5. Known bugs / inconsistencies

| # | Issue | Impact | Suggested fix |
|---|---|---|---|
| B-01 | ~~Web has no auth screens.~~ Fixed: `/sign-up` / `/sign-in`, token persistence, shell sign-out. | — | — |
| B-02 | ~~Extension never writes `identity`.~~ Fixed: first-run popup onboarding, automatic prefetch, refresh rotation, sign-out cleanup. | — | — |
| B-03 | ~~No advertiser auth route.~~ Fixed: advertiser register/login with a
separate token kind, plus a portal sign-in gate. | — | — |
| B-04 | ~~Referral link `/r/:code` 404s.~~ Fixed: the route forwards to
`/sign-up?ref=` and registration attributes the code. | — | — |
| B-05 | ~~`POST /ads/click` parses the lease without verifying the HMAC.~~ Fixed: verifies the lease, requires a verified impression owned by the caller, and dedupes per impression. | — | — |
| B-06 | ~~`persist()` extracts the lease id by re-parsing the token.~~ Fixed: the verified `lease.lid` is passed through. | — | — |
| B-07 | ~~`users.signupIp` stores a raw IP.~~ Fixed: only a salted hash is stored (`signup_ip_hash`). | — | — |
| B-08 | ~~Advertiser could activate a `needs_review` draft.~~ Fixed: `/activate` now returns `409 moderation_required` unless moderation was `auto_approved`. | — | Covered by `pnpm smoke`; reviewer queue and `/admin` UI exist. |
| B-09 | No tests. | Regressions likely. | P1 testing. |
| B-10 | ~~`referralCodeFor` is duplicated.~~ Fixed: one implementation in `referrals.ts`. | — | — |
| B-11 | ~~Referrer lookup used `pgcrypto.digest`.~~ Fixed: uses core `sha256(convert_to(...))`. | — | — |
| B-12 | `@meantime/shared` exports build output, so a fresh production start requires a build. | Confusing failure if run directly. | Documented; keep Turbo ordering. |
| B-13 | ~~No Docker available in the authoring environment.~~ Resolved: compose ran on a Docker-capable host (Postgres, Redis, s3mock, real Laya) and the smoke suite passed. | — | — |
| B-14 | Referral attribution rejects same-IP signups (`ip_overlap_with_referrer`). | A referral cannot be exercised from a single client IP — by design. | Testable without weakening it: `pnpm smoke` binds a distinct loopback source address (`localAddress`), because the kernel otherwise always picks 127.0.0.1 as the source. |
| B-15 | Laya is text-only; task screenshots are never analysed. | Task proofs always need a human (`screenshot_unverified`); the live admin queue shows the proof key, not the image. | Add an image-capable classifier or presigned proof preview in the reviewer UI. |
| B-16 | ~~Real Laya was run from source, but the container image is still unbuilt.~~ Resolved: the pinned image builds and serves both the English and multilingual checkpoints; the compose volume is seeded from the cached checkpoints. | — | — |
| B-17 | The real checkpoint is poorly calibrated for yes/no moderation questions; the original `noul` set scored every ad as spam. Fixed with a `choice` category question (see §1). | Clean copy can still be flagged (e.g. copy that mentions earning money, or an advertiser with prior rejections), but an admin can override. | Covered by `pnpm laya:bench`; tune the advisory 85 band against a larger labelled set. |
| B-18 | The multilingual checkpoint is badly calibrated for the ad/task prompts: most clean non-English ads score as fraud. | An advisory flag would still send legitimate non-English advertisers to manual review. | Mitigated: non-English verdicts are advisory and forced to `needs_review` (`non_english_review`). A better prompt or a language-specific calibration set is still needed before trusting them. |
| B-19 | ~~Referral qualification read the spendable balance.~~ Fixed: it now sums lifetime `ad_revenue_share` ledger credits only, so promotional credits and withdrawals cannot qualify or disqualify a referral. A gross-margin floor also requires the platform's share of that spend to cover the bonus. | — | Covered by `pnpm test` (2 checks) and `pnpm smoke` referral vesting. |
| B-20 | ~~Referral funding was a gross-margin floor with a $1.00 threshold and no cost model.~~ Fixed 2026-12-04: starter bonuses and the tiered referrer bonus vest at $5.00 of the user's verified ad earnings, and `packages/shared/src/economics.ts` costs every milestone checkpoint against the platform's 45% share with a $0.50 minimum margin. | Hosting and operating costs are still outside the model (the $0.50 margin is gross). | Add an operating-cost reserve once hosting costs are known; add explicit funded/payable states. |
| B-22 | Live pill, 2026-12-03 (headless Chromium, signed out): ChatGPT, Claude and DeepSeek block headless browsers, so they were not exercised; bot detection was deliberately not bypassed. | Three of five adapters unverified live. | Re-test in a real, signed-in Chrome with the unpacked extension. |
| B-23 | Gemini: the pill mounts ~78 px off its anchor and jumps on scroll; `message-actions` matches ~85 ms after submit, so `wait_time_only` closes almost at once; hover-hold fails because `pending-request` detaches. Persist mode does earn at ~5 s, with flicker. | Gemini wait-only views rarely verify. | Scope the end signal to `model-response message-actions` (or require output / a stop button first); re-anchor on scroll. |
| B-24 | Grok (signed out): the pill sits ~52 px off; persist and hover-hold work. Behind the sign-up wall, `wait_time_only` earns, rotates, and earns again. | Possible double earning on a page with no real generation. | Require a real response node before starting the wait timer. |
| B-25 | Extension: `onPromptSubmitted` awaits `adPromise` without a bound, and `ad-cache.ts` `serial()` can deadlock when `take_ad` re-enters through `pruneAdServeHistory`. | A stuck queue silently stops ads on that tab. | Race `adPromise` against a timeout; call the unserialised prune inside `take_ad`. |
| B-26 | Dev only: client-side navigation logs "This library called use() to suspend in a previous render but did not call use() when it finished" (React 19 + TanStack Start code splitting). Seen on mouse and keyboard navigation alike, not on full loads. | Console noise in dev only: the production build (`pnpm start`) logged no console errors on the same mouse and `g`-key navigations. | Recheck after the next TanStack Start upgrade. |
| B-27 | ~~Extension sign-in said "Could not reach the MeanTime server" while the API was up.~~ Fixed 2026-12-06: a server URL outside the build's grants (`127.0.0.1:3001`, the web port) was blocked by the popup CSP before any request left, and any unmapped HTTP status reused the same text. The server field now accepts only granted origins, a stale saved URL falls back to the default, and 5xx / other statuses get their own message. A dev build with `https://api.meantime.tech` saved (granted, but not running) failed the same way, so the dev-build error now names the URL it tried and opens Server settings. | — | Verified with the unpacked dev build in headless Chromium (default, rejected and stale URLs). |
| B-28 | ~~Clicking a chart drew the browser's black focus rectangle (Recharts focuses its layer), and fields mixed outlines, 5px offsets and differing rings.~~ | — | Fixed 2026-12-06: only keyboard focus draws an outline; every text field and select uses the `#10b98166` border + `3px #10b9810f` ring and wrapped fields ring their box, in the web app, popup and depiction page. Checked by clicking every field on 15 routes and the radar in headless Chromium, dark and light. |
| B-29 | ~~Extension sign-in still said "Could not reach the MeanTime server at https://api.meantime.tech" after B-27.~~ Fixed 2026-12-06: development builds granted the live API as well as `localhost:3001`, so a live URL saved in the popup stayed valid and kept a local build pointed at a server that is not running. A development build now grants only the local API (or its `WXT_API_BASE`), so the saved live URL is ignored and replaced by `localhost:3001` on the next sign-in. | — | Verified with the unpacked dev build in headless Chromium: with the live URL saved, the popup shows `http://localhost:3001` and a made-up account gets "Email or password is incorrect." from the local API. |
| B-30 | ~~The admin console's address repeated itself: `admin.localhost:3000/admin`, `admin.meantime.tech/admin`.~~ Fixed 2026-12-06: the console is the admin host's root. A router `rewrite` (`apps/web/src/router.tsx`) reads `/` on an `admin.` host as the `/admin` route and writes it back as `/`; sections are `/?section=…`. Old `/admin` links redirect to `/` in the dev middleware and Caddy. | — | Verified on the dev server: curl for the redirects, and headless Chromium with a stubbed API for the page, the `/?section=…` links and no hydration errors. The Caddyfile was not run: Caddy is not installed here. |
| B-21 | ~~The ad widget has no visible "Ad · MeanTime" badge.~~ Fixed: restored a compact 9px mono uppercase "Ad" badge (`.mt-badge`) alongside the headline inside the widget's closed Shadow DOM. Sighted users see an unambiguous "Ad" indicator, fully satisfying invariant §3.13 without consuming an extra row. | — | Covered by Playwright E2E and extension build. |

---

## 6. Definition of done for the demo

A demo is considered working when:

- [x] `docker compose up -d` is healthy.
- [x] `pnpm db:migrate && pnpm db:seed` succeeds.
- [x] API `/health` is 200.
- [x] Web landing + dashboard render.
- [x] A user can register/sign in (web + extension), receive an ad, and earn a
      verified impression.
- [x] The dashboard shows the impression and the balance increases.
- [x] An advertiser can sign in, create a campaign, and see analytics.
- [x] A referral link lands on sign-up with the code and is attributed at
      registration (subject to the self-referral network check). Verified by
      `pnpm smoke`: attribution, the $5.00 vest, and the tiered referrer bonus
      posted.
- [x] A payout request is gated by $5.00 and returns a trust verdict.
- [x] No raw IP or prompt text is stored.
- [x] `pnpm typecheck` and `pnpm build` pass.

---

## Evolution programme (v0.2) — implemented

- [x] Ad rotation: replacement-only, three rotations / 180 s cap, fresh lease per
      rotation, `waitingSessionId` + `rotationIndex` persisted.
- [x] Daily Insights: topics, daily limit, sponsored toggle, history, read/click
      signals; no impression or billing path.
- [x] Interests: declared + discovered from insight activity only, 30-day decay,
      accept/dismiss controls, server-side targeting filter.
- [x] Referral funding: advertising-revenue-only qualification, gross-margin
      floor, lifecycle timestamps, reversal netting.
- [x] Milestones: progress from verified ad earnings (was verified views until
      2026-12-04), claim flow, physical rewards
      seeded `paused`; admin review and fulfillment.
- [x] Advertiser intelligence: honest reach estimate, hourly delivery,
      recommendations, sample-aware A/B experiment.
- [x] Advertiser education page and insight contributions with mandatory human
      review.
- [x] Admin queues for insights, rewards, referrals, milestone status, and
      impression reversal.
- [x] Migration `0008_third_ma_gnuci.sql`, seed insights/milestones, 7 new unit
      tests (39 total), web/extension builds.
- [x] Extension popup polish & landing simulator alignment:
  - Custom duration input (`15 min Apply`) spans full width cleanly.
  - Front view simplified by removing "Making time count" accordion.
  - Settings view includes technical accordion for pause durations (5m, 10m, 30m, 1h, 2h, custom) and turn-off option.
  - Quiet, instrument-grade status indicator tag (`ACTIVE`, `PAUSED · Xm`, `OFF`) without blinking dots or neon glows.
  - Front overview includes quiet status bar when paused or off for 1-click resume/reactivation.
  - Toggleable popover on landing page mounts the exact identical `ExtensionPopupCard` component and `#141418` styling from `/extension`, with outside-click / Escape dismissal and live platform synchronization.
- [x] Navbar and profile dropdown hover polish:
  - Underline UI brought tight to active links.
  - Profile and audience switcher dropdown items feature emerald-accented subtle outline on hover.
  - Hero chat simulation viewport height tuned to avoid unnecessary scrollbars.
- [x] Landing hero electric lightning (`ThunderField.tsx`):
  - Structured into a smooth, graceful V-shaped cradle using hyperbolic vertex smoothing (`yCenter = h * 0.76`, `yEdge = h * 0.20`), keeping the hero headline, paragraph, and CTA buttons completely unhampered and easy to read.
  - Eliminated artificial center pinch while maintaining a continuous traveling waveform across the entire horizontal field.
  - Enhanced electrical power and luminance: 42 strands, multi-octave harmonic micro-arcs, deeper emerald ambient bloom (blur 34-44), and crisp luminous center filaments.
  - Performance pass without visual change: six harmonics are sampled once per frame and shared across all strands via angle addition, gradient objects are cached per style, and each strand path is built once for both glow and filament strokes. Geometry matches the previous curve to <1e-10 px; a 40-frame geometry benchmark improved ~26x.

- [x] Public vs member navbar, docs site, and dev/prod modes (2026-12-03):
  - Visitor navbar: Insights, Reward path, Extension, Simulator, Docs, plus
    "For brands" / "Sign in" / "Get started" CTAs. Member navbar unchanged
    in shape; nothing renders until the stored session is checked.
  - `apps/docs`: Astro Starlight site (15 pages: start, earning,
    advertisers, platform) themed to the design system; `infra/Caddyfile`
    serves it at `docs.meantime.tech` next to the app and API subdomains.
  - `VITE_APP_MODE` / `WXT_APP_MODE` / `APP_MODE`: production hides dev
    badges, sample analytics, the example campaign, admin shortcut and
    console diagnostics; the API stops printing email links and drops
    localhost CORS. `TRUST_PROXY` added for the proxy.
  - Home hero teaser reads real milestones from `/public/rewards`.
  - UI consistency pass: impression ledger and task center moved onto
    `.panel` / `PageHeader`, referral empty state, upload label spacing,
    readable task errors, `money()` truncation, Insights read time.
  - Route pages import directly instead of `lazyRouteComponent`, removing a
    React 19 `use()` hydration error in dev; chunks are still split.

- [x] Full-width ad pill, advertiser logos, and one pill everywhere (2026-12-03):
  - Pill (`PILL_CSS`) spans its container in every placement, with a 12px
    radius and a 36px logo tile (32px at ≤480px, where the CTA drops to its
    own row).
  - Optional advertiser logo: `campaigns.logo_data_url` (migration `0010`),
    `AD_LOGO` + `sniffLogoDataUrl` / `adLogoSchema` (PNG/JPEG/WebP magic
    bytes, ≤24 KB, never SVG). The studio re-encodes uploads to a 128px square
    in the browser and the API re-checks them. Variants share the logo. An
    edit that omits the logo keeps it, `null` clears it, and every edit
    returns the campaign to review.
  - Extension tile renders the logo only when `isSafeLogoSrc` passes and falls
    back to the link monogram on a load error (host-page CSP).
  - The same `AdBox` / `PILL_CSS` now renders on the landing hero,
    `/extension`, the simulator, the campaign studio, the admin live queue
    (with the logo, so reviewers check it by eye) and the auth aside.
  - Completion shows a short toast at the chat container edge ("Ad view
    complete", "Answer arrived first", "Ad dismissed", …) instead of an
    "earned" section; the real extension only fades the pill.
  - Demo chat: the three starter prompts have pinned replies; anything else
    gets one generic reply. Picking another host only recolours the chat
    (`data-platform` skins for ChatGPT, Claude, Gemini, DeepSeek, Grok).
  - Simulator lab: 8 scripted scenarios with an expected-vs-actual run log,
    platform / campaign / variant / pill-theme pickers, a custom ad with a
    logo and view length, a response-speed slider, and reset.
  - 7 new unit tests (logo sniffing and schema, `isSafeLogoSrc`,
    `adMonogram`, pinned vs generic demo replies).

- [x] Prepaid advertiser funding, visual admin deck, sealed shipping (2026-12-04):
  - `advertiser_fund_requests` (migration `0011`): the studio's funds strip
    issues an `MT-XXXXXXXX` reference (at most 5 pending, $10–$100k, 10/hour);
    the advertiser pays outside the system; an admin approves with a bank
    receipt reference, which posts `advertiser_deposit` (`platform:cash` →
    `advertiser:{id}`) in the same transaction as the status change.
  - Spend is enforced: prefetch skips campaigns whose advertiser balance,
    less the CPI of every in-flight lease, cannot cover one more view, and
    settlement locks the advertiser row and refuses with
    `advertiser_funds_exhausted` when the balance is short.
  - `/admin` live queue is a one-sheet-per-item deck (J/K to move,
    verdict/risk bars, reserve-health strip) for campaigns, variants, tasks,
    insights, top-ups, payouts and merch claims; the connect panel spans the
    full width. Production uses it, not only the demo.
  - Merch shipping: structured address (`shippingAddressSchema`) sealed with
    AES-256-GCM (`SHIPPING_ENCRYPTION_KEY`, claim id as AAD); only the
    country stays in plain text. The admin reveal is a separate, rate-limited,
    audited (`admin_shipping_revealed`), `no-store` call that the deck hides
    again after 60 s; the sealed copy is deleted on fulfil or reject. Claims
    fail closed with `shipping_unavailable` when no key is set.
  - `FUNDING_INSTRUCTIONS` env var (literal `\n` becomes a line break) is
    shown to the advertiser with the reference.
  - Smoke suite gained fund-request checks (create, cap, approve credits the
    ledger once, reject/cancel never do).

- [x] Pay after approval, CPM pricing, in-app notifications (2026-12-04):
  - `/advertiser` "Request failed (401)": the portal loads campaigns, funds
    and insights in parallel, and each request that met an expired access
    token presented the same single-use refresh token; all but the first were
    refused and the session was cleared. Rotation is now shared in flight, a
    request that finds an already-rotated pair reuses it, and a session that
    is truly gone signs the page out instead of showing an error.
  - Pay after approval: campaigns are built and approved with no balance;
    approval sets `active` and serving still waits for funds. The studio shows
    "Approved · pay to go live" with a "Pay to go live" button, and
    `?pay=<campaignId>` opens the funds form tied to that campaign.
    `POST /advertiser/funds` takes an optional own `campaignId`
    (`advertiser_fund_requests.campaign_id`, migration `0012`).
  - Funds form: two numbered steps (amount with a typed `$` field, the
    views it buys at the campaign's CPM, then quick picks; payment method),
    a campaign chip, a "What happens next" list, and an issued-reference panel
    that says to put the `MT-` code in the payment memo. The confusing
    "Your payment reference (optional)" field is gone from the UI.
  - Pricing matches a CPM bid: presets $2.00 / $2.50 / $5.00 per 1,000
    verified views (default $2.50, i.e. $0.0025 a view, stored per view in
    `cpi_micro`), a $1.00 CPM floor for a 5 s view, and bid-weighted delivery
    explained in the studio.
  - Notifications (`notifications` table, migration `0012`): 13 kinds written
    in the same transaction as the admin decision (funds, campaign review,
    payouts, tasks, rewards); `/me/notifications` and
    `/advertiser/notifications` (+ `/read`); a navbar bell that polls every
    60 s while visible. Email stays only for verification and password reset.
  - Reward-path product photos ship with the app as `public/rewards/*.webp`
    (≤60 KB each) instead of loading from a remote image host.
  - Removed the "Sample creative console · dev mode" label from the studio.
  - `/admin/queue` no longer joins `campaigns` twice.
  - Studio header actions wrap at narrow widths.
  - Smoke suite: notification and campaign-linked fund checks (48 checks).
- [x] Pause controls and docs on the web dev server (2026-12-04):
  - Advertisers pause and resume an approved campaign from the studio
    (`POST /advertiser/campaigns/:id/pause` / `/resume`, 409 `invalid_status`
    otherwise). Budget, bid, creatives and review status are kept; resuming
    needs no new review.
  - Settlement refuses a view whose campaign is no longer `active` or
    `exhausted` (`campaign_not_running`), so a paused or pulled campaign is
    not charged for an ad that was already on screen, and a late view can no
    longer flip a paused campaign back to `active`.
  - The extension popup front and the web demo popup show the pause options
    (5 / 10 / 15 min, 1 h, until browser restart, until turned back on), the
    time left, and a one-click resume.
  - `pnpm dev` serves the docs at `localhost:3000/docs` (`apps/web/docs-dev.ts`
    runs `astro build` with `DOCS_BASE=/docs`, serves the output, rebuilds on
    save and reloads open tabs). The standalone docs server stays on :3002.

- [x] Reward pricing and the brand-tasks docs (2026-12-04):
  - `packages/shared/src/economics.ts` models the starter cost: $0.50 welcome,
    $0.50 to a referred user, and the referrer's tiered bonus ($0.50 / $0.40 /
    $0.30, then $0.20), costed at the $0.50 first tier. All of it vests once
    the new user has earned $5.00 from verified ads; a payout request no longer
    unlocks pending bonuses.
  - At $5.00 earned the advertiser has spent ~$9.09 and the platform keeps
    ~$4.09 (45% of spend, not of the user's share). Every milestone checkpoint
    must keep at least $0.50 after starter bonuses and the rewards so far.
  - Milestones are now thresholds of ad earnings (migration 0013,
    `required_earnings_micro`): stickers $5 (cost $1), T-shirt $25 (cost $15),
    hoodie $75 (cost $42). Margins $1.59 / $2.95 / $1.86. A $50 hoodie would
    need a landed cost of at most $22.91. Tasks and bonuses don't count.
  - `GET /admin/milestones`, `POST /admin/milestones/:id/pricing`, and the
    status route refuse a loss-making live plan with 409
    `milestone_unprofitable`. `pnpm db:seed` reprices rows still at 0.
  - Docs: rewards page rewritten with the maths; new Tasks page, including
    planned brand-set tasks paid 55% to the user / 45% to the platform.
  - Smoke: tiered referral, the $5 vest, and the milestone margin guard.
  - Dashboard ring labels round to whole percent (they overflowed with
    values such as 14.2857%).

- [x] Card and Nepal payment rails (2026-12-04):
  - Card top-ups through Stripe Checkout (`POST /advertiser/funds/checkout`),
    REST over `fetch`, no SDK. Only the signed `POST /webhooks/stripe` credits
    the balance (`approveFundRequest`, idempotent); the success redirect does
    not. Expired or failed sessions cancel the request; stale ones are swept;
    amount/currency mismatches and unmatched paid sessions are logged
    critical. Optional card fee (`STRIPE_FEE_BPS` / `STRIPE_FEE_FIXED_CENTS`)
    is a separate checkout line and is never credited. Open card checkouts
    are kept out of the admin queue.
  - Nepal QR top-ups: a static eSewa / Khalti / Fonepay QR
    (`NEPAL_QR_IMAGE_URL`, file in `apps/web/public/funding/`) with the rupee
    amount fixed at `NPR_PER_USD` when the request opens. The advertiser marks
    it paid with the wallet transaction id (`POST /advertiser/funds/:id/paid`);
    an admin confirms against the wallet statement. No merchant account.
  - eSewa and Khalti payout destinations keyed by the 10-digit mobile number
    (`normalizeNepalWalletId`, uniqueness as for other wallets). Payouts debit
    USD; the admin queue shows the rupee amount to send.
  - Each rail appears only when its env is set (`GET /advertiser/funds`
    `rails`). Migration `0014`: new enum values, `processor_session_id`
    (unique), `surcharge_micro`, `local_amount_minor`, `local_currency`,
    `paid_reported_at`.
  - Fixed on the way: a bank-account withdrawal sent an empty address and was
    always refused; payout history labelled every request with the user's
    current preferred method instead of the destination it was paid to;
    the API's error handler is now set before any route, because the webhook's
    raw-body scope (`await app.register`) built earlier routes with Fastify's
    default handler and a zod validation error came back as 500, not 400.

- Light mode, type and admin host (2026-12-05):
  - Light mode for the web app: a sun/moon toggle in every navbar, stored
    choice or the system setting, no flash on load. The palette is generated
    at build time by `apps/web/light-theme.js` (PostCSS, OKLCH remap of every
    literal colour); charts, maps and the hero canvas use CSS variables or
    their own light palette. Web pill previews follow the site mode.
  - Type: body 15px (was 14px), every stylesheet size raised about one pixel
    (nothing under 8.5px), Tailwind `xs`/`sm`/`base` raised to 13/15/16px;
    Inter's optical-size axis and grayscale antialiasing in dark mode.
  - Removed filler copy: the landing page's "Interactive preview", "01 — 03"
    section index and closing tagline, and the footer's extra note.
  - The profile menu no longer links to the admin console.
  - `admin.meantime.tech`: Caddy serves only `/admin` from the web process
    there, redirects `meantime.tech/admin` to it, and marks it `noindex`; the
    console has a slim shell, and `api.ts` maps the admin host to
    `api.meantime.tech`. `VITE_ADMIN_URL` / `VITE_SITE_URL` added.
  - Local admin host: the web dev server serves the console on
    `admin.localhost:3000` (`apps/web/admin-host-dev.ts`), redirecting
    `localhost:3000/admin` there and other admin-host pages back; the console
    brand links to the site host, worked out in the browser.

- Input convenience round (2026-12-05):
  - Typed exact values: `NumberField` (`components/NumberField.tsx`) reads
    "$1,250" or "12.5", commits on Enter or blur, clamps and rounds, and
    Escape reverts. The bid (studio, landing page, analytics), the studio
    daily cap and the analytics caps get a box after the + button
    (`RangeStepper exact`); the studio total cap is a
    `NumberField` whose − / + move by one day's cap. Shift with − / + or
    ↑ / ↓ moves ten steps. Steps follow a grid from the field's `anchor`
    (the slider's start, or 0 for the total cap), so $700 + $100 is $800,
    not the $701 a grid from the $1 floor gave. The daily cap figure shows
    thousands separators ("$1,500").
  - Copy buttons (`components/CopyButton.tsx`) on the funds `MT-` reference,
    the deck's fund and payer references and payout destinations. None on
    the audited merch address reveal.
  - Studio draft (`lib/studio-draft.ts`): an unsaved new campaign is kept in
    `localStorage` for 30 days and restored with a Discard action. Switching
    campaigns, starting a new one and signing out ask before dropping edits.
    Leaving the page with unsaved edits to a saved campaign is confirmed
    (router blocker + beforeunload). Signing out clears the draft.
  - Analytics remembers the last campaign viewed (`mt_analytics_campaign`)
    unless `?campaign=` names one.

- Feedback round: sliders, analytics, funds, console, studio, rewards (2026-12-05):
  - Every range slider (studio bid and view length, landing-page bid,
    simulator duration and response speed) is a `RangeStepper`
    (`components/RangeStepper.tsx`): − and + buttons step by the slider's
    step, hold to repeat, clamp to the range, and keep the keyboard behaviour
    of the native input.
  - Analytics quick edit: pause or resume the selected campaign and change
    its bid, daily limit and total limit in place
    (`PATCH /advertiser/campaigns/:id/settings`, no re-review). **Edit
    creatives** deep-links to the studio with `?campaign=<id>` preselected.
  - Funds: the form is four steps (Amount, How to pay, Pay, Status), each
    rail says what it asks and how long the credit takes, and every request
    has a status timeline. A rejected or cancelled request shows its reason
    (`GET /advertiser/funds` returns `reason`; the notification carries the
    reviewer's note). The admin fund card has a statement checklist and a
    "Credit $X to {company}" button; rejecting a top-up needs a note, in the
    console and in the API (400 `reason_required`).
  - Admin workspace: the console is a third workspace with section links
    (Queue, Funds, Payouts, Campaigns, Tasks, Insights, Merch; review keys
    see the four content sections), a session countdown, **Lock** and a link
    back to the site. Entering a key opens an 8-hour operator session
    (`lib/operator-session.ts`); a 401 ends it, a 403 does not. While it is
    open the site's workspace menu offers **Admin console** (an **Admin**
    nav link below 850 px), driven by the expiry-only `mt_operator_until`
    cookie, or locally by the dev server's `/__operator-flag`.
  - Studio: add and remove A/B variants up to three creatives, a daily cap
    plus an optional total cap, and a weekly forecast shown as a range of
    verified views with the assumptions spelled out (it replaced the single
    "$10 buys 70,000 views" figure, which read as a promise). The high end
    is daily cap × 7 (limited by the remaining total cap) at the bid; the low
    end is a quarter of that (`FORECAST_LOW_SHARE`). Removing a variant
    (`DELETE /advertiser/campaigns/:id/variants/:variantId`) takes effect on
    a live campaign without review; its past views stay in analytics. The
    total cap reuses the existing `total_budget_micro` column, so there is no
    migration. The studio's sub-650 px `.targeting-dock` rule in
    `studio.css` overrides `responsive.css` and could be folded into it.
  - Rewards read as free gifts: nothing is deducted from the balance, and
    the dotted path fills green up to a "You are here" marker.

### Remaining gaps after v0.2

- Physical reward fulfillment is not verified; milestones stay `paused` until
  an operator activates them through the admin API. There is no admin UI for
  milestone pricing or status yet.
- Web routes are now screenshot-audited with headless Chromium at 1440 and
  390 px (dev and production builds); the extension still has not been loaded
  in Chrome.
- `infra/Caddyfile` has not been validated with a Caddy binary, including the
  new `admin.meantime.tech` block.
- Light mode is generated, not hand-tuned per page: check new pages in both
  modes, and keep TSX colours on the CSS variables (DESIGN-SYSTEM.md §2.6).
- No automated web or extension interaction test suite.
- Payout processor settlement stays out of scope (manual payouts at launch).
  Operators sign in with key + authenticator, but have no names.
- Task-proof image contents still require human review (Laya is text-only).
- Advertiser logos are not seen by Laya; an admin checks each one in the live
  queue preview.
- Card top-ups settle through Stripe, but QR and bank top-ups are credited by
  hand: there is no bank feed or wallet-statement matching of `MT-`
  references, and `NPR_PER_USD` is a static rate the operator updates. Stripe
  does not onboard Nepal-registered businesses; the card rail needs an entity
  in a supported country. Refunds go through the Stripe dashboard and are not
  mirrored in the ledger.
- A personal eSewa / Khalti QR used to take business payments may breach the
  wallet's terms; use a merchant or Fonepay business QR once registered.
- eSewa / Khalti payouts are sent by hand in rupees; there is no wallet payout
  API integration.
- Operator sessions are server-side since 2026-12-05: an 8-hour token from
  key + TOTP, revocable, and the console keeps only that token (never the
  key) in the admin origin's localStorage. Any script running on that origin
  can still read the token, worth at most 8 hours. The keys themselves never
  expire; key rotation is in the "Rotating secrets" runbook.
- Operator authenticators are trust on first use: whoever signs in first with
  a fresh key enrols its authenticator. The enrolment is audited and emailed
  to `OPS_ALERT_EMAIL`; an unexpected one means the key leaked.
- Rotating `MFA_ENCRYPTION_KEY` makes every sealed authenticator secret
  unreadable; there is no re-seal step, so it means resetting every factor.
- The local `/__operator-flag` is one flag per dev server, shared by every
  browser that reaches it; it holds an expiry time only, never a key.
- The admin section list is defined twice (`Layout.tsx` and
  `AdminLiveQueue.tsx`); keep them in step or move it to one module.
- A lease issued while the balance covered it can still fail settlement if the
  advertiser ran dry in between (`advertiser_funds_exhausted`); the user is
  not paid for that view. Accepted over over-spending a prepaid balance.
- `SHIPPING_ENCRYPTION_KEY` has no rotation tooling: changing it makes open
  claims' addresses unreadable, so drain pending merch claims first.
- Notifications are polled (60 s), not pushed, and there is no email fallback
  for status changes: someone who never opens the app will not see that a
  campaign was approved or a payout paid. There is no retention job for old
  notifications yet.
- The admin overview's "Advertiser prepaid" can be negative on databases with
  advertisers that spent before prepaid enforcement (seed / smoke data); there
  is no tool to write that legacy overdraft off.
