# MeanTime — Evolution Audit and Implementation Plan

**Phase:** 0 (repository audit) + one P0 financial safety fix
**Date:** 2026-11-08
**Scope:** The 25-section product evolution specification (rotation, insights,
advertiser contributions, interests, referral economics, milestones, advertiser
intelligence, education).
**Method:** Read `AGENTS.md`, `PRD.md`, `ARCHITECTURE.md`, `DESIGN-SYSTEM.md`,
`TASKS.md`, `DESIGN-VISION.md`, the shared schema/types/constants, the API
routes and ledger, the extension controller/cache, the web routes, and the
verification scripts; then ran the baseline and the real API smoke suite.

---

## 1. Verified baseline

Run on 2026-11-08 from the repository root. Exit statuses were captured, not
Phase 0 baseline (before the v0.2 programme), inferred from log tails.

| Check | Result | Evidence |
|---|---|---|
| `pnpm build` | **Pass** | 4/4 workspaces built. |
| `pnpm typecheck` | **Pass** | 5/5 tasks (shared build + 4 typechecks). |
| `pnpm test` | **Pass** | 32/32 checks. Includes two new referral-funding checks. |
| `pnpm db:migrate` | **Pass** | Migrations applied against the local Postgres 17 container. |
| `pnpm db:seed` | **Pass** | Idempotent; demo data already present. |
| `pnpm db:check` | **Pass** | Ledger is zero-sum across all accounts and per transaction. |
| `pnpm smoke` | **Pass with 1 skip** | 29 passed, 0 failed, 1 skipped. The skip is the borderline-creative reviewer case: the classifier returned `auto_rejected`, so the fixture never entered the queue. It is not counted as a pass. |
| Docker | **Available** | Laya (`:8000`) and the offline stub were already healthy; Postgres, Redis, and s3mock were started for this audit. |
| Web/extension automated tests | **Not present** | `TASKS.md` describes these as manual; no Playwright or DOM harness exists. |

**Caveat:** `scripts/test-unit.mjs` imports built output. It does not exercise a
database. Referral qualification below was additionally verified by the smoke
suite against the real API and Postgres.

---

## 2. What already exists (verified inventory)

| Domain | Status | What is actually implemented |
|---|---|---|
| Shared contracts | **Implemented** | Strict TypeScript, zod validators, HMAC lease crypto, platform selectors, constants, `PrefetchedAd`/telemetry/analytics types. |
| Database | **Implemented** | At Phase 0: Drizzle schema with **19 tables** and **8 SQL migrations** (`0000`–`0007`); now **27 tables** and **9 migrations** (`0000`–`0008`) after v0.2. Money is `bigint` micro-dollars. |
| Auth | **Implemented** | Argon2 passwords, HMAC bearer access tokens, persisted rotating refresh sessions for users and advertisers, email verification, scoped `requireUser`/`requireAdvertiser`. |
| Ad delivery | **Implemented** | Idle/low-water prefetch, weighted selection without replacement, budget/freshness/frequency filters, A/B variant rotation, HMAC single-use 12-hour leases, 25-ad bounded cache. |
| Impression adjudication | **Implemented** | Lease HMAC + user/campaign binding, atomic single-use claim, PoHI, viewport threshold, cadence, campaign budget lock, client-UUID idempotency, 55/45 ledger postings. |
| Ledger | **Implemented** | Double-entry transfers, derived balances, zero-sum reconciliation. Account set includes `platform:float`, `platform:revenue`, `platform:promo_liability`. |
| Referrals | **Partial — one defect fixed** | Deterministic code, `/r/:code`, self-referral IP/device blocks, $0.50 bonus. Qualification used spendable balance; fixed in this pass to ledger `ad_revenue_share` only, with a gross-margin floor. |
| Moderation | **Implemented** | Deterministic policy-first checks, real Laya `choice` prompts, 4s timeout, fail-closed `needs_review`, reputation adjustment, human review queue for campaigns/variants/tasks/payouts, audit rows. |
| Extension UX | **Implemented** | Five host-scoped adapters, passive triggers, closed Shadow DOM, two placements, viewport/focus/visibility timer, hover hold, pause/snooze, batched deflate telemetry, first-run auth. |
| Web app | **Implemented** | Landing, auth, dashboard/transparency log, tasks, referrals, payouts, advertiser portal, reviewer console, privacy/terms, email verification. |
| Advertiser analytics | **Partial** | Totals, completion, hover metrics, CTR, per-geo breakdown, A/B variant stats. No confidence intervals, hourly grid, forecast, estimator, or recommendations. |
| Education / resources | **Missing** | No public `/advertisers/resources` route or guides. |
| Insights | **Missing** | No tables, types, routes, UI, or extension fallback. |
| Interests | **Missing** | No taxonomy, declared/discovered interests, inference, or targeting fields. |
| Rotation | **Missing** | One ad per prompt; generation watching closes the ad but never serves a replacement. |
| Milestones / rewards | **Missing** | No milestone, claim, fulfillment, or reward-reserve model. |
| Account deletion | **Missing** | `PRIV-06` is still open. |

