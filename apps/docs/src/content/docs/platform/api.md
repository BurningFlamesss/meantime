---
title: API reference
description: The MeanTime HTTP API, grouped by who calls it.
---

The API is a JSON-over-HTTP service at `https://api.meantime.tech` (or
`http://localhost:3001` locally). This page lists its routes. The request and
response types live in `packages/shared`.

## Conventions

- **Authentication.** Send `Authorization: Bearer <accessToken>`. Members
  and advertisers have separate sessions; `/auth/refresh` and
  `/advertiser/refresh` swap a refresh token for a new pair.
- **Money** is an integer number of micro-dollars (`$1 = 1,000,000`) in
  fields ending in `Micro`. Some, such as ad bids, are sent as strings so
  large values keep their precision.
- **Errors** look like `{ "error": "<code>" }`. A body that fails validation
  returns `400 validation_failed`. Unexpected failures return
  `500 internal_error` without a stack trace.
- **Rate limits.** Sign-up, sign-in and other sensitive routes are
  rate-limited per address or account and return `429` when you go over.
  The counters are shared across API instances through Redis when it is up,
  and fall back to each process on its own when it is not.

## Health

| Method | Path | |
|---|---|---|
| GET | `/health` | Liveness check. |

## Member accounts

| Method | Path | |
|---|---|---|
| POST | `/auth/register` | Create an account. Accepts an optional referral code. |
| POST | `/auth/login` | Sign in. With two-step sign-in on, a correct password returns `{ mfaRequired: true, mfaToken }` instead of tokens. |
| POST | `/auth/mfa/verify` | Second step: `mfaToken` (valid 5 minutes) plus a 6-digit authenticator code or a recovery code. Returns the session. Rate-limited per address and per account. |
| POST | `/auth/logout` | Revoke the session. |
| POST | `/auth/refresh` | Rotate tokens. Each refresh token works once: presenting an already-rotated token more than 30 seconds after its rotation ends every session on that device (or on the account, if the token had no device). |
| POST | `/auth/verify-email` | Confirm an email address. |
| POST | `/auth/resend-verification` | Send the verification email again. |
| POST | `/auth/request-password-reset` | Email a reset link. |
| POST | `/auth/reset-password` | Set a new password with a reset token. |
| GET | `/me/mfa` | Two-step sign-in status and recovery codes left. |
| POST | `/me/mfa/enroll` | Start enrolment: returns the secret, an `otpauth://` URI and a QR code. Nothing is on until confirmed. |
| POST | `/me/mfa/confirm` | Confirm with a code from the app. Turns two-step on, returns 10 one-time recovery codes and emails the member. |
| POST | `/me/mfa/recovery-codes` | Replace the recovery codes; needs a current code. |
| POST | `/me/mfa/disable` | Turn two-step off; needs the password and a code. Emails the member. |

## Extension

| Method | Path | |
|---|---|---|
| POST | `/ads/prefetch` | Fetch a batch of ads, each with a signed single-use lease. |
| POST | `/ads/validate-leases` | Check which cached leases are still valid. |
| POST | `/ads/click` | Record a click on a leased ad. A click counts toward click-through rate only once its view is verified. |
| POST | `/telemetry/batch` | Report viewing time. The server decides what counts as verified. |
| GET | `/me/insights/next` | The next insight in the daily queue. |
| POST | `/me/insights/:id/delivered` | Mark an insight as shown. |

## Member data

| Method | Path | |
|---|---|---|
| GET | `/me/state` | Everything the web app needs in one call. Each ad event's `status` is a public view outcome: `credited`, `too_short`, `no_input`, `no_reply`, `expired`, `duplicate`, `campaign_ended`, `under_review`, `reversed` or `not_counted` (see `VIEW_OUTCOMES` in `packages/shared`). Insight events have `status: "insight"`. |
| GET | `/me/balance` | Pending, available, and lifetime totals. |
| GET | `/me/impressions` | Recent ad views. |
| GET | `/me/impressions/summary` | Lifetime totals over every verified view: `{ verifiedViews, verifiedSeconds }`. |
| GET | `/me/referrals` | Your referral code and referrals. |
| GET, PATCH | `/me/settings` | Account settings. |
| PUT | `/me/extension-settings` | Mode, placement, display mode, and sites. |
| GET | `/me/interests` | Declared and suggested interests. |
| PUT | `/me/interests/declared` | Replace your chosen interests. |
| POST | `/me/interests/toggle` | Add or remove one interest. |
| POST, DELETE | `/me/interests/discovered` | Accept or remove a suggested interest. |
| POST | `/me/interests/reset` | Clear suggested interests. |
| GET | `/me/rewards` | Milestones (thresholds in micro-dollars of verified ad earnings) and your lifetime ad earnings. |
| POST | `/me/rewards/:milestoneId/claim` | Claim a milestone you've reached. |
| GET | `/me/notifications` | Your newest 30 notifications and the unread count. |
| POST | `/me/notifications/read` | Mark notifications read: `{ "ids": [...] }` or `{ "all": true }`. |

