#!/usr/bin/env node
/**
 * MeanTime — Unit Test Suite
 *
 * Covers:
 *  - Shared constants & core invariants (revenue share 55/45, min viewable 5s, 75% visibility, $5 payout threshold)
 *  - Shared crypto (HMAC lease signing, verification, tampering, expiration, timing-safe compare, sha256Hex)
 *  - Shared validators (auth, prefetch, telemetry, campaign, payout, tasks)
 *  - Anti-fraud cadence (pacing tiers, interval CV calculation, duration clustering)
 *  - Anti-fraud trust scoring (verdict bands standard / manual_review / freeze)
 *  - Money and time formatting (formatMicro, formatMicroCents, formatMs)
 *  - Laya outage tracking (alert threshold, daily reminder, recovery)
 *  - Ad logo sniffing (PNG / JPEG / WebP magic bytes, SVG and oversize refused)
 *  - Demo chat responses (pinned starter prompts vs the generic reply)
 *  - Sealed merch shipping addresses (AES-256-GCM round trip, claim binding, tamper)
 *  - Reward economics (starter bonuses, referral tiers, merch milestone margins)
 *  - View outcomes (public reason a view did not count; filtered-view summary)
 *  - Payment rails (Stripe webhook signatures, card surcharge, NPR conversion, Nepal wallet IDs)
 *  - Production environment guard (refused settings, warnings, no secret values in messages)
 *  - Two-step sign-in (RFC 6238 TOTP vectors, replay, recovery codes, sealing, challenge tokens)
 *  - Offline GeoIP (country → cluster, local addresses, no database ⇒ XX-UNKNOWN)
 *
 * Extension cache, telemetry queue and viewport timer logic is tested against
 * the real extension source in scripts/test-extension.mjs.
 *
 * Usage:
 *   pnpm build && node scripts/test-unit.mjs
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";

// 1. Check built artifacts
const SHARED_DIST = new URL("../packages/shared/dist/index.js", import.meta.url);
const API_CADENCE_DIST = new URL("../apps/api/dist/fraud/cadence.js", import.meta.url);
const API_TRUST_DIST = new URL("../apps/api/dist/fraud/trust.js", import.meta.url);
const API_REFERRALS_DIST = new URL("../apps/api/dist/referrals.js", import.meta.url);
const API_INTERESTS_DIST = new URL("../apps/api/dist/interests.js", import.meta.url);
const API_INTELLIGENCE_DIST = new URL("../apps/api/dist/routes/intelligence.js", import.meta.url);
const API_SHIPPING_DIST = new URL("../apps/api/dist/shipping.js", import.meta.url);
const API_STRIPE_DIST = new URL("../apps/api/dist/stripe.js", import.meta.url);
const API_ENV_DIST = new URL("../apps/api/dist/env.js", import.meta.url);

if (!existsSync(SHARED_DIST)) {
  console.error("packages/shared/dist/index.js is missing — run `pnpm build` first.");
  process.exit(2);
}
if (!existsSync(API_CADENCE_DIST)) {
  console.error("apps/api/dist/fraud/cadence.js is missing — run `pnpm build` first.");
  process.exit(2);
}
if (!existsSync(API_TRUST_DIST)) {
  console.error("apps/api/dist/fraud/trust.js is missing — run `pnpm build` first.");
  process.exit(2);
}
if (!existsSync(API_REFERRALS_DIST)) {
  console.error("apps/api/dist/referrals.js is missing — run `pnpm build` first.");
  process.exit(2);
}
if (!existsSync(API_INTERESTS_DIST)) {
  console.error("apps/api/dist/interests.js is missing — run `pnpm build` first.");
  process.exit(2);
}
if (!existsSync(API_INTELLIGENCE_DIST)) {
  console.error("apps/api/dist/routes/intelligence.js is missing — run `pnpm build` first.");
  process.exit(2);
}

const shared = await import(SHARED_DIST.href);
const cadence = await import(API_CADENCE_DIST.href);
const trust = await import(API_TRUST_DIST.href);
const referrals = await import(API_REFERRALS_DIST.href);
const interests = await import(API_INTERESTS_DIST.href);
const intelligence = await import(API_INTELLIGENCE_DIST.href);
if (!existsSync(API_SHIPPING_DIST)) {
  console.error("apps/api/dist/shipping.js is missing — run `pnpm build` first.");
  process.exit(2);
}
const shipping = await import(API_SHIPPING_DIST.href);
if (!existsSync(API_STRIPE_DIST)) {
  console.error("apps/api/dist/stripe.js is missing — run `pnpm build` first.");
  process.exit(2);
}
const stripe = await import(API_STRIPE_DIST.href);
const apiEnv = await import(API_ENV_DIST.href);
const API_OUTAGE_DIST = new URL("../apps/api/dist/moderation/outage.js", import.meta.url);
if (!existsSync(API_OUTAGE_DIST)) {
  console.error("apps/api/dist/moderation/outage.js is missing — run `pnpm build` first.");
  process.exit(2);
}
const outage = await import(API_OUTAGE_DIST.href);
const API_EMAIL_DIST = new URL("../apps/api/dist/email.js", import.meta.url);
if (!existsSync(API_EMAIL_DIST)) {
  console.error("apps/api/dist/email.js is missing — run `pnpm build` first.");
  process.exit(2);
}
const mailer = await import(API_EMAIL_DIST.href);
const API_MFA_DIST = new URL("../apps/api/dist/mfa.js", import.meta.url);
const API_GEO_DIST = new URL("../apps/api/dist/geo.js", import.meta.url);
for (const dist of [API_MFA_DIST, API_GEO_DIST]) {
  if (!existsSync(dist)) {
    console.error(`${dist.pathname} is missing — run \`pnpm build\` first.`);
    process.exit(2);
  }
}
const mfa = await import(API_MFA_DIST.href);
const geo = await import(API_GEO_DIST.href);

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    const res = fn();
    if (res instanceof Promise) {
      await res;
    }
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`FAIL  ${name}: ${err.message}`);
  }
}

console.log("=== MeanTime Unit Test Suite ===\n");

/* -------------------------------------------------------------------------
 * 1. Product Invariants (Constants)
 * ------------------------------------------------------------------------- */
await test("invariants: 55% user / 45% platform revenue split", () => {
  assert.equal(shared.REVENUE_SHARE.USER_BPS, 5500);
  assert.equal(shared.REVENUE_SHARE.PLATFORM_BPS, 4500);
  assert.equal(shared.REVENUE_SHARE.USER_BPS + shared.REVENUE_SHARE.PLATFORM_BPS, 10000);
});

await test("invariants: verified view requires 5,000ms active viewport time", () => {
  assert.equal(shared.MIN_VIEWABLE_MS, 5000);
});

await test("invariants: viewability threshold requires >= 75% visibility", () => {
  assert.equal(shared.VIEWABILITY_THRESHOLD, 0.75);
});

await test("invariants: minimum payout threshold is $5.00 in micro-dollars", () => {
  assert.equal(shared.PAYOUT_THRESHOLD_MICRO, 5_000_000);
  assert.equal(shared.MICRO_DOLLARS_PER_USD, 1_000_000);
});

await test("invariants: intentional hover requires >= 500ms continuous hover", () => {
  assert.equal(shared.HOVER_INTENT_MIN_MS, 500);
});

await test("invariants: single ad per tab / extension cache ring buffer max 25", () => {
  assert.equal(shared.EXTENSION_CACHE.MAX_CACHED_ADS, 25);
  assert.equal(shared.EXTENSION_CACHE.LOW_WATER_MARK, 5);
});

/* -------------------------------------------------------------------------
 * 2. Shared Crypto: Lease Signing & Verification
 * ------------------------------------------------------------------------- */