---

## 3. Specification-to-code gap analysis

Status legend: **Implemented** · **Partial** · **Missing** · **Blocked on decision**.

| Spec area | Status | Gap |
|---|---|---|
| §4 Extended sessions & rotation | **Missing** | No waiting-session identity, rotation interval, replacement lease, stop conditions, or rotation analytics. Existing single-ad lifecycle is sound and can be reused. |
| §5 Daily Insights | **Missing** | No content model, preferences, daily queue, fallback order, or insight UI. |
| §6 Advertiser-contributed insights | **Missing** | No submission, Laya insight prompt, mandatory human review, attribution, destination validation, or aggregate analytics. |
| §7 Interests | **Missing** | No category taxonomy, declared/discovered split, scoring/decay, dismissal, or campaign targeting. |
| §8 CPVV | **Implemented** | Server-authoritative billing, invalid-view rejection, budget enforcement, 55/45 split, idempotency. See invariant conflict C2 on duration. |
| §9 Referral economics | **Partial** | Direct-referral-only qualification and no cascading unlocks already hold structurally. Qualification now uses ad revenue only and a gross-margin floor. Still missing: explicit `funded`/`payable` states, cost reserve, reversal netting, admin funding audit, and automated DB tests. Threshold is $1.00, below the spec's $3.90 illustration. |
| §10 Milestones | **Missing** | No verified-view milestones, bonus eligibility/cap, physical reward economics, claims, or fulfillment. |
| §11 Campaign Studio | **Partial** | Create/list/activate/stats/analytics/variants exist. Missing objective, total budget, start/end dates, interest targeting, and a campaign detail page. |
| §12 A/B testing | **Partial** | Up to 3 creatives, independent moderation, shared budget/bid, per-variant stats. Missing minimum sample, uncertainty, duration tracking, and premature-winner protection. |
| §13 Creative recommendations | **Missing** | No evidence-backed recommendation surface. |
| §14 Forecasting / audience estimate | **Missing** | No aggregate inventory endpoint or estimator; must not invent numbers. |
| §15 Advertiser education | **Missing** | No resource centre, CPVV calculator, FAQ, or SEO metadata. |
| §16 Pacing transparency | **Partial** | Server enforces daily budget and marks `exhausted`; the portal does not explain exhaustion, pacing, or delivery history. |
| §17 Privacy/security | **Mostly implemented** | No prompt text, raw IP, or advertiser cross-tenant access. Missing account deletion/export. New aggregate surfaces must enforce k-anonymity. |
| §18 Data model | **Missing** | No `user_interests`, `interest_interactions`, `insights`, `insight_reviews`, `insight_preferences`, `reward_milestones`, `user_rewards`, or waiting/rotation fields. |
| §19 API surface | **Missing** | No insight, interest, reward, forecast, estimate, coverage, digest, or recommendation endpoints. |
| §20 Phases | **Not started** | This document is the Phase 0 deliverable; only the referral safety fix from Phase 5 is done. |

---

## 4. Critical findings

### F1 — Referral qualification used the spendable balance (fixed in this pass)

`apps/api/src/referrals.ts` computed lifetime earnings with
`balanceOf(user:{id})`. That balance:

- includes `social_task_reward` and `referral_bonus` promotional credits;
- shrinks when the user withdraws;
- is not evidence of advertising revenue.

A referred user could therefore qualify a $0.50 reward with promotional credits,
or lose qualification after a legitimate withdrawal. This violated spec §9.4 and
§9.10.

Fix: qualification now sums **lifetime `ad_revenue_share` credits** to the
referred user from `ledger_entries`, and the platform's 45% share of that spend
must cover the bonus (`referralFundingCoversBonus`). Two unit checks plus the
smoke assertion cover it.

### F2 — Funding is a gross-margin floor, not a full cost model (open)