## Insights

| Method | Path | |
|---|---|---|
| GET | `/me/insights/history` | Insights you've seen. |
| GET, PATCH | `/me/insights/preferences` | Insight topics, a daily maximum, and whether sponsored insights appear. |
| POST | `/me/insights/:id/read` | Mark as read. |
| POST | `/me/insights/:id/click` | Record a source-link click. |
| POST | `/me/insights/:id/action` | Upvote, bookmark, mark as read, or open the source. |
| POST | `/me/insights/submit` | Submit an insight for review. |

## Payouts and tasks

| Method | Path | |
|---|---|---|
| PUT | `/me/payouts/destination` | Save a payout destination. |
| PUT | `/me/payouts/settings` | Choose the payout method. |
| POST | `/payouts/request` | Request a payout of your available balance. |
| POST | `/tasks/presign` | Get an upload URL for a task screenshot. |
| POST | `/tasks/submit` | Submit a social task for review. |
| GET | `/tasks/mine` | Your task submissions. |

## Advertisers

| Method | Path | |
|---|---|---|
| POST | `/advertiser/register`, `/advertiser/login`, `/advertiser/logout`, `/advertiser/refresh` | Advertiser sessions. Login answers `{ mfaRequired, mfaToken }` when two-step sign-in is on. |
| POST | `/advertiser/mfa/verify` | Second step of an advertiser sign-in, as `/auth/mfa/verify`. |
| GET, POST | `/advertiser/me/mfa`, `/advertiser/me/mfa/enroll`, `/advertiser/me/mfa/confirm`, `/advertiser/me/mfa/recovery-codes`, `/advertiser/me/mfa/disable` | The advertiser's own two-step sign-in, same shapes as the member routes. |
| GET, POST | `/advertiser/campaigns` | List or create campaigns. An optional `logoDataUrl` takes a PNG, JPEG or WebP data URL of at most 24 KB. |
| PUT, DELETE | `/advertiser/campaigns/:id` | Edit or delete a campaign. Leave out `logoDataUrl` to keep the logo, or send `null` to remove it. An edit returns the campaign to review. |
| POST | `/advertiser/campaigns/:id/pause`, `/resume` | Stop or restart delivery of an approved campaign (`active` ↔ `paused`) without a new review. Any other state returns `409 invalid_status`. |
| POST | `/advertiser/campaigns/:id/activate` | Start a campaign once an admin has approved it. |
| GET, POST | `/advertiser/campaigns/:id/variants` | List or add A/B variants. |
| GET | `/advertiser/campaigns/:id/stats`, `…/analytics`, `…/hourly`, `…/experiment`, `…/recommendations` | Campaign performance. `stats` and `analytics` include `filtered: { total, byOutcome: [{ outcome, count }] }`, the views that were not charged grouped by public outcome. Fraud rule names are never returned. |
| GET, POST | `/advertiser/funds` | Balance, spend, top-up requests and the payment `rails` that are on, or request a bank / wire / `nepal_qr` top-up (`amountMicro`, `method`, optional `campaignId` of one of your campaigns, optional `payerReference`). Returns an `MT-` reference to quote on the payment; a `nepal_qr` request also carries the rupee amount. |
| POST | `/advertiser/funds/checkout` | Card top-up (`amountMicro`, optional `campaignId`). Returns the Stripe Checkout `url`; the balance is credited from Stripe's webhook, not the redirect. `503 stripe_unavailable` when cards are off. |
| POST | `/advertiser/funds/:id/paid` | Record the wallet or bank transaction ID (`payerReference`) for a QR or bank top-up you have paid. It helps the team find the payment; it does not credit anything. |
| POST | `/advertiser/funds/:id/cancel` | Cancel a top-up that is still awaiting payment. An open card checkout is closed at Stripe too (`409 payment_in_progress` if it was already paid). |
| POST | `/webhooks/stripe` | Stripe only. Checkout events, verified by the `Stripe-Signature` header. |
| GET, POST | `/advertiser/notifications`, `/advertiser/notifications/read` | The advertiser's own inbox, same shapes as the member one. |
| GET | `/advertiser/estimate` | Estimate reach for a bid and budget. |
| GET, POST | `/advertiser/insights` | Sponsored insights. |
| GET | `/advertiser/insights/analytics` | Insight performance. |

## Public

No sign-in needed.

| Method | Path | |
|---|---|---|
| GET | `/public/insights` | Approved insights. |
| GET | `/public/rewards` | Active reward milestones. |

## Admin

Admin routes take an operator session in the `x-admin-session` header, not a
bearer token. An operator opens one with their key and an authenticator code;
the key alone opens nothing. `ADMIN_API_KEY` and `REVIEW_API_KEY` each hold a
comma-separated list, one key per person, so one person's key can be revoked
without rotating the rest. A key may not appear in both lists.

Sign-in, the only routes that take the key itself (`x-admin-key` header):