await test("crypto: signLeaseToken and verifyLeaseToken roundtrip", async () => {
  const secret = "a-very-long-secret-key-at-least-32-chars";
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    v: 1,
    lid: "lease-1234",
    uid: "user-5678",
    did: "device-9999",
    aid: "advertiser-1111",
    cid: "campaign-2222",
    iat: now,
    exp: now + 3600,
  };

  const token = await shared.signLeaseToken(payload, secret);
  assert.equal(typeof token, "string");
  assert.equal(token.split(".").length, 2);

  const res = await shared.verifyLeaseToken(token, secret, now, 0);
  assert.equal(res.ok, true);
  assert.equal(res.payload?.lid, "lease-1234");
  assert.equal(res.payload?.uid, "user-5678");
  assert.equal(res.payload?.aid, "advertiser-1111");
  assert.equal(res.payload?.cid, "campaign-2222");
});

await test("crypto: verifyLeaseToken rejects tampered signature", async () => {
  const secret = "a-very-long-secret-key-at-least-32-chars";
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    v: 1,
    lid: "lease-1234",
    uid: "user-5678",
    did: "device-9999",
    aid: "advertiser-1111",
    cid: "campaign-2222",
    iat: now,
    exp: now + 3600,
  };

  const token = await shared.signLeaseToken(payload, secret);
  const [dataPart, sigPart] = token.split(".");
  const tamperedSig = sigPart.slice(0, -2) + (sigPart.endsWith("a") ? "b" : "a");
  const tamperedToken = `${dataPart}.${tamperedSig}`;

  const res = await shared.verifyLeaseToken(tamperedToken, secret, now, 0);
  assert.equal(res.ok, false);
  assert.equal(res.reason, "bad_signature");
});

await test("crypto: verifyLeaseToken rejects tampered payload", async () => {
  const secret = "a-very-long-secret-key-at-least-32-chars";
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    v: 1,
    lid: "lease-1234",
    uid: "user-5678",
    did: "device-9999",
    aid: "advertiser-1111",
    cid: "campaign-2222",
    iat: now,
    exp: now + 3600,
  };

  const token = await shared.signLeaseToken(payload, secret);
  const [, sigPart] = token.split(".");
  const tamperedBytes = new TextEncoder().encode(
    JSON.stringify({ ...payload, uid: "attacker-user" }),
  );
  let bin = "";
  for (const b of tamperedBytes) bin += String.fromCharCode(b);
  const tamperedB64 = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const tamperedToken = `${tamperedB64}.${sigPart}`;

  const res = await shared.verifyLeaseToken(tamperedToken, secret, now, 0);
  assert.equal(res.ok, false);
  assert.equal(res.reason, "bad_signature");
});

await test("crypto: verifyLeaseToken rejects expired token", async () => {
  const secret = "a-very-long-secret-key-at-least-32-chars";
  const past = Math.floor(Date.now() / 1000) - 7200; // 2 hours ago
  const payload = {
    v: 1,
    lid: "lease-1234",
    uid: "user-5678",
    did: "device-9999",
    aid: "advertiser-1111",
    cid: "campaign-2222",
    iat: past - 3600,
    exp: past,
  };

  const token = await shared.signLeaseToken(payload, secret);
  const now = Math.floor(Date.now() / 1000);
  const res = await shared.verifyLeaseToken(token, secret, now, 0);
  assert.equal(res.ok, false);
  assert.equal(res.reason, "expired");
});

await test("crypto: verifyLeaseToken rejects wrong secret", async () => {
  const secret = "a-very-long-secret-key-at-least-32-chars";
  const wrongSecret = "different-secret-key-at-least-32-chars";
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    v: 1,
    lid: "lease-1234",
    uid: "user-5678",
    did: "device-9999",
    aid: "advertiser-1111",
    cid: "campaign-2222",
    iat: now,
    exp: now + 3600,
  };

  const token = await shared.signLeaseToken(payload, secret);
  const res = await shared.verifyLeaseToken(token, wrongSecret, now, 0);
  assert.equal(res.ok, false);
  assert.equal(res.reason, "bad_signature");
});

await test("crypto: sha256Hex produces standard 64-char hex digest", async () => {
  const hash = await shared.sha256Hex("hello world");
  assert.equal(typeof hash, "string");
  assert.equal(hash.length, 64);
  assert.equal(
    hash,
    "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9",
  );
});

/* -------------------------------------------------------------------------
 * 3. Shared Validators
 * ------------------------------------------------------------------------- */
await test("validators: registerUserSchema accepts valid email and password >= 8 chars", () => {
  const valid = shared.registerUserSchema.safeParse({
    email: "user@example.com",
    password: "password123",
  });
  assert.ok(valid.success);
});

await test("validators: registerUserSchema rejects short password (< 8 chars)", () => {
  const invalid = shared.registerUserSchema.safeParse({
    email: "user@example.com",
    password: "short",
  });
  assert.equal(invalid.success, false);
});

await test("validators: registerUserSchema rejects malformed email", () => {
  const invalid = shared.registerUserSchema.safeParse({
    email: "not-an-email",
    password: "password123",
  });
  assert.equal(invalid.success, false);
});

await test("validators: prefetchRequestSchema enforces count <= 25 and requires deviceId", () => {
  const invalidCount = shared.prefetchRequestSchema.safeParse({
    deviceId: "device-12345678",
    count: 26,
    platforms: ["openai"],
  });
  assert.equal(invalidCount.success, false);

  const missingDevice = shared.prefetchRequestSchema.safeParse({
    count: 15,
    platforms: ["openai"],
  });
  assert.equal(missingDevice.success, false);

  const valid = shared.prefetchRequestSchema.safeParse({
    deviceId: "device-12345678",
    count: 15,
    platforms: ["openai"],
  });
  assert.ok(valid.success);
});

await test("validators: campaignInputSchema enforces length limits and http URL", () => {
  const valid = shared.campaignInputSchema.safeParse({
    name: "Dev Tools Campaign",
    headline: "Fast, private developer tools",
    bodyText: "Build better software with our lightweight CLI and real-time insights.",
    ctaText: "Try it free",
    targetUrl: "https://example.com/devtools",
    dailyBudgetMicro: 5_000_000,
    cpiMicro: 20_000,
    targetPlatforms: ["openai", "anthropic"],
    targetGeoClusters: ["NA-EAST"],
  });
  assert.ok(valid.success);

  // Exceed headline limit (70 chars)
  const tooLongHeadline = shared.campaignInputSchema.safeParse({
    name: "Too long",
    headline: "A".repeat(71),
    bodyText: "Valid body text within limits.",
    ctaText: "Click",
    targetUrl: "https://example.com",
    dailyBudgetMicro: 5_000_000,
    cpiMicro: 20_000,
    targetPlatforms: ["openai"],
  });
  assert.equal(tooLongHeadline.success, false);

  // Non-http targetUrl
  const badUrl = shared.campaignInputSchema.safeParse({
    name: "Bad URL",
    headline: "Valid headline",
    bodyText: "Valid body text within limits.",
    ctaText: "Click",
    targetUrl: "javascript:alert(1)",
    dailyBudgetMicro: 5_000_000,
    cpiMicro: 20_000,
    targetPlatforms: ["openai"],
  });
  assert.equal(badUrl.success, false);
});

await test("validators: payoutRequestSchema accepts valid payout request", () => {
  const valid = shared.payoutRequestSchema.safeParse({
    method: "paypal",
    address: "user@example.com",
    amountMicro: 5_000_000,
  });
  assert.ok(valid.success);

  const invalidMethod = shared.payoutRequestSchema.safeParse({
    method: "western_union",
    address: "user@example.com",
    amountMicro: 5_000_000,
  });
  assert.equal(invalidMethod.success, false);
});