The new gate subtracts no operating costs: payment processing, infrastructure,
moderation, fulfillment, and support are not modelled. The $1.00 threshold also
remains below the spec's $3.90 illustration. Per spec Rule 9, referral rewards
should not scale until a configurable cost reserve and threshold are agreed.
**Do not change the threshold without a product decision.**

### F3 — No rotation means long sessions waste inventory (open, P0)

`content.ts` finalizes the ad on first token (`wait_time_only`) or after the
required duration (`persist_until_5s`) and clears the active lease. There is no
second lease while generation continues, no waiting-session record, and no
rotation telemetry. The existing per-lease settlement is a good foundation:
each rotation can be an ordinary new lease and impression, with no new money
path.

### F4 — Insights and interests are entirely absent (open, P0)

No schema, API, UI, or extension code exists. The fallback order
(ad → insight → neutral) therefore cannot be implemented without new content,
preferences, and a delivery record.

### F5 — Milestones and physical rewards have no accounting (open, P1)

No verified-view counter beyond aggregate queries, no claim state machine, no
reserve account, and no fulfillment cost inputs. Building this before unit
economics are agreed would create unfunded liabilities.

### F6 — Verification duration is inconsistent between docs and code (decision)

`AGENTS.md` invariant 2 and the spec say a verified view is 5,000 ms. The code
verifies against the **server-signed campaign duration** (`lease.dur`, 2–15 s,
default 5 s), and `MIN_VIEWABLE_MS` is effectively the default. This predates
the new spec. Do not silently change either side; see conflict C2.

### F7 — Advertiser analytics is aggregate-only (open, P1)

No hourly buckets, delivery history, pacing explanation, sample-size-aware A/B
results, forecast, or audience estimate. A campaign detail route also does not
exist.

### F8 — Documentation drift (corrected in this pass)

At Phase 0, `ARCHITECTURE.md` said 18 tables and migrations `0000`–`0006`; the
schema then had 19 tables and 8 migrations. The table/migration counts and the smoke totals in
`README.md`, `ARCHITECTURE.md`, `TASKS.md`, and `docs/VERIFY.md` were corrected
in this pass.

---

## 5. Invariant conflicts and proposed resolutions

### C1 — Rotation vs "one ad at a time per tab"

**Compatible if rotation means replacement, not stacking.** A rotation must
settle and destroy the current widget before mounting the next lease. Never
render two ads concurrently. This preserves invariant 12.

### C2 — "5,000 ms verified view" vs per-campaign 2–15 s duration

The code's unit of verification is the duration signed into the lease, with 5 s
as the default. The new spec repeatedly calls 5 s authoritative.

**Options:**

- **A (recommended):** Keep per-campaign duration and restate the invariant as
  "the server-signed required duration, default 5,000 ms." Update `AGENTS.md`,
  `PRD.md`, and the spec-facing docs together.
- **B:** Force every campaign to 5 s. This removes an existing advertiser
  feature and requires a migration/validation change.

No code change should be made until the product owner chooses A or B.

### C3 — Referral threshold ($1.00 vs $3.90)

The spec presents $3.90 as an illustrative, configurable assumption. Keep
$1.00 until operating costs are measured; add a configurable cost reserve in
Phase 5. This avoids making a monetary promise the platform cannot fund.

### C4 — Free insight contributions vs payment-method verification

The spec asks advertisers to verify a payment method but also says a free
contribution must not create a charge. No payment provider is integrated
(deposits are seeded/manual). Phase 3 should make the requirement configurable
and default it off until a hosted provider exists.

### C5 — Interest targeting vs advertiser privacy

Matching must remain a server-side eligibility decision. Advertisers may
receive aggregate categories and counts with a k-anonymity floor (≥5 users), never
individual profiles, histories, or inferred-interest records.

### C6 — "Never fabricate data" vs marketing surfaces

The landing demo described in `DESIGN-VISION.md` is a labelled, time-compressed
replica, not production data. Forecasts and coverage must return honest empty
states until real aggregates exist; seed content must be attributed or clearly
marked as sample content.

---

## 6. Implementation plan (dependency order)

Each phase must leave `pnpm typecheck`, `pnpm build`, `pnpm test`,
`pnpm db:check`, and the relevant smoke checks green. Schema phases require
`pnpm db:generate` and inspection of generated SQL before migrating.

### Phase 0 — Audit (this pass) — DONE

- Verified baseline and inventory.
- Recorded gaps, conflicts, and decisions.
- Fixed F1 (referral qualification + funding floor) with tests.

### Phase 1 — Advertisement rotation (P0, depends on decision C2)

1. Shared: `ROTATION` constants (minimum session age, interval, max rotations,
   max session duration) and a pure `shouldRotate()` helper.