| Method | Path | |
|---|---|---|
| POST | `/admin/mfa/status` | Whether the key has an authenticator yet, with its `role` and `keyId`. |
| POST | `/admin/mfa/enroll` | First sign-in only: a new secret, `otpauth://` URI and QR code. `409 mfa_already_enrolled` once one is confirmed. |
| POST | `/admin/mfa/confirm` | Confirm the first code. Returns 10 recovery codes and a session, audit-logs `operator_mfa_enrolled` and emails `OPS_ALERT_EMAIL`. |
| POST | `/admin/session` | Key plus `code` (6 digits or a recovery code). Returns `{ token, expiresAt, role, keyId }`, valid 8 hours. `403 mfa_enrollment_required` before enrolment, `401 invalid_mfa_code` for a wrong or reused code. 10 tries per 10 minutes per key. |

The first sign-in with a key enrols its authenticator (trust on first use),
so hand a key over only to its owner and have them sign in straight away; the
alert email shows when any key enrols. Only the token's SHA-256 is stored, and
a session dies when it expires, when it is ended, or when its key leaves the
lists.

- **Admin keys** reach every route below.
- **Reviewer keys** reach moderation only: `GET /admin/whoami`,
  `/admin/queue`, `GET /admin/campaigns`, `GET /admin/insights`, and the
  review routes for campaigns, variants, tasks and insights. Every other route
  answers `403 admin_role_required`. For a reviewer key the queue's `payouts`
  and `funds` lists are always empty.

A bad key gets `401 invalid_admin_key`; a guarded route without a live
session gets `401 operator_session_required` or `operator_session_expired`.
With both lists empty, every admin route returns `503 admin_disabled`. Each
decision in `fraud_logs` records `actorRole` and `actorKeyId`, a short
fingerprint of the key (never the key itself), so you can tell who decided
what.

| Method | Path | |
|---|---|---|
| GET | `/admin/whoami` | The session's `role` (`admin` or `review`) and `keyId` fingerprint. |
| POST | `/admin/session/end` | End this session (the console's **Lock**). |
| POST | `/admin/mfa/reset` | Admin only. Remove an authenticator so its owner can enrol again: `kind` (`user`, `advertiser` or `operator`), `id` (an account id or sign-in email, or a key id) and an optional `notes`. Ends an operator key's sessions; emails a member or advertiser. `404 no_factor`, `409 email_ambiguous`, and `400 cannot_reset_own_factor` for your own key. |
| GET | `/admin/queue` | Everything waiting for review. |
| POST | `/admin/campaigns/:id/review`, `/admin/variants/:id/review`, `/admin/insights/:id/review`, `/admin/tasks/:id/review` | Approve or reject (reviewer keys allowed). Approving a task proof pays the member, so it needs the admin role; a reviewer can only reject, and taking back an approved task also needs admin. A decision on an already-resolved task returns 409 `already_resolved`. |
| POST | `/admin/rewards/:id/review` | Approve or reject a merch claim (admin only). |
| POST | `/admin/payouts/:id/review`, `/admin/payouts/:id/settle` | Approve or reject a payout, then record the processor reference once it's paid. Only an `approved` payout can be settled. |
| POST | `/admin/payouts/:id/fail` | Mark an approved payout that could not be sent as failed, with a `reason`. Refunds the debit to the member's balance and notifies them. `409 payout_not_failable` for any other status. |
| GET | `/admin/funds` | Advertiser top-up requests. |
| POST | `/admin/funds/:id/review` | Approve a QR or bank top-up (with the statement's `receiptReference`) to credit the advertiser's balance, or reject. Card top-ups are credited by the webhook only and return 409 `card_credited_by_webhook`. |
| GET | `/admin/overview` | Queue counts, reserve health, and `ledgerCheck`: the last scheduled reconciliation on this instance (`checkedAt`, `balanced`, `unbalancedGroupCount`, `overallSumMicro`, `error`), or `null` before the first run. |
| POST | `/admin/rewards/:id/shipping` | Reveal a claim's shipping address. Rate-limited, logged, and never cached. |
| POST | `/admin/impressions/:id/reverse` | Reverse a fraudulent view. Refunds the advertiser exactly what the view was charged, takes back the member's share, and re-locks starter and referral bonuses the view had vested. |
| GET | `/admin/milestones` | Every milestone with its margin check against the live plan. |
| POST | `/admin/milestones/:id/status` | Activate, pause, or retire a milestone. Activation is refused with 409 `milestone_unprofitable` if the plan would keep less than $0.50 at any checkpoint. |
| POST | `/admin/milestones/:id/pricing` | Change `requiredEarningsMicro`, `estimatedCostMicro` or `bonusMicro`. The same 409 applies while the milestone is active. |
| GET | `/admin/campaigns`, `/admin/insights`, `/admin/payouts`, `/admin/referrals`, `/admin/rewards` | Review lists. |
| GET | `/admin/ledger/reconcile` | Check that the ledger sums to zero, overall and per transaction group, on one read-only snapshot. Returns 409 with the same body when it does not. |
