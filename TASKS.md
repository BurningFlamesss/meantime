# MeanTime — Tasks and Roadmap

**Last updated:** 2026-11-08 (Phase 0 evolution audit; referral qualification tightened)  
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

## 0. Current snapshot

| Area | Status | Evidence |
|---|---|---|
| Shared contracts, schema, crypto, selectors | `[x]` | `pnpm typecheck` + `pnpm build` pass. |
| Fastify API and fraud engine | `[x]` verified | Against PostgreSQL 18: register/login, prefetch, telemetry (verified, replay, forged lease, low PoHI, below threshold), balance, impressions, referrals, tasks presign, payouts threshold, advertiser create/list/variants/stats/analytics/click. |
| TanStack Start web app | `[x]` verified | Production SSR bundle serves all routes with 200. `/sign-up`, `/sign-in`, dashboard, sign-out, and sign-in-again passed 7/7 in Chromium. Advertiser sign-up/sign-in with rotating sessions, and `/r/:code` attribution. |
| API smoke suite | `[~]` public path verified | 2026-11-25: 10/12 public checks passed against the running API + Laya stub; campaign creation now asserts `draft` + `needs_review` + advisory `approve`. The two failures are the expected operator-key gate and referral vesting blocked by it. Full reviewer path was not rerun. |
| WXT extension | `[x]` verified | `.output/chrome-mv3` builds (189.2 KB; 94.5 KB content, 74.4 KB worker, 9.5 KB popup) and was loaded in real Chromium: first-run popup sign-up, prefetch, ad injection, 5 s payment, reload persistence, and sign-out all passed 19/19. |
| Database migrations | `[x]` applied | `apps/api/drizzle/0000`–`0009`, 28 tables, applied to PostgreSQL 16 (compose) and 18. |
| Demo seed | `[x]` run | 1 advertiser + 2 active campaigns inserted; re-runs are idempotent. |
| Docker compose | `[x]` services verified | 2026-11-25: Postgres 16, Redis 7, and s3mock started on alternate host ports; API `/health` returned 200 against them. Existing schema was present. Full Laya-container smoke was not rerun. |
| Laya moderation | `[x]` advisory mapping | `node scripts/laya-check.mjs`: 36 passed, 0 failed, 1 skipped (real-model probes need `LAYA_ENDPOINT`). Every outcome is `needs_review` with an advisory `approve`/`flag`; blocked terms, fraud, phishing, unverified screenshots, and non-English verdicts flag. No Laya verdict is final. |
| Labelled moderation benchmark | `[~]` script updated | The 26-case benchmark now scores advisory `approve`/`flag` and fails on any automatic decision. Last recorded model run flagged 11/12 fraud/phishing items; rerun against real `laya-serve` is pending. |
| Automated tests | `[~]` harnesses | `pnpm test` (39/39), `pnpm smoke` (29 passed / 1 classifier-dependent skip in the 2026-11-08 run), `pnpm laya:check` (46/46), and `pnpm laya:bench` (26 cases) run against the real API, database, and classifier. No web/extension DOM suite. |
| Auth/onboarding UX | `[x]` | Web sign-up/sign-in/sign-out and first-run popup onboarding work without manual storage edits. |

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
- [x] Added bounded in-process rate limits for register/login/refresh,
      prefetch, telemetry, task submission, payouts, clicks, and reviewer
      routes; verified 429 at the register/login bounds.
- [x] Persisted refresh sessions with single-use rotation and logout
      revocation; verified reuse of a rotated token returns 401.
- [x] Added the reviewer API and a live `/admin` queue for campaigns, A/B
      variants, tasks, reader/advertiser insights, and auditing/frozen payouts.
      Every decision is written to `fraud_logs`; task approval pays once and
      payout rejection refunds.
- [x] Verified the built extension in real Chromium against a ChatGPT-shaped
      fixture: mount under the new prompt, persist after a completed answer,
      earn at 5 s, flush telemetry, and credit 55% of the bid. Fixed a race
- [x] Extension popup & Landing page simulation experience:
      - Increased `.hero-chat-demo .chat-workspace` height to 640px to eliminate the inner conversation scrollbar on prompt submission and response completion.
      - Enabled chat simulation submission for landing page visitors without requiring active session state.
      - Unified the extension popup UI across `/extension` and the browser simulation popover via `<ExtensionPopupCard />`.
      - Replaced the front view power switch with a turn-off icon + textual accordion ("Making time count" / "Taking a pause · X left" / "Turned off").
      - Added explicit indefinite "Turn off (until turned on)" option in addition to timed options to prevent user deletion/uninstallation, with clear "Turn on" resumption.
      - Implemented stackable pause durations (`5min`, `10min`, `30min`, `1hour`, `2hour`, and `custom`) with automatic re-enable upon expiration and live countdown ticker.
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
      is read from `apps/api/.env` when present, so a plain `pnpm smoke`
      exercises it.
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
- [ ] Revoke all sessions on password change (no password-change flow yet).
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
- [ ] Add secret rotation runbook (`LEASE_HMAC_SECRET`, `JWT_SECRET`, session
      invalidation steps; the `IP_HASH_SALT` procedure is documented in
      `ARCHITECTURE.md` §10).