2. Extension: waiting-session state in the controller; on interval, require
   generation still active, document visible/focused, ad earned (or a documented
   minimum display time), no pause, and one active widget. Settle the current
   impression, destroy it, then request a new ad through the existing
   `take_ad` path. New lease and new impression per rotation.
3. Stop immediately on generation complete, navigation, ineligibility, pause,
   or budget/inventory exhaustion. No replacement → keep a valid current ad or
   fall to neutral; never fabricate an impression.
4. Data: add `impressions.rotation_index` and an optional
   `impressions.waiting_session_id` (or a `waiting_sessions` table if queries
   need session-level reporting). Do not duplicate lease/impression rows.
5. Analytics: rotation opportunities, selections, failures, verified/rejected
   rotations, average verified views per session.
6. Tests: pure `shouldRotate`/stop-condition unit tests; extension timer/cache
   harness; a manual Chromium long-generation fixture. Do not claim rotation is
   verified without a DOM run.

### Phase 2 — Daily Insights (P0, depends on content source decision)

1. Schema: `insights`, `insight_preferences`, `insight_deliveries` (no money
   columns), with editorial status and review timestamps.
2. API: preferences CRUD, eligible-insight selection, delivery recording.
3. Web: preference controls and a lightweight insight surface.
4. Extension: fallback after prefetch/take returns nothing; insight is clearly
   separate from ads and never sends an impression or earns money.
5. Seed content: only real/attributed or explicitly sample content.
6. Tests: ad priority, disabled-insights neutral state, zero-earning proof.

### Phase 3 — Advertiser-contributed insights (P0, depends on C4)

1. Schema: `insight_submissions` (advertiser-owned), `insight_reviews`
   (automated + human), publication/suspension fields.
2. Moderation: new Laya `choice` prompt for educational-vs-promotional content,
   policy-first URL/redirect checks, fail-closed to human review.
3. Mandatory human approval; Laya never publishes.
4. Attribution labels and aggregate analytics separated from CPVV billing.
5. Web: submission form and status; reviewer queue card.
6. Tests: unapproved content cannot publish; free contribution creates no
   charge/spend; destination validation.

### Phase 4 — Interests (P0 declared, P1 discovered)

1. Shared taxonomy (`INTEREST_CATEGORIES`) with stable IDs; optional DB table if
   operators must edit it.
2. Schema: `user_interests` (type DECLARED/DISCOVERED, confidence, source,
   dismissedAt) and `interest_interactions`.
3. Pure scoring: recency decay, repetition, interaction quality, confidence,
   negative feedback, explicit override. A single click never creates a strong
   interest.
4. API: declared CRUD, discovered list/accept/dismiss/reset/disable.
5. Campaign targeting: `targetInterestCategories`; server-side eligibility only.
6. Tests: declaration/removal, single-click weakness, decay, dismissal, no
   prompt/conversation access, aggregate-only advertiser output.

### Phase 5 — Referral economics completion (P0)

1. Extend statuses to explicit lifecycle (`pending → qualified → funded →
   payable → paid`, plus rejected/suspended/expired/reversed) without skipping
   states.
2. Configurable funding inputs: platform share, payment-processing cost,
   delivery/infrastructure cost, existing reward liabilities, cost reserve.
3. Net reversed advertising earnings (post `adjustment` entries referencing the
   original impression) before qualification.
4. Admin endpoint/audit view for funding decisions; never delete ledger history.
5. Tests: registration/no-count/downstream/promo/reversal/insufficient-margin/
   duplicate-payment cases against a disposable Postgres.

### Phase 6 — Milestones and rewards (P1, depends on unit economics)

1. Schema: `reward_milestones`, `user_rewards`, claim/fulfillment fields.
2. Count only verified, fraud-checked impressions; include the existing daily
   caps and rejection rules.
3. Monetary bonus: explicit cap, qualifying-ad-earnings base, revenue-backed,
   separate ledger classification; never alter 55/45.
4. Physical rewards: require cost inputs and a funded reserve before enabling.
5. Web: progress and claim journey with server-side eligibility and idempotent
   claims.
6. Tests: delivered-but-unverified exclusion, caps, idempotency, disable switch.

### Phase 7 — Advertiser intelligence (P1)

1. Hourly aggregates from `impressions` (index already supports campaign+time;
   add an expression index only if measured).
2. A/B significance with minimum sample and explicit "not enough data".
3. Forecasting/audience estimate from real aggregates only; conservative/
   expected/optimistic ranges with uncertainty; empty state when data is thin.
