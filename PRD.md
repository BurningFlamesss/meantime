# MeanTime — Product Requirements Document

**Status:** Draft / implementation-aligned  
**Version:** 0.1  
**Last updated:** 2026-11-03  
**Owner:** Product  
**Related docs:** [ARCHITECTURE.md](./ARCHITECTURE.md) · [DESIGN-SYSTEM.md](./DESIGN-SYSTEM.md) · [AGENTS.md](./AGENTS.md) · [TASKS.md](./TASKS.md)

---

## 1. Summary

MeanTime is a text-first micro-advertising product for the moment a user is
already waiting on an AI assistant. When a user submits a prompt to ChatGPT,
Gemini, Claude, Grok, or DeepSeek, the browser extension shows one small,
clearly labelled line of sponsored text in the gap before the answer begins.
The user keeps **55%** of the advertiser's bid for every **verified 5-second
view**. Advertisers pay only for real, viewable human attention.

The product has four surfaces:

1. A Manifest V3 browser extension that displays ads and collects privacy-safe
   engagement telemetry.
2. A Fastify API that issues single-use ad leases, ingests telemetry, runs the
   anti-fraud engine and moderation pipeline, and maintains the ledger.
3. A TanStack Start web app for user earnings, payouts, referrals, social tasks,
   and the advertiser self-serve portal.
4. Shared TypeScript contracts, validators, crypto helpers, and the PostgreSQL
   schema used by every surface.

---

## 2. Problem

AI chat users spend a meaningful amount of time every day staring at a
"Thinking…" indicator. That time is currently monetised only by the AI
provider, if at all, and is usually filled with a spinner or nothing.

Advertisers, meanwhile, have no clean way to reach technical, high-intent users
at a moment when those users are attentive but not yet reading an answer.
Existing display advertising is visually noisy, tracks too much, and pays for
impressions that are easy to fake.

**The opportunity:** turn a low-value waiting moment into a fair, private,
small-format ad slot where the user is paid directly and the advertiser pays
only for verified human attention.

---

## 3. Vision

> **Ads in the meantime — a fair exchange of a few seconds of attention, with
> no surveillance and no interruption.**

MeanTime should feel like a quiet utility, not an ad network:

- One ad at a time, never a feed.
- Text ads with, at most, a small static brand logo; no other images, video,
  audio, pop-ups, or layout shift.
- Instantly dismissible and easy to pause.
- Transparent: every impression is visible in the user's own log.
- Privacy-preserving: no prompt content, no raw IP storage, no browsing history.
- Economically honest: 55% to the user, 45% to the platform, verified views only.

---

## 4. Target users

### 4.1 Primary — AI power users

- Students, developers, analysts, writers, and researchers who use an AI chat
  product most days.
- Highly sensitive to intrusive ads and to surveillance.
- Motivated by small, credible earnings and by control over when ads appear.
- Likely to install a browser extension only if it is lightweight, transparent,
  and easy to remove.

**Jobs to be done**

- "Let me earn something from time I already lose waiting."
- "Never interrupt my work or read my prompts."
- "Show me exactly what I earned and why."

### 4.2 Primary — performance-minded advertisers

- Indie SaaS, developer tools, productivity apps, courses, and technical
  products with a small budget.
- Wants qualified attention, not vanity impressions.
- Needs simple self-serve campaign creation, geo targeting, moderation feedback,
  and honest metrics.

**Jobs to be done**

- "Reach technical users at a moment of attention without a big agency."
- "Pay for a real 5-second view, not a bot load."
- "Know which copy and region performed."

### 4.3 Secondary — platform operations and reviewers

- Trust & safety reviewers handling the `needs_review` moderation band.
- Finance/ops staff handling payout requests, frozen accounts, and ledger
  reconciliation.
- Support staff answering earnings and payout questions.

### 4.4 Secondary — growth partners / referrers

- Existing users who invite peers and earn a vested referral bonus.
- Must be resistant to self-referral and throwaway-account farming.

---

## 5. Product principles

| Principle | What it means in practice |
|---|---|
| **Wait time only** | Ads appear only after a prompt is submitted and before/while the answer arrives. Never on page load or while browsing. |
| **One at a time** | A single active ad per tab. No stacking, carousels, or takeovers. |
| **Text first** | Headline, one short body line, CTA, and controls, with an optional static brand logo (PNG/JPEG/WebP, ≤24 KB, 128px, no SVG). Without a logo the pill shows the link's first letter. No other media. |
| **User agency** | Close any ad (unpaid), pause for 5/10/15/60 minutes, until the browser restarts, or until turned back on; choose placement, display mode, content mode, and which sites show anything. |
| **Transparency** | Every impression, duration, eligibility decision, and earning appears in the user's log. |
| **Privacy by design** | Never read prompt text. Hash IPs for equality checks; store only coarse geo clusters. |
| **Pay for proof** | Payout requires the campaign's required view time (2–15 s, default 5 s) of cumulative active viewport time, a valid single-use lease, and credible human signals. |
| **Fail safe** | If moderation is unavailable, content goes to review — never auto-approved. If the API is down, the extension uses its local cache or stays silent. |
| **No dark patterns** | No fake urgency, no hidden close button, no confusing opt-in, no forced watch. |