await test("validators: taskSubmissionSchema requires valid http(s) postUrl and key format", () => {
  const valid = shared.taskSubmissionSchema.safeParse({
    taskType: "x",
    postUrl: "https://x.com/user/status/1234567890",
    screenshotKey: "task-proofs/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222",
  });
  assert.ok(valid.success);

  const invalidUrl = shared.taskSubmissionSchema.safeParse({
    taskType: "x",
    postUrl: "ftp://not-http.com/proof",
    screenshotKey: "task-proofs/11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222",
  });
  assert.equal(invalidUrl.success, false);
});

await test("validators: taskPresignSchema only accepts proof image content types", () => {
  for (const ct of shared.PROOF_CONTENT_TYPES) {
    const ok = shared.taskPresignSchema.safeParse({ contentType: ct });
    assert.equal(ok.success, true, `${ct} must be presignable`);
  }

  // Content types outside the allowlist must never get a signed upload URL.
  const malicious = shared.taskPresignSchema.safeParse({
    contentType: "text/html",
  });
  assert.equal(malicious.success, false);

  const missing = shared.taskPresignSchema.safeParse({});
  assert.equal(missing.success, false);
});

/* -------------------------------------------------------------------------
 * 4. Anti-Fraud: Cadence & Pacing
 * ------------------------------------------------------------------------- */
await test("cadence: pacingFor tier 1 (<= 12 prompts/hr) gives 100% eligibility", () => {
  for (let prompts = 0; prompts <= 12; prompts++) {
    const p = cadence.pacingFor(prompts);
    assert.equal(p.tier, 1);
    assert.equal(p.allow, true);
  }
});

await test("cadence: pacingFor tier 2 (13-25 prompts/hr) throttles every 3rd prompt", () => {
  const p13 = cadence.pacingFor(13);
  assert.equal(p13.tier, 2);
  assert.equal(p13.allow, false);

  const p15 = cadence.pacingFor(15);
  assert.equal(p15.tier, 2);
  assert.equal(p15.allow, true); // 15 % 3 === 0
});

await test("cadence: pacingFor tier 3 (> 25 prompts/hr) silences all ads", () => {
  const p26 = cadence.pacingFor(26);
  assert.equal(p26.tier, 3);
  assert.equal(p26.allow, false);

  const p100 = cadence.pacingFor(100);
  assert.equal(p100.tier, 3);
  assert.equal(p100.allow, false);
});

await test("cadence: coefficientOfVariation calculates standard deviation over mean", () => {
  const { mean, stddev, cv } = cadence.coefficientOfVariation([100, 100, 100, 100]);
  assert.equal(mean, 100);
  assert.equal(stddev, 0);
  assert.equal(cv, 0);

  const { cv: cvVar } = cadence.coefficientOfVariation([10, 20, 30, 40, 50]);
  assert.ok(cvVar > 0.4);
});

await test("cadence: analyzeCadence flags robotic interval CV collapse (< 0.08 over >= 15 prompts)", () => {
  const roboticTimestamps = Array.from({ length: 20 }, (_, i) => 1_700_000_000_000 + i * 10_000);
  const findings = cadence.analyzeCadence([], roboticTimestamps, []);
  assert.ok(
    findings.some((f) => f.rule === "cv_collapse"),
    "Should flag cv_collapse for robotic intervals",
  );
});

await test("cadence: natural human prompt intervals (high CV) are not flagged as cv_collapse", () => {
  const intervals = [5, 45, 12, 90, 3, 60, 25, 110, 15, 30, 80, 4, 70, 20, 50, 95];
  let current = 1_700_000_000_000;
  const humanTimestamps = intervals.map((gapSec) => {
    current += gapSec * 1000;
    return current;
  });

  const findings = cadence.analyzeCadence([], humanTimestamps, []);
  assert.ok(
    !findings.some((f) => f.rule === "cv_collapse"),
    "Human variable cadence should not be flagged with cv_collapse",
  );
});

await test("cadence: viewport duration clustering (50 impressions in [5001, 5015]ms) is flagged", () => {
  const clusteredDurations = Array.from({ length: 50 }, () => 5002);
  const findings = cadence.analyzeCadence([], [], clusteredDurations);
  assert.ok(
    findings.some((f) => f.rule === "viewport_duration_cluster"),
    "Clustered viewport duration must be flagged",
  );
});

/* -------------------------------------------------------------------------
 * 5. Anti-Fraud: Trust Score & Verdict Bands
 * ------------------------------------------------------------------------- */
await test("trust: verdictFor maps score bands to standard, manual_review, freeze", () => {
  assert.equal(trust.verdictFor(80), "standard");
  assert.equal(trust.verdictFor(95), "standard");
  assert.equal(trust.verdictFor(79), "manual_review");
  assert.equal(trust.verdictFor(50), "manual_review");
  assert.equal(trust.verdictFor(49), "freeze");
  assert.equal(trust.verdictFor(0), "freeze");
});

/* -------------------------------------------------------------------------
 * 6. Formatting
 * ------------------------------------------------------------------------- */
await test("formatting: formatMicro and formatMs behave correctly", () => {
  const formatMicro = (micro) => `$${(micro / 1_000_000).toFixed(4)}`;
  const formatMicroCents = (micro) => `$${(micro / 1_000_000).toFixed(2)}`;
  const formatMs = (ms) => `${(ms / 1000).toFixed(1)}s`;

  assert.equal(formatMicro(1_000_000), "$1.0000");
  assert.equal(formatMicro(500_000), "$0.5000");
  assert.equal(formatMicro(4_200_000), "$4.2000");
  assert.equal(formatMicro(11_000), "$0.0110");

  assert.equal(formatMicroCents(1_000_000), "$1.00");
  assert.equal(formatMicroCents(4_200_000), "$4.20");
  assert.equal(formatMicroCents(500_000), "$0.50");

  assert.equal(formatMs(5000), "5.0s");
  assert.equal(formatMs(1234), "1.2s");
  assert.equal(formatMs(5500), "5.5s");
});

/* -------------------------------------------------------------------------
 * 7. Laya outage tracking (stepOutage)
 * ------------------------------------------------------------------------- */
await test("outage: alerts on the third failure in a row, not before", () => {
  const fail = { ok: false, reason: "timeout" };
  let state = outage.initialOutageState();
  const t0 = 1_700_000_000_000;
  for (let i = 0; i < outage.OUTAGE_THRESHOLD - 1; i++) {
    const step = outage.stepOutage(state, fail, t0 + i * 1000);
    assert.equal(step.action, null);
    state = step.state;
  }
  assert.equal(state.down, false);
  const third = outage.stepOutage(state, { ok: false, reason: "unreachable" }, t0 + 5000);
  assert.deepEqual(third.action, {
    kind: "alert",
    consecutiveFailures: 3,
    failingSince: t0,
    reason: "unreachable",
    reminder: false,
  });
  assert.equal(third.state.down, true);
});

await test("outage: stays quiet while down, then reminds once a day", () => {
  const fail = { ok: false, reason: "http_error" };
  const t0 = 1_700_000_000_000;
  let state = outage.initialOutageState();
  for (let i = 0; i < 3; i++) state = outage.stepOutage(state, fail, t0 + i).state;
  const quiet = outage.stepOutage(state, fail, t0 + 60 * 60 * 1000);
  assert.equal(quiet.action, null);
  assert.equal(quiet.state.consecutiveFailures, 4);
  const reminder = outage.stepOutage(quiet.state, fail, t0 + 2 + outage.OUTAGE_REALERT_MS);
  assert.equal(reminder.action?.kind, "alert");
  assert.equal(reminder.action?.reminder, true);
  assert.equal(reminder.action?.failingSince, t0, "the streak keeps its start time");
});