4. Recommendations with observation, action, explanation, confidence, metrics;
   no automatic budget/bid changes.
5. Campaign pacing/delivery explanation.

### Phase 8 — Advertiser education (P0/P1, can run in parallel after Phase 1)

Static `/advertisers/resources` routes, CPVV calculator (pure integer math), FAQ,
launch checklist, creative specs. No fabricated case studies or benchmarks.

### Phase 9 — Integration verification

Regression, money, privacy, migration, extension, rotation, referral, reward,
moderation, and docs checks; update `TASKS.md`, `CHECKLIST.md`, `PRD.md`,
`ARCHITECTURE.md`, `README.md`.

---

## 7. Acceptance-test coverage today

| Spec suite | Status | Note |
|---|---|---|
| 21.1 Rotation | **Not covered** | No rotation code. |
| 21.2 Daily Insights | **Not covered** | No insight code. |
| 21.3 Advertiser contributions | **Not covered** | No submission/review code. |
| 21.4 Interests | **Not covered** | No taxonomy/interests. |
| 21.5 CPVV | **Covered by smoke** | Verified payment, replay rejection, budget gate, ledger zero-sum, 55/45. |
| 21.6 Referrals | **Partial** | Direct-only, registration/counts, promo exclusion, and duplicate-payment paths hold; funding is a gross-margin floor; reversal netting and DB-level automated tests remain. |
| 21.7 Milestones | **Not covered** | No milestone code. |
| 21.8 Advertiser intelligence | **Not covered** | No forecast/estimate/recommendation code. |

---

## 8. Decisions required before implementation continues

1. **C2:** keep per-campaign 2–15 s duration (recommended) or force 5 s?
2. **Rotation cadence:** minimum session age, interval, and maximum rotations;
   rotate only after the current ad is earned, or also mid-view?
3. **Referral economics:** keep $1.00 or move to $3.90; what operating-cost
   reserve must be subtracted before funding?
4. **Insight content source:** editorial seed, advertiser contributions, or
   both; who reviews and what attribution is required?
5. **Interest taxonomy:** fixed shared list or operator-managed table?
6. **Advertiser payment verification:** required for free insight submissions,
   and which hosted provider?
7. **Physical rewards:** are unit economics and fulfillment feasible now, or
   should the milestones be visual-only until they are?

---

## 9. This pass — changes and verification

**Code:**

- `apps/api/src/referrals.ts` — qualifying earnings now sum lifetime
  `ad_revenue_share` ledger credits only; added a gross-margin funding floor;
  the reward amount comes from the referral row, not a hard-coded constant.
- `scripts/test-unit.mjs` — two funding-gate checks.
- `PRD.md`, `README.md`, `ARCHITECTURE.md` — referral qualification wording.
- `docs/EVOLUTION-AUDIT.md` — this document.
- `TASKS.md` — programme status and known-gap entries.

**Checks run:** `pnpm build` (pass), `pnpm typecheck` (pass), `pnpm test`
(32/32), `pnpm db:migrate` (pass), `pnpm db:seed` (pass), `pnpm db:check`
(pass, ledger zero-sum), `pnpm smoke` (29 passed, 0 failed, 1 classifier-
dependent skip).

**Not done:** no rotation, insights, interests, advertiser contributions,
milestones, forecasting, recommendations, or education surfaces were built.
No schema migration was added. Web and extension behavior was not re-verified in
a browser in this pass.

---

## Phase completion (v0.2)

| Phase | Surface | Status |
|---|---|---|
| 1 | Ad rotation (replacement-only, caps, per-rotation lease) | Implemented |
| 2 | Daily Insights + history + preferences | Implemented |
| 3 | Interests (declared/discovered, decay, controls) | Implemented |
| 4 | Revenue-backed referrals + reversal netting | Implemented |
| 5 | Milestones + reward claims/review | Implemented (physical paused) |
| 6 | Advertiser intelligence (estimate/hourly/recs/experiment) | Implemented |
| 7 | Advertiser insight contributions + human review | Implemented |
| 8 | Education page + admin queues | Implemented |
| 9 | Migration, seed, tests, docs | Implemented |

**Checks run after this phase:** shared/API/web/extension typechecks and builds
pass; 39/39 unit tests pass; migration `0008` applied; seed adds five editorial
insights and three paused milestones; ledger check is zero-sum; API smoke is run
against the rebuilt server. Browser/extension interaction was **not** visually
verified because Chrome is unavailable in this environment.