---

## 6. Core user journeys

### 6.1 User installs and earns

1. User installs the extension and creates an account.
2. The extension prefetches up to 15 ads while idle and keeps at most 25
   locally (~15 KB target).
3. User sends a prompt on a supported AI site.
4. A single ad appears in the thinking bubble (default placement) or above the
   prompt box, in a closed Shadow DOM, with dismiss/pause controls.
5. The viewport timer accrues only while the ad is at least 75% visible, the
   page is visible, and the window is focused.
6. At the campaign's required view time (5 s unless the advertiser chose 2–15
   s), the ad fades out. In `persist_until_5s` ("Until
   the ad finishes", the default) it stays after the answer starts until it
   has earned. In `wait_time_only` ("Only while thinking") it closes on the
   first output token and is paid only if the required time was already met.
   Closing an ad with × is always allowed and never paid. In either mode, an active
   hover keeps the ad (and its hover clock) alive until the pointer leaves, so
   a reader is never interrupted; that extra hover time is reported as a
   campaign metric.
7. The impression is queued locally and flushed in a compressed batch every
   15 minutes or 15 impressions.
8. The server validates the lease, human signals, pacing, and cadence; credits
   the user's ledger; and returns a per-event result.
9. The user sees balance and a full transparency log in the dashboard.
10. At $5.00 available, the user can request a payout after a trust audit.

### 6.2 Advertiser launches a campaign

1. Advertiser creates an account; building a campaign and getting it reviewed
   costs nothing. **Payment comes after approval**: an approved campaign is
   `active` but shown as "Approved · pay to go live", and it only serves while
   the balance, less views already leased, covers its bid. The studio's funds
   form (opened from the approval notification or "Pay to go live", pre-tied
   to that campaign) takes an amount between $10 and $100,000 (typed, or a
   quick pick) and a payment method, then issues a reference code
   (`MT-XXXXXXXX`). Three rails, each shown only when the operator configured
   it:
   - **Card (Stripe Checkout).** The advertiser pays on Stripe's hosted page;
     only Stripe's signed webhook credits the balance, so the campaign goes
     live within seconds with no admin step. An optional processing fee is a
     separate checkout line and is not credited.
   - **Nepal QR.** A static eSewa / Khalti / Fonepay QR. The rupee amount is
     fixed when the request opens (`NPR_PER_USD`); the advertiser pays, puts
     the reference in the remarks and presses "I've paid"; an admin matches
     it against the wallet statement and credits it.
   - **Bank transfer.** The advertiser quotes the reference in the memo; an
     admin credits the balance once the money has arrived, recording the
     bank's receipt reference.
2. Advertiser writes a headline (≤70 chars), body (≤140), CTA (≤24), target URL,
   an optional logo (re-encoded in the browser to a 128px square; the API
   re-checks type, size and magic bytes), a daily cap and an optional total
   cap (no minimum spend: only verified views are charged), view duration (2s–15s, default 5s), bid per 1,000 verified views
   (CPM; presets $2.00 / $2.50 / $5.00; minimum $0.20 CPM per second, i.e. $1.00 CPM or $0.001 per view at 5s;
   settled per view in micro-dollars), platforms, and optional geo clusters.
   Users can configure their maximum acceptable ad duration (2s–15s, default 15s).
3. Deterministic policy checks run first (blocked terms, malformed URL,
   suspicious TLDs, character repetition).
4. A local non-chat classifier scores the copy and returns an advisory
   recommendation: approve or flag. It never approves or rejects by itself.
   Every campaign and variant is created as a draft and waits for an admin's
   final decision. The portal shows it under a collapsible "Under review"
   section while it waits. Development builds surface the raw verdict to make
   classifier tuning faster.
5. An approved campaign becomes active and enters the prefetch pool.
6. The advertiser sees views, verified views, completion rate, intentional
   hovers, hover rate (intentional hovers ÷ views), clicks, CTR, spend, and a
   per-geo-cluster breakdown.
7. Up to two additional creative variants (B, C) can be added or removed;
   each is moderated independently and shares the campaign budget and bid.
8. The studio shows a weekly forecast as a range of verified views with the
   arithmetic written out (daily cap × 7, limited by the total cap, at the
   bid; the low end assumes a quarter of that spend). It never shows a single
   figure that reads as a promise, and sample figures appear only in
   development.
9. On a live campaign, bid and cap changes and removing a variant take effect
   without re-review, from the studio or the analytics page's quick-edit
   panel; copy, link and logo changes go back to review.

### 6.3 Referral

1. Every user gets a deterministic referral link (`.../r/<code>`).
2. A new user signs up with the code.
3. The referral is rejected if the new account shares a device fingerprint or
   salted IP hash with the referrer.
4. The referred user gets a **$0.50** referred bonus at signup, held pending
   next to their $0.50 welcome bonus.
5. Everything remains `pending` until the referred user earns **$5.00** in
   qualifying verified advertising earnings (promotional credits, referral
   bonuses, social-task rewards, and withdrawals do not count).
6. When the threshold is crossed, the referred user's starter bonuses unlock
   and the referrer receives a tiered bonus from the platform's promotional
   liability account: **$0.50** for their first paid referral, **$0.40** for
   the second, **$0.30** for the third and **$0.20** for each one after that.
   The referral is marked paid.

### 6.4 Social task

1. User chooses a task type (X, LinkedIn, Reddit, Chrome Web Store, other),
   submits a post URL, and uploads a screenshot proof.
2. The screenshot is uploaded via a presigned S3/MinIO URL.
3. Policy checks validate the URL shape; the URL is classified for
   scam/phishing signals. Laya is text-only, so the screenshot is not analysed.
4. Laya may flag a fraudulent link, but it cannot reject or pay a task. Every
   submission waits for an admin, and the reward is paid only on approval.
   Because the screenshot is text-unverified, the admin checks the proof image
   before deciding. Rejected proofs earn nothing.
5. Task rewards count toward the balance and the payout minimum, but not
   toward reward milestones or the $5.00 starter-bonus vest point: only ad
   earnings carry advertiser spend to fund those.

**Planned: brand tasks.** Brands will set their own tasks, fund the reward in
advance like a campaign, and the payout splits like ad revenue: 55% to the
user, 45% to the platform. They will go through the same moderation as ads.
Not built yet; the docs page `earning/tasks` describes them as planned.

### 6.5 Payout

1. User requests any amount at or above the **$5.00** minimum, up to their
   available balance (for example $7.00 of a $10.00 balance).
2. The system checks balance, frozen state, and payout-address uniqueness.
3. A composite trust score is computed from account age, network diversity,
   payout uniqueness, proof-of-human-interaction ratio, and prompt cadence.
4. The trust score is advisory: ≥50 is debited immediately and enters
   `auditing`; <50 enters `frozen` without a debit. No score auto-approves a
   payout.
5. An admin approves or rejects every non-frozen request. Approval releases it
   for settlement; rejection refunds the debit.
6. The ledger debits the user. Pending starter bonuses are not part of a
   payout; they unlock separately at $5.00 of verified ad earnings (§14.4).
7. Destinations are a bank account, a digital wallet (PayPal), or a Nepali
   eSewa / Khalti wallet keyed by its 10-digit mobile number. The ledger stays
   in USD; for eSewa / Khalti the admin queue shows the rupee amount to send
   at `NPR_PER_USD`. An admin sends every payout by hand and marks it paid;
   there is no automated payout processor.

---

## 7. Features and requirements

### 7.1 Extension

| ID | Requirement | Priority |
|---|---|---|
| EXT-01 | Support ChatGPT, Claude, Gemini, DeepSeek, and Grok with host-scoped content scripts; Grok is path-scoped to `x.com/i/grok`. | P0 |
| EXT-02 | Detect prompt submission via Enter (without Shift/composition) or send-button pointerdown using passive capture listeners. | P0 |
| EXT-03 | Prefetch ads only while idle or when the local cache is below the low-water mark. | P0 |
| EXT-04 | Cache at most 25 ads; prefetch in batches of 15; drop expired, malformed, and duplicate leases on read so stale entries never inflate the cache or block the low-water refill. | P0 |
| EXT-05 | Deduplicate locally by lease id using lease expiry, per-day cap, and cooldown metadata without network calls. | P0 |
| EXT-06 | Render the ad in a closed Shadow DOM beneath the prompt, without layout shift. | P0 |
| EXT-07 | Provide an unpaid close, and one shared pause list (5/10/15/60 min, until the browser restarts, until turned back on) in the pill menu, the popup, and the web previews. | P0 |
| EXT-08 | Offer `wait_time_only` and `persist_until_5s` display modes. | P0 |
| EXT-08a | Offer a content mode: "Ads and insights" (default) or "Insights only", which never requests an ad and earns nothing. | P0 |
| EXT-08b | Per-site switches for ChatGPT, Claude, Gemini, DeepSeek, and Grok in the popup settings; a site switched off mounts nothing. | P0 |
| EXT-09 | Offer exactly two placements: `thinking_indicator` ("In the thinking bubble") and `above_composer` ("Above prompt box"). | P0 |
| EXT-10 | Accrue viewport time only when ≥75% visible, page visible, and window focused. | P0 |
| EXT-11 | Show a bottom-edge view-progress bar that fills from 0% to 100% as active view time accrues; do not add a separate earned badge. | P1 |
| EXT-12 | Track intentional hover only after 500 ms of continuous hover. | P1 |
| EXT-13 | Queue impressions locally and flush in batches every 15 min or 15 events. | P0 |
| EXT-14 | Compress batches with `deflate` when payload is >1 KB, if supported. | P1 |
| EXT-15 | Never read or transmit prompt text. Collect only behavioral scalars. | P0 |
| EXT-16 | Show cache, pending-sync, and earned balance in the popup. | P1 |
| EXT-17 | Persist settings locally and survive service-worker restarts. | P0 |
| EXT-18 | Fail silently when the API is unreachable, keeping the existing cache. | P0 |
| EXT-19 | Onboarding/login flow inside the extension. | P0 |
| EXT-20 | Show an ad-only rate-limit exhaustion bar in the popup for both server 429 cooldowns and local pacing. It must distinguish "rate limited" from "not working" and state that AI chats are never throttled. | P1 |

### 7.2 API and anti-fraud

| ID | Requirement | Priority |
|---|---|---|
| API-01 | Issue HMAC-SHA256 signed, single-use, 12-hour ad leases. | P0 |
| API-02 | Enforce one lease use via Redis `SET NX` with a database fallback. | P0 |
| API-03 | Validate user identity and lease ownership on every telemetry event. | P0 |
| API-04 | Reject impressions below the lease's required view time (2–15 s, default 5 s) of cumulative visible time. | P0 |
| API-05 | Require credible proof-of-human-interaction signals. | P0 |
| API-06 | Analyse inter-prompt coefficient of variation and viewport-duration clustering. | P0 |
| API-07 | Apply pacing tiers (≤12/hour full, 13–25 throttled, >25 silent cap). | P0 |
| API-08 | Credit 55% of the bid to the user and 45% to platform revenue via a balanced ledger. | P0 |
| API-09 | Compute a composite trust score before withdrawals. | P0 |
| API-10 | Log fraud signals with severity, rule, and structured detail. | P0 |
| API-11 | Resolve IPs to coarse geo clusters in memory, from an offline database (DB-IP Lite), and discard the raw IP. No IP is sent to a lookup service. | P0 |
| API-12 | Serve `/health` for orchestration liveness. | P0 |
| API-13 | Rate-limit auth, prefetch, telemetry, and payout endpoints; return `Retry-After` and `x-ratelimit-*` headers so clients can back off naturally. | P1 |
| API-14 | Refresh-token rotation and session revocation. | P1 |
| API-15 | Optional two-step sign-in (TOTP authenticator app, 10 single-use recovery codes) for members and advertisers; an email notice when it is turned on or off. | P1 — implemented |
| API-16 | Operator console sign-in needs the operator key plus that key's TOTP code, and opens a revocable 8-hour server-side session. An admin can reset a lost authenticator; every reset is audited. | P0 — implemented |

### 7.3 Web app

| ID | Requirement | Priority |
|---|---|---|
| WEB-01 | Landing page explaining the value proposition. | P0 |
| WEB-02 | Earnings dashboard with available, pending, lifetime, and threshold progress. | P0 |
| WEB-03 | Transparency log of impressions with platform, ad, view time, status, earning. A view that did not pay shows a plain-language reason (too short, no activity, no reply, expired, duplicate, campaign ended, under review, reversed); fraud rule names are never shown. | P0 |
| WEB-04 | Task center with submission form, screenshot upload, and task history. | P0 |
| WEB-05 | Referral page with copyable link and pending/paid/earned stats. | P0 |
| WEB-06 | Withdrawal portal with method, destination, threshold gating, and trust result. | P0 |
| WEB-07 | Advertiser portal for campaign creation, moderation feedback, analytics, geo breakdown, and A/B variants. Analytics include "Filtered, not charged": views that were not billed, counted by the same coarse reasons members see. | P0 |
| WEB-08 | Sign-up / sign-in screens and session handling. | P0 |
| WEB-09 | Referral landing route `/r/:code` that stores the code for signup. | P1 |
| WEB-10 | Advertiser authentication screens. | P0 |
| WEB-11 | Admin/reviewer queue for campaigns, variants, tasks, insights, and payouts where the operator records the final decision. | P1 |
| WEB-12 | Email verification flow via Nodemailer with `/verify-email` screen and banner. | P1 |
| WEB-13 | Password reset by email: `/forgot-password` asks for an address and always gives the same answer; `/reset-password?token=` sets a new password from a single-use, 30-minute link. | P1 |
| WEB-14 | `/extension` works signed out: the full chat, pill and popup preview with local-only settings, a visible "previewing as a guest" note, and no saving or earning. | P1 |
| WEB-15 | Accessibility baseline: skip link, focus moved to `main` on navigation, a distinct `<title>` per route, accessible names (`aria-label` and `title`) on every icon-only control, decorative icons hidden from assistive tech, and reduced motion respected. | P1 |
| WEB-17 | Navbar has a visitor variant and a member variant. Visitors see Insights, Reward path, Extension and Simulator, plus "For brands", "Sign in" and "Get started" CTAs; every page in it works signed out without saving or earning. Members see their personal or advertiser workspace links, balance and profile menu. | P0 |
| WEB-18 | Development and production modes for web, extension and API. Production shows no sample data, dev badges, placeholder earnings, or admin shortcuts; development keeps them for testing. | P0 |
| WEB-19 | Public documentation site at `docs.meantime.tech`, linked from the navbar, profile menu and footer. | P1 |
| WEB-27 | Light and dark colour modes: a navbar toggle on every shell, the stored choice or the system setting otherwise, no flash of the wrong mode on load. | P1 |
| WEB-28 | The admin console is served from `admin.meantime.tech` as its own workspace: section links (review keys see only content sections), a countdown, Lock and a link back to the site. An entered key lasts one 8-hour session, and while it is open the main site's workspace menu offers "Admin console"; otherwise the site never links to it. The console is the admin host's root (`admin.meantime.tech/`), and the main site's `/admin` redirects there. | P1 |
| WEB-20 | One ad pill everywhere: the landing page, `/extension`, `/simulator`, the advertiser studio, the admin queue and the auth aside all render the shared `mt-*` markup at full container width, with the advertiser's logo or a monogram tile. | P0 |
| WEB-21 | A finished demo view ends with a small toast at the chat container's edge ("Ad view complete · counts as one view"), never a full "you earned" section. The real extension shows no such message. | P0 |
| WEB-22 | Demo chats answer the three starter prompts with fixed, pinned replies and any other prompt with one generic reply. Each AI host choice changes only the chat's colour scheme. | P1 |
| WEB-23 | `/simulator` is a test lab: scenario presets (full view, answer first, persisting ad, above the composer, insight, paused, host off, unpinned prompt), a custom ad with logo and view length, answer-speed control, pill theme, campaign and variant pickers for advertisers, and a run log that compares each outcome with the expected one. | P1 |
| WEB-24 | In-app notifications replace transactional email: a navbar bell for members and advertisers lists status changes (funds credited / not received, campaign approved / live / rejected, payout approved / paid / rejected, task and reward decisions) with an unread count and deep links. Email is kept only for address verification and password reset. | P0 |
| WEB-25 | The advertiser funds form reads as four numbered steps (Amount, with a typed field, quick picks and the views it buys; How to pay, with what each rail asks and how long the credit takes; Pay; Status), explains what the `MT-` reference is and where to put it, and can be tied to the approved campaign it will put live. Each request shows a status timeline, and a rejected one shows the reviewer's reason, which is required. | P0 |
| WEB-29 | Every range slider has − and + buttons that step it, repeat while held, and clamp to the range. | P1 |
| WEB-31 | Money and count sliders also take a typed exact figure ("$1,250" works), which may go past the slider's ends within the field's limits. Shift with − / + or ↑ / ↓ moves ten steps. The studio total cap is a typed field whose − / + move by one day's cap. | P1 |
| WEB-32 | Funds references, payer references and payout destinations have a copy button that confirms in place and to screen readers. The audited merch address reveal has none. | P2 |
| WEB-33 | The studio keeps an unsaved new campaign as a browser draft (restored with a Discard action, removed on save or sign-out), asks before throwing away edits when switching or starting a campaign, and warns before leaving with unsaved edits to a saved campaign. | P1 |
| WEB-34 | The analytics page reopens on the campaign last viewed in this browser, unless a link names one. | P2 |
| WEB-30 | The advertiser analytics page lets the advertiser pause or resume a campaign and change its bid and caps in place, and links to the studio with that campaign open (`/advertiser?campaign=<id>`) to edit creatives. | P1 |
| WEB-26 | Reward-path product images ship with the web app (`/rewards/*.webp`, ≤60 KB each) instead of loading from a third-party host. | P1 |
| WEB-35 | A member profile page (`/profile`, replacing `/security`) gathers the account in one place: a profile photo (PNG, JPEG or WebP cropped to 128px, ≤ 24 KB, never SVG, shown only to its owner) and display name; the email with a Verified / Not verified state and a resend button; the member-since date; each payment source with its saved details, the preferred one marked, and add / edit; the shipping addresses held for physical reward claims, shown as country and claim status only; and two-step sign-in. | P1 |
| WEB-16 | Keyboard shortcuts that never collide with the browser: `?` lists them, `g` then a letter jumps to a page; no Ctrl/Cmd/Alt chords, no `/` or `'`, nothing fires while typing in a field, menu or dialog. | P2 |

### 7.4 Moderation

| ID | Requirement | Priority |
|---|---|---|
| MOD-01 | Run deterministic policy checks before the model. | P0 |
| MOD-02 | Flag blocked terms and malformed URLs immediately for admin review. | P0 |
| MOD-03 | Always persist `needs_review` with an advisory approve/flag recommendation; never auto-approve or auto-reject. | P0 |
| MOD-04 | Keep `screenshot_unverified` on every social task; the admin checks the proof before paying. | P0 |
| MOD-05 | Never auto-approve when the classifier is unavailable. | P0 |
| MOD-06 | Moderate each A/B variant independently. | P0 |
| MOD-07 | Provide a human review queue and audit trail. | P1 |

### 7.5 Referrals and tasks

| ID | Requirement | Priority |
|---|---|---|
| REF-01 | Generate a stable referral code/link per user. | P0 |
| REF-02 | Block self-referrals by device fingerprint and salted IP hash. | P0 |
| REF-03 | Vest the starter bonuses ($0.50 welcome, $0.50 referred) and the referrer's tiered bonus ($0.50 / $0.40 / $0.30, then $0.20) only after $5.00 in qualifying verified advertising earnings (ledger source `ad_revenue_share`), with a gross-margin funding floor. | P0 |
| REF-04 | Show total/pending/paid/earned referral stats. | P0 |
| REF-05 | Social task reward of $0.10 on approval. | P0 |
| REF-06 | Presigned screenshot upload with 15-minute expiry. | P0 |

### 7.6 Data and privacy

| ID | Requirement | Priority |
|---|---|---|
| PRIV-01 | Do not collect, store, or transmit prompt content. | P0 |
| PRIV-02 | Do not store raw IP addresses; hash with a deploy salt for equality only. | P0 |
| PRIV-03 | Store only coarse geo clusters (`NA-EAST`, `EU-WEST`, etc.). | P0 |
| PRIV-04 | Keep extension storage small (≤25 ads) and bounded telemetry queue. | P0 |
| PRIV-05 | Clearly label every ad as an ad. | P0 |
| PRIV-06 | Publish a retention/deletion policy and account deletion flow. | P1 — **not implemented** |
| PRIV-07 | Encrypt merch shipping addresses at rest, reveal them only to an operator on an audited action, and delete them after shipping. | P0 — implemented |
| PRIV-08 | Geolocate IPs offline; never send an IP to a third-party lookup service. Credit the dataset as its licence requires. | P0 — implemented |

---

## 8. Non-functional requirements

| Area | Requirement |
|---|---|
| **Performance** | Ad injection budget <8 ms after trigger; extension bundle <200 KB; no main-thread polling while idle; ad render must not shift layout. |
| **Reliability** | API health endpoint; extension keeps serving cached ads during outages; telemetry retries via bounded local queue; moderation fails closed to review. |
| **Security** | HMAC-signed leases; signed bearer tokens; single-use enforcement; parameterized SQL via Drizzle; secrets only from environment; no raw PII in logs. |
| **Privacy** | Data minimisation as described in PRIV-01…05; no third-party analytics or ad-tech SDKs. |
| **Scalability** | Stateless API behind a load balancer; Postgres for durable state; Redis for lease replay protection and pacing cache; object storage for proofs. |
| **Accessibility** | Keyboard-reachable controls, visible focus rings, semantic buttons, no motion required to understand state; contrast target WCAG AA. |
| **Compatibility** | Current Chrome/Chromium with Manifest V3. Firefox/Safari are out of scope for v0.1. |
| **Localisation** | English-only for v0.1; all money rendered in USD. |
| **Observability** | Structured Fastify logs with IP/authorization redaction, fraud logs in Postgres, `/health`. Metrics/tracing are not yet implemented. |

---

## 9. Success metrics

### User

- Extension install → first verified impression conversion.
- 7-day and 30-day retention of users with ≥1 verified view/day.
- Median verified views per active user per day.
- Dismiss/snooze rate (lower is better, but agency is a feature).
- Time from $0 to first $5 withdrawal.
- Payout dispute/failure rate.

### Advertiser

- Campaign approval rate and time to first impression.
- Verified-view completion rate (target: ≥60% of shown views).
- Intentional-hover rate and CTR.
- Repeat campaign rate after first spend.
- Median spend per active campaign.

### Platform

- Fraud rejection rate and false-positive appeals.
- Ledger imbalance incidents (must be zero).
- API p95 latency for prefetch and telemetry.
- Telemetry batch acceptance rate.
- Cost per verified impression vs. revenue.

---

## 10. Scope

### 10.1 In scope for v0.1

- Chrome/Chromium extension for five AI platforms.
- Prefetch + local cache + single-use leases.
- Two display modes and two placements (thinking bubble, above prompt box).
- Viewport timing, hover intent, batched compressed telemetry.
- Five-layer anti-fraud engine.
- Double-entry ledger and $5 payout workflow (request + audit; no processor).
- Welcome bonus, referral program, social tasks.
- Advertiser campaign creation, Laya-style moderation, geo analytics, A/B variants.
- User dashboard, task center, referral page, payouts page, advertiser portal.
- Postgres schema and migrations, seed data, Docker-based local infra.

### 10.2 Out of scope for v0.1

- Firefox, Safari, mobile browsers, or a standalone mobile app.
- Image/video/audio ads.
- Real-time bidding, auctions, or demand-side integrations.
- Invoicing, refunds through Stripe, and automatic matching of bank or QR
  payments (card top-ups are self-serve; bank and QR are admin-confirmed).
- Automated payout processor integration (PayPal/Wise/eSewa/Khalti APIs).
- Human reviewer UI and admin console.
- Multi-language support and multi-currency.
- Native mobile/desktop clients.
- Advanced attribution, conversion tracking, or third-party pixels.
- Enterprise SSO, teams, or role-based access control.

### 10.3 Assumptions

- Users install browser extensions and accept a small wait-time ad format.
- 5 seconds of active attention is a fair unit of value.
- A 55/45 split is sustainable at the target bid levels.
- Coarse geo clusters are sufficient for early advertiser targeting.
- The local text classifier can moderate ad copy and task links with acceptable
  accuracy; humans handle the middle band and verify proof screenshots.
- Advertisers outside card coverage will pay by bank or Nepal QR, confirmed
  by an admin.

### 10.4 Dependencies

- Chrome Manifest V3 extension APIs (`storage`, `alarms`, `idle`).
- PostgreSQL 16, Redis 7, S3-compatible object storage (s3mock locally, since
  MinIO's community images are no longer published).
- A moderation classifier reachable at `LAYA_ENDPOINT`: open-source Laya,
  served by `laya-serve` over TypeSafe Jev's `POST /v1/systemone`
  (a deterministic offline test double is included for development).
- A payout processor for actual settlement. Not integrated by decision: at
  launch an admin reviews and sends every payout by hand.
- DB-IP Lite country and ASN databases (CC BY 4.0), refreshed monthly.
- AI platform DOM selectors, which change without notice.

---

## 11. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| AI platforms change DOM or block extensions | Ads stop appearing | Selector config lives in shared code; additive adapters; server-patchable config is a planned follow-up. |
| Users perceive ads as intrusive | Uninstall/churn | One ad, wait-time only, text only, instant dismiss, pause, transparent log. |
| Fraud / bot farms | Advertiser distrust, losses | Signed leases, single-use enforcement, PoHI, cadence, pacing, trust score, payout-address uniqueness. |
| False fraud positives punish power users | Support load, churn | Pacing throttles instead of bans; trust score reviews context; manual review band; appeals process (planned). |
| Advertiser bid too low to pay users | Weak earnings | Minimum bid validation, transparency, budget/bid controls, campaign performance feedback. |
| Moderation outage | Queue backlog or bad content | Fail closed to `needs_review`; deterministic policy can flag clear abuse, but an admin still decides; three failed classifier calls in a row alert ops (`OPS_ALERT_EMAIL`) so the queue does not fill unnoticed. |
| Privacy incident | Reputational/legal harm | No prompt text, no raw IP storage, coarse geo only, minimal extension permissions. |
| Ledger drift | Financial loss | Double-entry postings, derived balances, no mutable balance columns; the API reconciles on a schedule and alerts ops on any imbalance. |
| Payout fraud / money laundering | Financial and legal risk | $5 threshold, trust audit, address uniqueness, frozen state, manual review for mid-band. |

---

## 12. Release criteria for v0.1 demo

- [x] `pnpm install`, `pnpm typecheck`, and `pnpm build` pass from a clean clone.
- [x] `docker compose up -d` starts Postgres, Redis, and S3-compatible storage
      (s3mock, bucket created on boot).
- [x] The real Laya `laya-serve` container image builds and serves `/health`.
- [x] Migrations apply and demo campaigns seed successfully.
- [x] API `/health` returns 200.
- [x] Web app renders the landing page and all five routes.
- [x] Extension builds and loads unpacked in Chrome.
- [x] A signed-in user can prefetch an ad, earn a verified impression, and see
      it in the dashboard.
- [x] An advertiser can create a campaign and see analytics.
- [x] Referral and payout request paths return sensible results.
- [x] No raw IP or prompt text appears in the database or logs.

> **Current status:** build, typecheck, unit and extension tests (`pnpm test`), the
> widget browser test (`pnpm test:browser`), and smoke suite
> (`pnpm smoke`) pass; compose stack (Postgres, Redis, s3mock, real Laya) verified
> healthy; auth/onboarding and moderation flows verified end-to-end. See [TASKS.md](./TASKS.md).

---

## 13. Open questions

1. How should task screenshots be verified, given Laya is text-only? Is a
   second image classifier or a human reviewer the right answer?
2. What is the latency/cost envelope of running Laya checkpoints in production
   (cold start, checkpoint size, CPU vs GPU)?
3. Should the 55% share be fixed or vary by campaign tier?
4. What is the minimum viable payout processor, and in which jurisdictions?
   (Launch answer: none; payouts are manual.)
5. Is a server-patchable selector config endpoint worth the added attack surface?
6. Should power users be able to opt into a higher ad frequency for more
   earnings, or does that undermine the "quiet" promise?
7. How long should impression and fraud data be retained?
8. What is the appeal path for a frozen payout or rejected task?
9. Do advertisers need impression-level reporting, or are aggregates sufficient?
10. Should members keep a saved shipping address on their profile? Today an
    address is given per reward claim, sealed, and deleted once the parcel ships
    or the claim closes; a saved address book would hold personal addresses
    indefinitely and needs its own retention and access decision.

---

## 14. Growth surfaces (v0.2, implemented)

These surfaces extend the wait-time ad product without changing the money
invariants in §2. Every one of them preserves the 55/45 split, the
per-campaign verified view time (2–15 s, default 5 s), the 75%-visible/focused-window requirement, and the
single-use lease.

### 14.1 Ad rotation

A long generation may show more than one ad, but rotation is a **replacement**,
never a stack. The current ad must settle (verified or dismissed) and be removed
before the next lease is mounted. Rotation is capped at three per waiting
session and 180 seconds per session; it stops when the response completes, the
tab loses focus, pacing/snooze is active, or the session cap is reached. Each
rotation is a fresh lease and a fresh impression with `rotationIndex > 0`, so it
is paid, audited, and fraud-scored independently.

### 14.2 Daily Insights

Insights are short educational reads shown when no ad is available, or
always when the user picks "Insights only". They solve cold start: a new
install, or a region with no campaigns yet, still gets something useful in
the wait. An insight closes when the answer starts (unless the pointer is on
it). They
never create an impression, lease, advertiser charge, CPVV billing event, or
earning. Users choose topics, can disable sponsored insights, and set a daily
limit; editorial insights are labelled separately from advertiser-contributed
ones. Sponsored insights always carry a disclosure and a source attribution.

### 14.3 Interests and targeting

Interests are either **declared** by the user or **discovered** from MeanTime
insight activity only (delivery, read, CTA click) with a 30-day decay. Prompt
text, AI conversations, browser history, and third-party pages are never inputs.
A single click cannot reach the targeting-confidence floor; only repeated
engagement can. Users can review, keep, or dismiss discovered interests, and a
dismissal is permanent until the user changes it.

### 14.4 Revenue-backed referrals

Starter bonuses vest only after the new user earns $5.00 from **verified
advertising revenue share**, not from welcome, promo, task, or referral credits.
That covers the $0.50 welcome bonus, the referred user's $0.50 and the
referrer's tiered bonus ($0.50 / $0.40 / $0.30, then $0.20). The platform
margin from that qualifying revenue must cover the bonuses before the referral
is reserved. Reversed impressions net out of qualifying earnings through
negative adjustment entries. The lifecycle is persisted as pending → qualified →
funded/payable → paid, with `fundedAt`/`payableAt` timestamps. There are no
multi-level cascades.

### 14.5 Milestones and rewards

Milestones are based on lifetime verified **ad earnings** (the user's 55%
share, in micro-dollars), not view counts, so a milestone's cost is tied to the
revenue that funds it. The seeded plan is a sticker pack at $5 (about $1 landed
cost), a T-shirt at $25 (about $15) and a hoodie at $75 (about $42).

The economics model lives in `packages/shared/src/economics.ts`:

- When a user has earned E, advertisers paid E × 100/55 and the platform kept
  E × 45/55. At $5 earned the platform has $4.09, not 45% × $5.
- Starter cost is planned at the worst case: $0.50 welcome + $0.50 referred +
  $0.50 first referrer tier = $1.50.
- At every milestone threshold, the platform share must cover the starter cost
  and every reward unlocked so far with at least **$0.50** left over
  (`MIN_REWARD_MARGIN_MICRO`). Hosting, review time and payout fees are not
  modelled; the margin is there to absorb them.
- The seeded plan keeps $1.59 at $5, $2.95 at $25 and $1.86 at $75. At $25 a
  T-shirt can cost up to $17.45. A hoodie at $50 would have to cost $22.91 or
  less, which is why it is seeded at $75.
- The admin API refuses to activate or reprice a milestone into a plan that
  breaks the margin (409 `milestone_unprofitable`).

Digital and physical rewards are supported; physical rewards are seeded
`paused` until fulfillment and unit economics are verified, and a claim cannot
be submitted while paused. Claims are
reviewed by an operator and carry shipping details only for physical rewards.
The address is structured (name, street, city, region, postal code, country,
optional phone), sealed with AES-256-GCM before it is stored, revealed to an
operator only by an explicit, audited, rate-limited action, and deleted once
the claim is shipped or rejected. Claims fail closed when no encryption key is
configured.
Rewards are recognition, not a replacement for the 55% earnings share.
They are presented as free gifts unlocked by earnings: claiming one never
deducts from the balance, and the reward path fills green up to the member's
current position.

### 14.6 Advertiser intelligence and education

Advertisers get an honest reach estimate (insufficient sample returns
`insufficient_network_data`), hourly delivery, creative recommendations tied to
observed completion/hover/CTR signals, and an A/B comparison that refuses to
declare a winner below 100 views per side or below 90% confidence. Advertisers
may submit educational insights, but these are free contributions: Laya is
advisory, human review is mandatory, and no impression or billing is created.
An advertiser education page documents inventory, verification, targeting,
creative rules, and contribution policy.

### 14.7 Moderation and privacy

Policy checks still run before Laya, Laya failures still fail closed, and a
classifier outage never approves or rejects an insight or campaign: Laya only
advises, and an admin records every final decision. Raw IPs remain
unavailable to these surfaces; targeting uses only user-selected or in-product
interest signals.