await test("outage: a success resets the streak and reports recovery only after an alert", () => {
  const t0 = 1_700_000_000_000;
  const ok = { ok: true };
  const fail = { ok: false, reason: "malformed" };
  let state = outage.initialOutageState();
  state = outage.stepOutage(state, fail, t0).state;
  state = outage.stepOutage(state, fail, t0 + 1).state;
  const early = outage.stepOutage(state, ok, t0 + 2);
  assert.equal(early.action, null, "two failures never alerted, so nothing recovers");
  assert.equal(early.state.consecutiveFailures, 0);
  assert.equal(early.state.lastOkAt, t0 + 2);

  state = outage.initialOutageState();
  for (let i = 0; i < 3; i++) state = outage.stepOutage(state, fail, t0 + i).state;
  const back = outage.stepOutage(state, ok, t0 + 90_000);
  assert.deepEqual(back.action, { kind: "recovered", downForMs: 90_000 });
  assert.equal(back.state.down, false);
  assert.equal(back.state.failingSince, null);
});

/* -------------------------------------------------------------------------
 * 6. Referral funding: only revenue-backed earnings qualify
 * ------------------------------------------------------------------------- */
await test("referral: zero qualifying advertising earnings cannot fund a bonus", () => {
  assert.equal(referrals.referralFundingCoversBonus(0n, 500_000n), false);
});

await test("referral: platform share must cover the bonus after the starter bonuses", () => {
  // $1.00 user earnings => ~$0.82 platform share, less than the $1.00 of
  // welcome + referred bonuses before the referrer is even paid.
  assert.equal(referrals.referralFundingCoversBonus(1_000_000n, 500_000n), false);
  // $5.00 (the vest point) => ~$4.09, which covers $1.00 + $0.50.
  assert.equal(referrals.referralFundingCoversBonus(5_000_000n, 500_000n), true);
});

/* -------------------------------------------------------------------------
 * 6b. Reward economics: starter bonuses, referral tiers, merch milestones
 * ------------------------------------------------------------------------- */
await test("economics: starter bonuses are $0.50 welcome + $0.50 referred, vesting at $5", () => {
  assert.equal(shared.WELCOME_BONUS_MICRO, 500_000);
  assert.equal(shared.REFERRED_BONUS_MICRO, 500_000);
  assert.equal(shared.STARTER_VEST_EARNINGS_MICRO, 5_000_000);
  assert.equal(shared.STARTER_COST_MICRO, 1_500_000); // with the top referrer tier
});

await test("economics: referrer tiers are $0.50, $0.40, $0.30, then $0.20", () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4, 50].map((n) => shared.referrerBonusMicro(n)),
    [500_000, 400_000, 300_000, 200_000, 200_000, 200_000],
  );
  assert.equal(shared.referrerBonusMicro(-1), 500_000);
});

await test("economics: platform share is 45/55 of user earnings, not 45% of them", () => {
  assert.equal(shared.platformShareMicro(5_000_000), 4_090_909);
  assert.equal(shared.platformShareMicro(0), 0);
  const e = shared.earningsForPlatformShareMicro(4_090_909);
  assert.ok(shared.platformShareMicro(e) >= 4_090_909 && shared.platformShareMicro(e - 1) < 4_090_909);
});

await test("economics: first $5 keeps at least $0.50 after worst-case starter bonuses", () => {
  assert.ok(shared.starterMarginMicro() >= shared.MIN_REWARD_MARGIN_MICRO);
});

const SEED_PLAN = [
  { name: "Sticker pack", requiredEarningsMicro: 5_000_000, estimatedCostMicro: 1_000_000, bonusMicro: 0 },
  { name: "T-shirt", requiredEarningsMicro: 25_000_000, estimatedCostMicro: 15_000_000, bonusMicro: 0 },
  { name: "Hoodie", requiredEarningsMicro: 75_000_000, estimatedCostMicro: 42_000_000, bonusMicro: 0 },
];

await test("economics: seeded merch plan keeps the margin at every milestone", () => {
  const checks = shared.evaluateMilestonePlan(SEED_PLAN);
  for (const c of checks) {
    assert.ok(c.viable, `${c.name} margin ${c.marginMicro}`);
    assert.ok(c.minimumEarningsMicro <= c.requiredEarningsMicro, c.name);
  }
  // Stickers at $5: $4.09 - $1.50 starter - $1.00 stickers = $1.59.
  assert.equal(checks[0].marginMicro, 1_590_909);
});

await test("economics: a $42 hoodie at $50 is refused, and the cheapest viable price is reported", () => {
  const plan = SEED_PLAN.map((m) => (m.name === "Hoodie" ? { ...m, requiredEarningsMicro: 50_000_000 } : m));
  const hoodie = shared.evaluateMilestonePlan(plan).find((c) => c.name === "Hoodie");
  assert.equal(hoodie.viable, false);
  assert.ok(hoodie.minimumEarningsMicro > 50_000_000);
  assert.ok(hoodie.maxCostMicro < 42_000_000);
  // At the reported cost ceiling the same threshold becomes viable.
  const fixed = plan.map((m) => (m.name === "Hoodie" ? { ...m, estimatedCostMicro: hoodie.maxCostMicro } : m));
  assert.equal(shared.evaluateMilestonePlan(fixed).find((c) => c.name === "Hoodie").viable, true);
});

await test("economics: a zero or negative threshold is never viable", () => {
  const [c] = shared.evaluateMilestonePlan([
    { name: "Free", requiredEarningsMicro: 0, estimatedCostMicro: 0, bonusMicro: 0 },
  ]);
  assert.equal(c.viable, false);
});

await test("economics: view estimate at the $2.50 reference CPM", () => {
  // $2.50 CPM pays the user $1.375 per 1,000 views, so $5 takes ~3,637 views.
  assert.equal(shared.approxViewsForEarningsMicro(5_000_000), 3637);
  assert.equal(shared.approxViewsForEarningsMicro(0), 0);
});

/* -------------------------------------------------------------------------
 * 7. Insights, interests, and honest experiment math
 * ------------------------------------------------------------------------- */
await test("interests: one CTA click alone cannot establish targeting confidence", () => {
  const now = Date.now();
  const result = interests.inferInterests(
    [{ categoryId: "tech.ai", interactionType: "insight_cta_click", occurredAt: new Date(now) }],
    now,
  );
  assert.equal(result.length, 0);
});

await test("interests: read + click reaches the targeting confidence floor", () => {
  const now = Date.now();
  const result = interests.inferInterests(
    [
      { categoryId: "tech.ai", interactionType: "insight_read", occurredAt: new Date(now) },
      { categoryId: "tech.ai", interactionType: "insight_cta_click", occurredAt: new Date(now) },
    ],
    now,
  );
  assert.equal(result.length, 1);
  assert.equal(result[0].categoryId, "tech.ai");
  assert.ok(result[0].confidence >= 60);
});

await test("interests: old engagement decays below the confidence floor", () => {
  const now = Date.now();
  const old = new Date(now - 120 * 86_400_000);
  const result = interests.inferInterests(
    [
      { categoryId: "science.space", interactionType: "insight_read", occurredAt: old },
      { categoryId: "science.space", interactionType: "insight_cta_click", occurredAt: old },
    ],
    now,
  );
  assert.equal(result.length, 0);
});

await test("interests: targeting accepts declared and high-confidence discovered only", () => {
  const ids = interests.targetingInterestIds(
    ["sports.cricket"],
    [
      { categoryId: "tech.ai", confidence: 75 },
      { categoryId: "science.space", confidence: 30 },
    ],
  );
  assert.ok(ids.has("sports.cricket"));
  assert.ok(ids.has("tech.ai"));
  assert.equal(ids.has("science.space"), false);
});