- [ ] Consider per-IP/per-user throttles on registration.

### Correctness and money

- [x] Reconciliation job: assert every ledger transaction sums to zero (`pnpm db:check`), plus programmatic operator reconciliation probe (`GET /admin/ledger/reconcile`).
- [ ] Payout processor integration with idempotency keys and compensating
      entries on failure.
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
- [x] Store reviewer notes and timestamps. Per-reviewer accounts and a shared
      operator key's member identity remain open.
- [x] Audit log for manual decisions (`fraud_logs`).
- [ ] Document fraud-rule thresholds and tuning process.

### Extension

- [x] Add `aria-label` to icon-only controls and Escape/outside-click menu close.
- [ ] Add a focus trap for the menu.
- [x] Add a first-run explainer and permissions rationale.
- [x] Harden selector fallbacks for the two placements: "In the thinking bubble" and "Above prompt box", including Claude/Gemini/ChatGPT-specific anchors. Widget buttons are `type="button"` so they can never submit the host composer form.
- [ ] Add an options page for API base, frequency, and placement.
- [x] Add an explicit "ads paused" indicator.
- [x] Add a popup pause picker and "until browser restart" mode, matching the
      in-page menu.
- [x] Add popup quick links to the website, privacy policy, and terms.
- [ ] Add unit tests for `filterEligible`, `takeAd`, `ViewportTimer`, and
      `HoverTracker`.
- [ ] Consider Firefox MV3 support (out of scope for v0.1).

### Web

- [ ] Add error/loading states to all routes.
- [ ] Add form validation messages and disabled states.
- [ ] Add pagination or virtualisation for the transparency log.
- [ ] Add a dedicated campaign detail page.
- [ ] Add per-variant stats for the base creative (A).
- [ ] Add accessible table captions and sortable columns.
- [ ] Add a mobile nav treatment.
- [ ] Add `aria-live` for async results.

### Observability

- [x] Add structured request IDs to client errors.
- [ ] Add metrics for prefetch, telemetry acceptance, fraud flags, and payout
      verdicts.
- [ ] Add tracing across API → DB/Redis/moderation.
- [ ] Add alerting for ledger imbalance and moderation outage.
- [ ] Redact sensitive fields in logs.

### Testing

- [x] Unit tests (`pnpm test` / `scripts/test-unit.mjs`, 32 checks) for shared
      crypto, validators, cadence, trust, formatting, and extension cache dedup.
- [ ] API integration tests against a disposable Postgres.
- [x] Playwright tests for the public landing, auth, tasks, referrals, and
      payouts routes (desktop + phone), plus the extension popup/depiction
      loaded unpacked. Signed-in flows (dashboard data, advertiser studio) need
      seeded accounts and are still to add.
- [ ] Extension test harness for cache/dedup/timer logic.
- [ ] CI workflow: install, typecheck, build, test, migration check.

---

## 4. P2 — Post-launch / polish

- [ ] Real classifier integration and model evaluation harness.
- [ ] GeoIP dataset (MaxMind/DB-IP) behind `resolveGeo`.
- [ ] Config endpoint for platform selectors so DOM changes can be patched
      without an extension release.
- [ ] Advertiser billing: deposits, invoices, spend caps, receipts.
- [ ] More payout methods and jurisdiction handling.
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
| B-20 | Referral funding is a gross-margin floor, not a costled P&L; the $1.00 threshold is below the spec's $3.90 illustration and no operating-cost reserve exists. | Rewards remain thin and could become liabilities as volume grows. | Phase 5: make the threshold and cost reserve configurable, add explicit funded/payable states, and net reversals before qualification. Do not raise or pay out without a product decision. |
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
      `pnpm smoke`: attribution, $1.00 vesting, and the $0.50 bonus posted.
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
- [x] Milestones: progress from verified views, claim flow, physical rewards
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

### Remaining gaps after v0.2

- Physical reward fulfillment and unit economics are not verified; milestones
  stay `paused` until an operator activates them.
- No browser/Chrome is available in this environment, so web routes and the
  extension were built and typechecked but not visually exercised.
- No automated web or extension interaction test suite.
- Payout processor settlement and per-reviewer accounts remain out of scope.
- Task-proof image contents still require human review (Laya is text-only).