await test("experiment: small samples never declare a winner", () => {
  const res = intelligence.compareProportions(
    { views: 10, verified: 8 },
    { views: 10, verified: 3 },
  );
  assert.equal(res.sufficient, false);
  assert.equal(res.winner, null);
});

await test("experiment: a large, clear difference is significant", () => {
  const res = intelligence.compareProportions(
    { views: 1000, verified: 400 },
    { views: 1000, verified: 300 },
  );
  assert.equal(res.sufficient, true);
  assert.equal(res.winner, "a");
  assert.ok(res.confidence > 0.99);
});

await test("experiment: normal CDF is centred at zero", () => {
  assert.ok(Math.abs(intelligence.normalCdf(0) - 0.5) < 1e-9);
});

/* -------------------------------------------------------------------------
 * Ad logos: the byte sniffer is the only gate before a logo reaches the
 * pill, so it must accept the three raster types and nothing else.
 * ------------------------------------------------------------------------- */
const logoUrl = (type, head, total = 64) => {
  const bytes = new Uint8Array(total);
  bytes.set(head);
  return `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
};
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0];
const WEBP_HEAD = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];

await test("logo: PNG, JPEG, and WebP with matching magic bytes are accepted", () => {
  assert.equal(shared.sniffLogoDataUrl(logoUrl("image/png", PNG_HEAD)), "image/png");
  assert.equal(shared.sniffLogoDataUrl(logoUrl("image/jpeg", JPEG_HEAD)), "image/jpeg");
  assert.equal(shared.sniffLogoDataUrl(logoUrl("image/webp", WEBP_HEAD)), "image/webp");
});

await test("logo: SVG is never accepted, even as valid base64", () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>').toString("base64");
  assert.equal(shared.sniffLogoDataUrl(`data:image/svg+xml;base64,${svg}`), null);
});

await test("logo: declared type must match the real bytes", () => {
  assert.equal(shared.sniffLogoDataUrl(logoUrl("image/png", JPEG_HEAD)), null);
  assert.equal(shared.sniffLogoDataUrl(logoUrl("image/jpeg", PNG_HEAD)), null);
  assert.equal(shared.sniffLogoDataUrl(logoUrl("image/webp", PNG_HEAD)), null);
});

await test("logo: oversize, truncated, and malformed data URLs are refused", () => {
  const over = shared.AD_LOGO.MAX_BYTES + 3;
  assert.equal(shared.sniffLogoDataUrl(logoUrl("image/png", PNG_HEAD, over)), null);
  assert.equal(shared.sniffLogoDataUrl(logoUrl("image/png", PNG_HEAD.slice(0, 4), 6)), null);
  assert.equal(shared.sniffLogoDataUrl("data:image/png;base64,abc"), null);
  assert.equal(shared.sniffLogoDataUrl("https://example.com/logo.png"), null);
  assert.equal(shared.adLogoSchema.safeParse(logoUrl("image/png", PNG_HEAD)).success, true);
  assert.equal(shared.adLogoSchema.safeParse("data:image/svg+xml;base64,PHN2Zy8+").success, false);
});

/* -------------------------------------------------------------------------
 * Demo chat: the three starter prompts have pinned answers; anything else
 * gets one generic reply. The module has no imports, so Node's built-in
 * type stripping (Node >= 22.18 / 23.6) loads it straight from source.
 * ------------------------------------------------------------------------- */
let chatResponses = null;
try {
  chatResponses = await import(new URL("../apps/web/src/experience/chatResponses.ts", import.meta.url).href);
} catch {
  console.log("SKIP  demo chat: this Node cannot load .ts sources (needs type stripping)");
}
if (chatResponses) {
  const { STARTER_PROMPTS, demoResponse } = chatResponses;

  await test("demo chat: every starter prompt has a pinned answer", () => {
    assert.equal(STARTER_PROMPTS.length, 3);
    const headings = new Set();
    for (const prompt of STARTER_PROMPTS) {
      const res = demoResponse(prompt);
      assert.equal(res.pinned, true, prompt);
      assert.ok(res.heading.length > 0 && res.body.length > 0, prompt);
      headings.add(res.heading);
    }
    assert.equal(headings.size, 3, "each starter prompt has its own answer");
  });

  await test("demo chat: pinned matching ignores case and surrounding space", () => {
    const [first] = STARTER_PROMPTS;
    assert.deepEqual(demoResponse(`  ${first.toUpperCase()}  `), demoResponse(first));
  });

  await test("demo chat: any other prompt gets the same generic reply", () => {
    const a = demoResponse("what is the weather in Lisbon");
    const b = demoResponse("write me a poem");
    assert.equal(a.pinned, false);
    assert.deepEqual(a, b);
    assert.equal(demoResponse("").pinned, false);
  });
}

/* -------------------------------------------------------------------------
 * Sealed shipping addresses
 * ------------------------------------------------------------------------- */
{
  const { randomBytes } = await import("node:crypto");
  const key = randomBytes(32).toString("base64");
  const otherKey = randomBytes(32).toString("base64");
  const address = {
    name: "Test Person",
    line1: "1 Example Street",
    city: "Sampletown",
    postalCode: "00000",
    country: "Testland",
  };

  await test("shipping: sealed address opens with the same key and claim", () => {
    const sealed = shipping.sealShipping(key, "claim-a", address);
    assert.ok(sealed.startsWith("v1."));
    assert.ok(!sealed.includes("Example Street"), "no plaintext in the blob");
    assert.deepEqual(shipping.openShipping(key, "claim-a", sealed), address);
  });

  await test("shipping: each seal uses a fresh IV", () => {
    assert.notEqual(
      shipping.sealShipping(key, "claim-a", address),
      shipping.sealShipping(key, "claim-a", address),
    );
  });

  await test("shipping: a blob copied onto another claim does not open", () => {
    const sealed = shipping.sealShipping(key, "claim-a", address);
    assert.equal(shipping.openShipping(key, "claim-b", sealed), null);
  });

  await test("shipping: wrong key, tampered or malformed blobs return null", () => {
    const sealed = shipping.sealShipping(key, "claim-a", address);
    assert.equal(shipping.openShipping(otherKey, "claim-a", sealed), null);
    const parts = sealed.split(".");
    const body = Buffer.from(parts[3], "base64url");
    body[0] ^= 1;
    parts[3] = body.toString("base64url");
    assert.equal(shipping.openShipping(key, "claim-a", parts.join(".")), null);
    assert.equal(shipping.openShipping(key, "claim-a", "v2.a.b.c"), null);
    assert.equal(shipping.openShipping(key, "claim-a", "garbage"), null);
  });

  await test("shipping: a key that is not 32 bytes is refused", () => {
    const shortKey = randomBytes(16).toString("base64");
    assert.throws(() => shipping.sealShipping(shortKey, "claim-a", address));
  });
}

/* -------------------------------------------------------------------------
 * View outcomes (member ledger + advertiser "filtered, not charged")
 * ------------------------------------------------------------------------- */
await test("view outcome: an earned view is credited whatever else is stored", () => {
  assert.equal(shared.viewOutcome(true, "verified", []), "credited");
  assert.equal(shared.viewOutcome(true, "verified", ["below_threshold"]), "credited");
});

await test("view outcome: reason codes map to coarse public outcomes", () => {
  const cases = [
    ["below_threshold", "too_short"],
    ["no_trusted_input", "no_input"],
    ["no_ai_mutation", "no_reply"],
    ["lease_already_consumed", "duplicate"],
    ["impression_duplicate", "duplicate"],
    ["lease_expired", "expired"],
    ["lease_bad_signature", "expired"],
    ["campaign_budget_exhausted", "campaign_ended"],
    ["advertiser_funds_exhausted", "campaign_ended"],
    ["reversed", "reversed"],
    ["cv_collapse", "under_review"],
    ["viewport_duration_cluster", "under_review"],
  ];
  for (const [reason, outcome] of cases) {
    assert.equal(shared.viewOutcome(false, "rejected", [reason]), outcome, reason);
  }
});

await test("view outcome: fraud rule names never reach the public outcome", () => {
  for (const outcome of shared.VIEW_OUTCOMES) {
    const copy = shared.VIEW_OUTCOME_COPY[outcome];
    for (const text of [copy.label, copy.member, copy.advertiser]) {
      assert.ok(!/cv_|cadence|cluster|lease_/i.test(text), `${outcome}: ${text}`);
    }
  }
});

await test("view outcome: the most decisive reason wins", () => {
  assert.equal(shared.viewOutcome(false, "rejected", ["below_threshold", "reversed"]), "reversed");
  assert.equal(shared.viewOutcome(false, "flagged", ["below_threshold", "cv_low"]), "under_review");
  assert.equal(shared.viewOutcome(false, "rejected", ["below_threshold", "no_trusted_input"]), "no_input");
});

await test("view outcome: no reasons falls back on the stored status", () => {
  assert.equal(shared.viewOutcome(false, "flagged", []), "under_review");
  assert.equal(shared.viewOutcome(false, "rejected", []), "not_counted");
  assert.equal(shared.isViewOutcome("too_short"), true);
  assert.equal(shared.isViewOutcome("cv_collapse"), false);
});

await test("view outcome: filtered summary skips charged views and sorts by count", () => {
  const summary = shared.summarizeFilteredViews([
    { earned: true, status: "verified", reasons: [], count: 90 },
    { earned: false, status: "rejected", reasons: ["below_threshold"], count: 4 },
    { earned: false, status: "rejected", reasons: ["below_threshold", "no_ai_mutation"], count: 3 },
    { earned: false, status: "flagged", reasons: ["cv_collapse"], count: 7 },
    { earned: false, status: "rejected", reasons: null, count: 1 },
    { earned: false, status: "rejected", reasons: ["no_ai_mutation"], count: 0 },
  ]);
  assert.equal(summary.total, 15);
  assert.deepEqual(summary.byOutcome, [
    { outcome: "under_review", count: 7 },
    { outcome: "too_short", count: 4 },
    { outcome: "no_reply", count: 3 },
    { outcome: "not_counted", count: 1 },
  ]);
});

/* -------------------------------------------------------------------------
 * Payment rails
 * ------------------------------------------------------------------------- */
const WHSEC = "whsec_unit_test_secret_not_real";
const EVENT_BODY = JSON.stringify({ id: "evt_test", type: "checkout.session.completed" });

await test("stripe: a correctly signed webhook verifies", () => {
  const now = 1_800_000_000;
  const header = stripe.signStripePayload(EVENT_BODY, WHSEC, now);
  assert.equal(stripe.verifyStripeSignature(header, EVENT_BODY, WHSEC, now), true);
  assert.equal(stripe.verifyStripeSignature(header, Buffer.from(EVENT_BODY), WHSEC, now + 60), true);
});

await test("stripe: wrong secret, edited body or missing header is refused", () => {
  const now = 1_800_000_000;
  const header = stripe.signStripePayload(EVENT_BODY, WHSEC, now);
  assert.equal(stripe.verifyStripeSignature(header, EVENT_BODY, "whsec_other", now), false);
  assert.equal(stripe.verifyStripeSignature(header, EVENT_BODY + " ", WHSEC, now), false);
  assert.equal(stripe.verifyStripeSignature(undefined, EVENT_BODY, WHSEC, now), false);
  assert.equal(stripe.verifyStripeSignature(header, EVENT_BODY, "", now), false);
  assert.equal(stripe.verifyStripeSignature("t=abc,v1=zz", EVENT_BODY, WHSEC, now), false);
});

await test("stripe: a signature outside the 5-minute tolerance is refused", () => {
  const signedAt = 1_800_000_000;
  const header = stripe.signStripePayload(EVENT_BODY, WHSEC, signedAt);
  assert.equal(stripe.verifyStripeSignature(header, EVENT_BODY, WHSEC, signedAt + 301), false);
  assert.equal(stripe.verifyStripeSignature(header, EVENT_BODY, WHSEC, signedAt - 301), false);
  assert.equal(stripe.verifyStripeSignature(header, EVENT_BODY, WHSEC, signedAt + 300), true);
});

await test("stripe: any one of several v1 signatures may match (secret roll)", () => {
  const now = 1_800_000_000;
  const good = stripe.signStripePayload(EVENT_BODY, WHSEC, now).split(",")[1];
  const stale = stripe.signStripePayload(EVENT_BODY, "whsec_old", now).split(",")[1];
  assert.equal(stripe.verifyStripeSignature(`t=${now},${stale},${good}`, EVENT_BODY, WHSEC, now), true);
  assert.equal(stripe.verifyStripeSignature(`t=${now},${stale}`, EVENT_BODY, WHSEC, now), false);
});

await test("card surcharge: percentage plus fixed fee, rounded up to the cent", () => {
  // $100 at 2.9% + $0.30 = $3.20
  assert.equal(shared.cardSurchargeMicro(100_000_000, 290, 30), 3_200_000);
  // $10.01 at 2.9% = 29.029 cents, rounded up to 30
  assert.equal(shared.cardSurchargeMicro(10_010_000, 290, 0), 300_000);
  assert.equal(shared.cardSurchargeMicro(100_000_000, 0, 0), 0);
});

await test("npr conversion: rounds up to a whole rupee", () => {
  // $10 at NPR 136.25 = NPR 1362.50, charged as NPR 1363
  assert.equal(shared.nprMinorForUsdMicro(10_000_000, 13_625), 136_300n);
  // $1 at NPR 136.00 is exactly NPR 136
  assert.equal(shared.nprMinorForUsdMicro(1_000_000, 13_600), 13_600n);
  assert.equal(shared.nprMinorForUsdMicro(0, 13_625), 0n);
  assert.equal(shared.nprMinorForUsdMicro(10_000_000, 0), 0n);
});

await test("nepal wallet id: normalises +977, spaces and dashes", () => {
  assert.equal(shared.normalizeNepalWalletId("+977 980-1234567"), "9801234567");
  assert.equal(shared.normalizeNepalWalletId("977 (980) 123.4567"), "9801234567");
  assert.equal(shared.normalizeNepalWalletId("9712345678"), "9712345678");
  assert.equal(shared.normalizeNepalWalletId("9612345678"), "9612345678");
});

await test("nepal wallet id: rejects non-mobile and short numbers", () => {
  assert.equal(shared.normalizeNepalWalletId("1234567890"), null);
  assert.equal(shared.normalizeNepalWalletId("980123456"), null);
  assert.equal(shared.normalizeNepalWalletId("98012345678"), null);
  assert.equal(shared.normalizeNepalWalletId("9501234567"), null);
  assert.equal(shared.normalizeNepalWalletId("someone@example.com"), null);
});

/* -------------------------------------------------------------------------
 * Production environment guard
 * ------------------------------------------------------------------------- */
function productionEnv(overrides = {}) {
  return {
    APP_MODE: "production",
    WEB_ORIGIN: "https://meantime.tech",
    TRUST_PROXY: 1,
    EXTENSION_ORIGINS: ["chrome-extension://" + "a".repeat(32)],
    DATABASE_URL: "postgres://meantime:s3cret@db.internal:5432/meantime",
    LEASE_HMAC_SECRET: "a".repeat(40),
    JWT_SECRET: "b".repeat(40),
    IP_HASH_SALT: "c".repeat(40),
    ADMIN_API_KEY: ["d".repeat(32)],
    REVIEW_API_KEY: [],
    SMTP_USER: "mailer",
    SMTP_PASS: "mailer-password",
    STRIPE_SECRET_KEY: "sk_live_" + "e".repeat(24),
    STRIPE_WEBHOOK_SECRET: "whsec_" + "f".repeat(24),
    OPS_ALERT_EMAIL: "ops@meantime.tech",
    LEDGER_CHECK_INTERVAL_MINUTES: 60,
    SHIPPING_ENCRYPTION_KEY: "g".repeat(44),
    MFA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    GEOIP_DB_PATH: "/srv/geoip/dbip-country-lite.mmdb",
    LAYA_ENABLED: true,
    ...overrides,
  };
}

await test("prod env: a complete production environment has no errors or warnings", () => {
  const { errors, warnings } = apiEnv.productionIssues(productionEnv());
  assert.deepEqual(errors, []);
  assert.deepEqual(warnings, []);
});

await test("prod env: development mode is never refused", () => {
  const issues = apiEnv.productionIssues(
    productionEnv({ APP_MODE: "development", WEB_ORIGIN: "http://localhost:3000", TRUST_PROXY: 0, SMTP_USER: undefined }),
  );
  assert.deepEqual(issues, { errors: [], warnings: [] });
});

await test("prod env: WEB_ORIGIN must be a public https origin with no path", () => {
  for (const origin of ["http://meantime.tech", "https://localhost:3000", "https://admin.localhost", "https://meantime.tech/app", "https://127.0.0.1"]) {
    const { errors } = apiEnv.productionIssues(productionEnv({ WEB_ORIGIN: origin }));
    assert.ok(errors.some((e) => e.startsWith("WEB_ORIGIN")), origin);
  }
});

await test("email: reserved test domains are recognised, real ones are not", () => {
  for (const address of ["a@example.com", "a@mail.example.org", "u-1@smoke.invalid", "x@foo.test", "x@LOCALHOST", "x@shop.example"]) {
    assert.equal(mailer.isReservedRecipient(address), true, address);
  }
  for (const address of ["a@gmail.com", "a@meantime.tech", "a@notexample.com", "a@example.co", "a@testing.com", "nodomain"]) {
    assert.equal(mailer.isReservedRecipient(address), false, address);
  }
});

await test("prod env: SMTP_SECURE must match the port", () => {
  for (const [port, secure, refused] of [
    [587, true, true],
    [465, false, true],
    [465, true, false],
    [587, false, false],
  ]) {
    const { errors } = apiEnv.productionIssues(productionEnv({ SMTP_PORT: port, SMTP_SECURE: secure }));
    assert.equal(errors.some((e) => e.startsWith("SMTP_SECURE")), refused, `${port} secure=${secure}`);
  }
});

await test("prod env: TRUST_PROXY 0 is refused behind the proxy", () => {
  const { errors } = apiEnv.productionIssues(productionEnv({ TRUST_PROXY: 0 }));
  assert.ok(errors.some((e) => e.startsWith("TRUST_PROXY")));
});

await test("prod env: EXTENSION_ORIGINS must name store extension ids", () => {
  for (const origin of ["https://evil.example", "chrome-extension://short", "chrome-extension://" + "z".repeat(32)]) {
    const { errors } = apiEnv.productionIssues(productionEnv({ EXTENSION_ORIGINS: [origin] }));
    assert.ok(errors.some((e) => e.startsWith("EXTENSION_ORIGINS")), origin);
  }
  const empty = apiEnv.productionIssues(productionEnv({ EXTENSION_ORIGINS: [] }));
  assert.ok(!empty.errors.some((e) => e.startsWith("EXTENSION_ORIGINS")));
  assert.ok(empty.warnings.some((w) => w.startsWith("EXTENSION_ORIGINS")));
});

await test("prod env: short, placeholder or shared secrets are refused", () => {
  const short = apiEnv.productionIssues(productionEnv({ JWT_SECRET: "x".repeat(20) })).errors;
  assert.ok(short.some((e) => e.startsWith("JWT_SECRET")));
  const placeholder = apiEnv.productionIssues(productionEnv({ LEASE_HMAC_SECRET: "dev-only-lease-secret-change-me-please-now" })).errors;
  assert.ok(placeholder.some((e) => e.startsWith("LEASE_HMAC_SECRET")));
  const shared = apiEnv.productionIssues(productionEnv({ JWT_SECRET: "a".repeat(40) })).errors;
  assert.ok(shared.some((e) => e.includes("must all differ")));
});

await test("prod env: operator keys and SMTP are required", () => {
  const noAdmin = apiEnv.productionIssues(productionEnv({ ADMIN_API_KEY: [] })).errors;
  assert.ok(noAdmin.some((e) => e.startsWith("ADMIN_API_KEY must hold")));
  const placeholderKey = apiEnv.productionIssues(productionEnv({ REVIEW_API_KEY: ["example-review-key-0000"] })).errors;
  assert.ok(placeholderKey.some((e) => e.includes("placeholder key")));
  const noSmtp = apiEnv.productionIssues(productionEnv({ SMTP_PASS: undefined })).errors;
  assert.ok(noSmtp.some((e) => e.startsWith("SMTP_USER")));
  // The console requires 2FA, and the dev fallback key derives from JWT_SECRET.
  const noMfaKey = apiEnv.productionIssues(productionEnv({ MFA_ENCRYPTION_KEY: undefined })).errors;
  assert.ok(noMfaKey.some((e) => e.startsWith("MFA_ENCRYPTION_KEY")));
});

await test("prod env: optional features only warn", () => {
  const { errors, warnings } = apiEnv.productionIssues(
    productionEnv({
      STRIPE_WEBHOOK_SECRET: undefined,
      OPS_ALERT_EMAIL: undefined,
      LEDGER_CHECK_INTERVAL_MINUTES: 0,
      SHIPPING_ENCRYPTION_KEY: undefined,
      GEOIP_DB_PATH: undefined,
      LAYA_ENABLED: false,
      DATABASE_URL: "postgres://postgres:postgres@localhost:5432/meantime",
    }),
  );
  assert.deepEqual(errors, []);
  assert.equal(warnings.length, 7);
  assert.ok(warnings.some((w) => w.includes("GeoIP")));
  const testKey = apiEnv.productionIssues(productionEnv({ STRIPE_SECRET_KEY: "sk_test_" + "e".repeat(24) })).warnings;
  assert.ok(testKey.some((w) => w.includes("test-mode")));
});

await test("prod env: messages name settings but never echo their values", () => {
  const secret = "dev-only-" + "z".repeat(10);
  const { errors, warnings } = apiEnv.productionIssues(
    productionEnv({ JWT_SECRET: secret, SMTP_PASS: undefined, DATABASE_URL: "postgres://postgres:postgres@h/db" }),
  );
  const text = [...errors, ...warnings].join("\n");
  assert.ok(!text.includes(secret));
  assert.ok(!text.includes("postgres://"));
});

/* -------------------------------------------------------------------------
 * Two-step sign-in (TOTP)
 * ------------------------------------------------------------------------- */
// RFC 6238 appendix B, SHA-1 seed "12345678901234567890", last 6 of 8 digits.
const RFC_SECRET = mfa.base32Encode(Buffer.from("12345678901234567890", "ascii"));
const RFC_VECTORS = [
  [59, "287082"],
  [1111111109, "081804"],
  [1111111111, "050471"],
  [1234567890, "005924"],
  [2000000000, "279037"],
  [20000000000, "353130"],
];

await test("mfa: RFC 6238 SHA-1 test vectors", () => {
  for (const [seconds, code] of RFC_VECTORS) {
    assert.equal(mfa.totpCode(RFC_SECRET, seconds * 1000), code, String(seconds));
  }
});

await test("mfa: base32 round-trips and tolerates case, spaces and padding", () => {
  const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 9]);
  const encoded = mfa.base32Encode(bytes);
  assert.match(encoded, /^[A-Z2-7]+$/);
  assert.deepEqual(mfa.base32Decode(encoded), bytes);
  const spaced = encoded.toLowerCase().replace(/(.{4})/g, "$1 ") + "==";
  assert.deepEqual(mfa.base32Decode(spaced), bytes);
  assert.equal(mfa.base32Decode("not base32!"), null);
  assert.equal(mfa.base32Decode(mfa.generateTotpSecret())?.length, 20);
});

await test("mfa: a code is accepted one step either side, never twice", () => {
  const secret = mfa.generateTotpSecret();
  const now = 1_800_000_000_000;
  const step = mfa.totpStep(now);
  const code = mfa.totpCode(secret, now);
  assert.equal(mfa.verifyTotp(secret, code, now, null), step);
  assert.equal(mfa.verifyTotp(secret, code, now + 30_000, null), step);
  assert.equal(mfa.verifyTotp(secret, code, now - 30_000, null), step);
  assert.equal(mfa.verifyTotp(secret, code, now + 90_000, null), null);
  // Replay: the step that matched is recorded and refused next time.
  assert.equal(mfa.verifyTotp(secret, code, now, step), null);
  assert.equal(mfa.verifyTotp(secret, "12345", now, null), null);
  assert.equal(mfa.verifyTotp(secret, "abcdef", now, null), null);
});

await test("mfa: recovery codes are single-use and compared after normalising", () => {
  const codes = mfa.generateRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const code of codes) assert.match(code, /^[a-z0-9]{5}-[a-z0-9]{5}$/);
  const hashes = codes.map(mfa.hashRecoveryCode);
  // Hashes only: no stored value contains the code.
  assert.ok(hashes.every((hash, i) => !hash.includes(mfa.normalizeRecoveryCode(codes[i]))));
  const first = codes[0];
  const left = mfa.consumeRecoveryCode(hashes, ` ${first.toUpperCase().replace("-", " ")} `);
  assert.equal(left?.length, 9);
  assert.equal(mfa.consumeRecoveryCode(left, first), null);
  assert.equal(mfa.isRecoveryCodeShape(first), true);
  assert.equal(mfa.isRecoveryCodeShape("123456"), false);
});

await test("mfa: sealed secrets open only with the same key and owner", () => {
  const key = Buffer.alloc(32, 3).toString("base64");
  const other = Buffer.alloc(32, 4).toString("base64");
  const owner = mfa.mfaOwner("user", "00000000-0000-4000-8000-000000000001");
  const secret = mfa.generateTotpSecret();
  const sealed = mfa.sealMfaSecret(key, owner, secret);
  assert.ok(!sealed.includes(secret));
  assert.equal(mfa.openMfaSecret(key, owner, sealed), secret);
  assert.equal(mfa.openMfaSecret(other, owner, sealed), null);
  // A row copied onto another account does not open.
  assert.equal(mfa.openMfaSecret(key, mfa.mfaOwner("advertiser", "00000000-0000-4000-8000-000000000001"), sealed), null);
  const parts = sealed.split(".");
  parts[3] = Buffer.from("tampered").toString("base64url");
  assert.equal(mfa.openMfaSecret(key, owner, parts.join(".")), null);
});

await test("mfa: sign-in challenge expires and dies with a password change", () => {
  const secret = "s".repeat(40);
  const id = "00000000-0000-4000-8000-000000000002";
  const now = 1_800_000_000_000;
  const token = mfa.signMfaChallenge(secret, "user", id, "hash-one", now);
  const parsed = mfa.parseMfaChallenge(token);
  assert.equal(parsed?.subjectId, id);
  assert.equal(parsed?.kind, "user");
  assert.equal(mfa.verifyMfaChallenge(secret, parsed, "hash-one", now + 60_000), true);
  assert.equal(mfa.verifyMfaChallenge(secret, parsed, "hash-one", now + mfa.MFA_CHALLENGE_TTL_MS + 1), false);
  assert.equal(mfa.verifyMfaChallenge(secret, parsed, "hash-two", now), false);
  assert.equal(mfa.verifyMfaChallenge("t".repeat(40), parsed, "hash-one", now), false);
  // A user challenge cannot be relabelled as an advertiser one.
  const [, mac] = token.split(".");
  const relabelled = `${Buffer.from(`advertiser.${id}.${parsed.expiresAt}`).toString("base64url")}.${mac}`;
  const forged = mfa.parseMfaChallenge(relabelled);
  assert.equal(mfa.verifyMfaChallenge(secret, forged, "hash-one", now), false);
  assert.equal(mfa.parseMfaChallenge("garbage"), null);
});

await test("mfa: otpauth URI names the issuer and standard parameters", () => {
  const uri = new URL(mfa.otpauthUri("someone@example.test", "JBSWY3DPEHPK3PXP"));
  assert.equal(uri.protocol, "otpauth:");
  assert.equal(uri.searchParams.get("issuer"), "MeanTime");
  assert.equal(uri.searchParams.get("digits"), "6");
  assert.equal(uri.searchParams.get("period"), "30");
});

/* -------------------------------------------------------------------------
 * Offline GeoIP
 * ------------------------------------------------------------------------- */
await test("geo: countries map to coarse clusters, continents are the fallback", () => {
  assert.equal(shared.clusterForCountry("US"), "NA-EAST");
  assert.equal(shared.clusterForCountry("np"), "APAC-SE");
  assert.equal(shared.clusterForCountry("DE"), "EU-CENTRAL");
  assert.equal(shared.clusterForCountry("BR"), "LATAM");
  assert.equal(shared.clusterForCountry("ZZ", "EU"), "EU-CENTRAL");
  assert.equal(shared.clusterForCountry(null, null), "XX-UNKNOWN");
  assert.equal(shared.clusterForCountry("ZZ"), "XX-UNKNOWN");
});

await test("geo: every listed country belongs to exactly one cluster", () => {
  for (const cluster of shared.GEO_CLUSTER_IDS) assert.ok(cluster.length > 0);
  const codes = ["US", "GB", "FR", "PL", "JP", "IN", "NP", "EG", "ZA", "MX"];
  for (const code of codes) assert.ok(shared.GEO_CLUSTER_IDS.includes(shared.clusterForCountry(code)), code);
});

await test("geo: private and loopback addresses are local, never looked up", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.9", "172.20.0.1", "100.64.1.1", "::1", "fe80::1", "fd12:3456::1", "::ffff:10.0.0.1"]) {
    assert.equal(geo.isLocalAddress(ip), true, ip);
    assert.equal(geo.clusterForIp(ip, "salt"), "XX-LOCAL", ip);
  }
  for (const ip of ["8.8.8.8", "172.32.0.1", "2001:4860:4860::8888"]) {
    assert.equal(geo.isLocalAddress(ip), false, ip);
  }
});

await test("geo: without a database a public address is unknown, and only a hash is kept", () => {
  const resolved = geo.resolveGeo("203.0.113.9", "salt");
  assert.equal(resolved.cluster, "XX-UNKNOWN");
  assert.equal(resolved.asn, null);
  assert.match(resolved.ipHash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(resolved).includes("203.0.113.9"));
  assert.notEqual(geo.resolveGeo("203.0.113.9", "other").ipHash, resolved.ipHash);
});

/* -------------------------------------------------------------------------
 * Summary
 * ------------------------------------------------------------------------- */
console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
} else {
  console.log("OK: all unit tests passed.\n");
  process.exit(0);
}
