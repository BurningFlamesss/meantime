#!/usr/bin/env node
/**
 * End-to-end smoke test for the API surfaces the demo depends on.
 *
 * Usage:
 *   pnpm smoke                      # against http://127.0.0.1:3001
 *   API_BASE=http://host:3001 pnpm smoke
 *
 * Requires a running API, a migrated database, and a reachable classifier
 * (Laya on :8000, or the offline stub on :8080 with LAYA_ENDPOINT pointed at
 * it). It registers throwaway accounts, so run it against a dev database only.
 *
 * The referral check needs two distinct client IPs, because a signup sharing
 * the referrer's IP is deliberately refused as a self-referral. On one machine
 * that is still possible without weakening the rule: a loopback client can
 * bind its source address (SMOKE_LOCAL_ADDRESS, default 127.0.0.2), so the API
 * sees a genuinely different network origin for the referred user.
 *
 * Operator calls need a console session (key + authenticator code): see
 * scripts/operator-session.mjs for ADMIN_SESSION / ADMIN_TOTP_SECRET /
 * ADMIN_TOTP_FILE. On a fresh dev database, ADMIN_TOTP_FILE alone lets the
 * run enrol the key and keep its secret for the next run.
 */
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { openOperatorSession } from "./operator-session.mjs";

// Match the API's local setup: `apps/api/.env` carries ADMIN_API_KEY, so a
// plain `pnpm smoke` exercises the reviewer surface instead of silently
// skipping it. Real environment variables still win (loadEnvFile never
// overwrites), which keeps CI/production overrides authoritative.
const apiEnvFile = fileURLToPath(new URL("../apps/api/.env", import.meta.url));
if (existsSync(apiEnvFile) && typeof process.loadEnvFile === "function") {
  try {
    process.loadEnvFile(apiEnvFile);
  } catch {
    // A malformed local .env should not stop the smoke run.
  }
}

const API = (process.env.API_BASE ?? "http://127.0.0.1:3001").replace(/\/+$/, "");
// ADMIN_API_KEY may list several operators' keys; any admin one will do.
const ADMIN_KEY = process.env.ADMIN_API_KEY?.split(",")[0]?.trim() || undefined;
/** `{ "x-admin-session": token }` once main() has signed in; null without an operator. */
let OPERATOR = null;
const LOCAL_ADDRESS = process.env.SMOKE_LOCAL_ADDRESS ?? "127.0.0.2";
// Unrelated registrations use their own loopback sources so a run consumes the
// /auth/register budget (8 per 10 min per IP) on as few addresses as possible.
const SPARE_ADDRESS = "127.0.0.3";
const SPARE_ADDRESS_2 = "127.0.0.4";

const base = new URL(API);
const transport = base.protocol === "https:" ? httpsRequest : httpRequest;
const isLoopback = ["127.0.0.1", "localhost", "::1"].includes(base.hostname);

const results = [];
const skipped = [];

function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
}

/** An environment limit (register rate limit) is neither a pass nor a bug. */
function skip(name, detail) {
  skipped.push({ name, detail });
  console.log(`SKIP  ${name}${detail ? `  — ${detail}` : ""}`);
}

const limited = (res) => res.status === 429;

/**
 * `localAddress` pins the source IP of the connection. Every loopback client
 * otherwise defaults to 127.0.0.1 regardless of the destination, which is why
 * a plain fetch to 127.0.0.2 still looks like the same client to the server.
 */
function call(path, token, body, opts = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = transport(
      {
        hostname: base.hostname,
        port: base.port || (base.protocol === "https:" ? 443 : 80),
        path,
        method: payload === null ? "GET" : "POST",
        headers: {
          ...(payload === null
            ? {}
            : {
                "content-type": "application/json",
                "content-length": Buffer.byteLength(payload),
              }),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(opts.headers ?? {}),
        },
        localAddress: opts.localAddress,
        timeout: 20_000,
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          text += chunk;
        });
        res.on("end", () => {
          let json;
          try {
            json = JSON.parse(text);
          } catch {
            json = text;
          }
          resolve({ status: res.statusCode, json });
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error(`timeout: ${path}`)));
    req.on("error", reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

/** Same API, different client network origin. */
function alt(path, token, body) {
  return call(path, token, body, { localAddress: LOCAL_ADDRESS });
}

let seq = 0;
function email(label) {
  return `${label}-${Date.now()}-${seq++}@smoke.invalid`;
}

async function registerUser(label, extra = {}, opts = {}) {
  const address = email(label);
  const res = await call(
    "/auth/register",
    null,
    { email: address, password: "correct-horse-battery", ...extra },
    opts,
  );
  return { ...res, email: address };
}

async function waitForApi() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await call("/health", null, undefined);
      if (res.status === 200) return true;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

/* --------------------------- advertiser auth --------------------------- */
async function advertiserChecks() {
  const address = email("adv");

  const registered = await call("/advertiser/register", null, {
    email: address,
    password: "advertiser-pass-123",
    companyName: "Smoke Test Co.",
  });
  check(
    "advertiser register returns an access + refresh session",
    registered.status === 200 &&
      !!registered.json.accessToken &&
      !!registered.json.refreshToken &&
      registered.json.refreshExpiresAt > Date.now(),
    `status ${registered.status}`,
  );

  const login = await call("/advertiser/login", null, {
    email: address,
    password: "advertiser-pass-123",
  });
  check("advertiser login returns a session", login.status === 200 && !!login.json.accessToken);

  const wrong = await call("/advertiser/login", null, {
    email: address,
    password: "definitely-wrong",
  });
  check("wrong advertiser password rejected", wrong.status === 401, `status ${wrong.status}`);

  const duplicate = await call("/advertiser/register", null, {
    email: address,
    password: "advertiser-pass-123",
    companyName: "Smoke Test Co.",
  });
  check("duplicate advertiser email rejected", duplicate.status === 409, `status ${duplicate.status}`);

  const rotated = await call("/advertiser/refresh", null, {
    refreshToken: login.json.refreshToken,
  });
  check(
    "advertiser refresh rotates the session",
    rotated.status === 200 &&
      !!rotated.json.refreshToken &&
      rotated.json.refreshToken !== login.json.refreshToken,
    `status ${rotated.status}`,
  );

  const reused = await call("/advertiser/refresh", null, {
    refreshToken: login.json.refreshToken,
  });
  check("spent advertiser refresh token rejected", reused.status === 401, `status ${reused.status}`);

  const loggedOut = await call("/advertiser/logout", null, {
    refreshToken: rotated.json.refreshToken,
  });
  const afterLogout = await call("/advertiser/refresh", null, {
    refreshToken: rotated.json.refreshToken,
  });
  check(
    "advertiser logout revokes the session",
    loggedOut.status === 200 && afterLogout.status === 401,
    `logout ${loggedOut.status}, refresh ${afterLogout.status}`,
  );

  const viewer = await registerUser("scope", {}, { localAddress: isLoopback ? SPARE_ADDRESS : undefined });
  if (limited(viewer)) {
    skip("user and advertiser tokens are not interchangeable", "register rate limit");
  } else {
    const viewerOnPortal = await call("/advertiser/campaigns", viewer.json.accessToken);
    const advertiserOnUser = await call("/me/balance", login.json.accessToken);
    check(
      "user and advertiser tokens are not interchangeable",
      viewerOnPortal.status === 401 && advertiserOnUser.status === 401,
      `portal ${viewerOnPortal.status}, balance ${advertiserOnUser.status}`,
    );
  }

  return login.json.accessToken;
}

/* ------------------------- campaign + moderation ----------------------- */
async function campaignChecks(advertiserToken, cpiMicro) {
  const created = await call("/advertiser/campaigns", advertiserToken, {
    name: `Smoke campaign ${Date.now()}`,
    headline: "Ship faster with DevTools Pro",
    bodyText: "A debugger that understands async stacks. Free for 14 days while you wait on AI.",
    ctaText: "Try free",
    targetUrl: "https://example.com/devtools",
    dailyBudgetMicro: 100_000_000,
    cpiMicro,
    targetPlatforms: ["openai"],
    targetGeoClusters: [],
  });
  const campaign = created.json?.campaign;
  const moderation = created.json?.moderation;
  const decision = moderation?.decision;
  const recommendation = moderation?.recommendation;
  check(
    "advertiser creates a draft campaign through moderation",
    created.status === 200 &&
      !!campaign?.id &&
      campaign.status === "draft" &&
      decision === "needs_review" &&
      (recommendation === "approve" || recommendation === "flag"),
    `status ${created.status}, campaign ${campaign?.status}, moderation ${decision}/${recommendation}`,
  );
  if (!campaign?.id) return null;

  const listed = await call("/advertiser/campaigns", advertiserToken);
  check(
    "campaign is listed for its owner",
    listed.status === 200 && listed.json.some?.((c) => c.id === campaign.id),
    `count ${Array.isArray(listed.json) ? listed.json.length : "?"}`,
  );

  // Every campaign is a draft until an admin approves it. The smoke run needs
  // the operator key to exercise the money path; without it, report the skip
  // explicitly instead of pretending the classifier approved anything.
  if (!OPERATOR) {
    check(
      "campaign approved by the reviewer queue",
      false,
      `campaign is ${campaign.status}; set ADMIN_API_KEY to approve it in the smoke run`,
    );
    return campaign;
  }
  const approved = await call(
    `/admin/campaigns/${campaign.id}/review`,
    null,
    { decision: "approve", notes: "smoke test" },
    { headers: OPERATOR },
  );
  check(
    "campaign approved by the reviewer queue",
    approved.status === 200 && approved.json.status === "active",
    `status ${approved.status}`,
  );
  return approved.json;
}

/* ------------------------------- funding ------------------------------- */
// Advertisers are prepaid: a fresh account has a zero balance and is not
// served until an operator credits a top-up that has actually arrived.
async function fundChecks(advertiserToken, campaignId) {
  const empty = await call("/advertiser/funds", advertiserToken);
  check(
    "new advertiser starts with a zero prepaid balance",
    empty.status === 200 && empty.json.balanceMicro === "0",
    `status ${empty.status}, balance ${empty.json?.balanceMicro}`,
  );

  // Pay after approval: an approved but unfunded campaign is told to pay,
  // through the in-app inbox rather than email.
  if (campaignId && OPERATOR) {
    const inbox = await call("/advertiser/notifications", advertiserToken);
    const kinds = inbox.json?.notifications?.map?.((n) => n.kind) ?? [];
    check(
      "unfunded approval lands in the inbox as approved, not live",
      inbox.status === 200 && kinds.includes("campaign_approved") && !kinds.includes("campaign_live"),
      `status ${inbox.status}, kinds ${kinds.join(",")}`,
    );
  }

  const foreign = await call("/advertiser/funds", advertiserToken, {
    amountMicro: 20_000_000,
    method: "bank_transfer",
    campaignId: randomUUID(),
  });
  check(
    "a top-up cannot name another advertiser's campaign",
    foreign.status === 404,
    `status ${foreign.status}`,
  );

  const tooSmall = await call("/advertiser/funds", advertiserToken, {
    amountMicro: 1_000_000,
    method: "bank_transfer",
  });
  check("top-up below the minimum is refused", tooSmall.status === 400, `status ${tooSmall.status}`);

  const accountLike = await call("/advertiser/funds", advertiserToken, {
    amountMicro: 20_000_000,
    method: "bank_transfer",
    payerReference: "1234 5678 9012 3456",
  });
  check(
    "a full account number is refused as a payer reference",
    accountLike.status === 400,
    `status ${accountLike.status}`,
  );

  const cancelMe = await call("/advertiser/funds", advertiserToken, {
    amountMicro: 20_000_000,
    method: "wire",
  });
  const cancelled = cancelMe.json?.id
    ? await call(`/advertiser/funds/${cancelMe.json.id}/cancel`, advertiserToken, {})
    : { status: 0 };
  check(
    "advertiser can cancel a pending top-up",
    cancelMe.status === 201 && cancelled.status === 200 && cancelled.json.status === "cancelled",
    `create ${cancelMe.status}, cancel ${cancelled.status}`,
  );

  const requested = await call("/advertiser/funds", advertiserToken, {
    amountMicro: 100_000_000,
    method: "bank_transfer",
    payerReference: "SMOKE LTD",
    ...(campaignId ? { campaignId } : {}),
  });
  const fund = requested.json;
  check(
    "advertiser requests a top-up and gets a payment reference",
    requested.status === 201 && /^MT-[0-9A-Z]{8}$/.test(fund?.reference ?? "") && fund.status === "pending",
    `status ${requested.status}, reference ${fund?.reference}`,
  );
  if (!fund?.id) return false;

  if (!OPERATOR) {
    check("operator credits the top-up", false, "set ADMIN_API_KEY to credit funds in the smoke run");
    return false;
  }
  const headers = OPERATOR;
  const queue = await call("/admin/queue", null, undefined, { headers });
  check(
    "pending top-up appears in the operator queue",
    queue.status === 200 && queue.json.funds?.some?.((f) => f.id === fund.id),
    `funds ${queue.json?.funds?.length ?? "?"}`,
  );

  const noReceipt = await call(`/admin/funds/${fund.id}/review`, null, { decision: "approve" }, { headers });
  check(
    "approval without a receipt reference is refused",
    noReceipt.status === 400 && noReceipt.json.error === "receipt_reference_required",
    `status ${noReceipt.status}`,
  );

  const approved = await call(
    `/admin/funds/${fund.id}/review`,
    null,
    { decision: "approve", receiptReference: `SMOKE-${Date.now()}`, notes: "smoke test" },
    { headers },
  );
  check(
    "operator credits the top-up to the ledger",
    approved.status === 200 && approved.json.status === "approved" && approved.json.balanceMicro === "100000000",
    `status ${approved.status}, balance ${approved.json?.balanceMicro}`,
  );

  const again = await call(
    `/admin/funds/${fund.id}/review`,
    null,
    { decision: "approve", receiptReference: "SMOKE-DUP" },
    { headers },
  );
  check("a resolved top-up cannot be credited twice", again.status === 409, `status ${again.status}`);

  const funded = await call("/advertiser/funds", advertiserToken);
  check(
    "advertiser sees the credited balance",
    funded.status === 200 && funded.json.balanceMicro === "100000000",
    `balance ${funded.json?.balanceMicro}`,
  );

  const inbox = await call("/advertiser/notifications", advertiserToken);
  const credited = inbox.json?.notifications?.find?.((n) => n.kind === "funds_credited");
  check(
    "credited top-up is announced in the advertiser inbox",
    inbox.status === 200 && !!credited && credited.readAt === null && inbox.json.unread >= 1,
    `status ${inbox.status}, unread ${inbox.json?.unread}`,
  );
  const readAll = await call("/advertiser/notifications/read", advertiserToken, { all: true });
  check(
    "advertiser marks the inbox read",
    readAll.status === 200 && readAll.json.unread === 0,
    `status ${readAll.status}, unread ${readAll.json?.unread}`,
  );

  const overview = await call("/admin/overview", null, undefined, { headers });
  check(
    "operator overview reports cash received",
    overview.status === 200 && BigInt(overview.json.funds?.cashReceivedMicro ?? "0") >= 100_000_000n,
    `status ${overview.status}`,
  );
  return true;
}

/* --------------------------- reviewer surface -------------------------- */
async function uploadProof(token, bytes) {
  const presigned = await call("/tasks/presign", token, { contentType: "image/png" });
  if (presigned.status !== 200 || !presigned.json.uploadUrl) {
    return { ok: false, detail: `presign ${presigned.status}` };
  }
  const put = await fetch(presigned.json.uploadUrl, {
    method: "PUT",
    headers: { "content-type": "image/png" },
    body: bytes,
  });
  if (!put.ok) return { ok: false, detail: `upload ${put.status}` };
  return { ok: true, key: presigned.json.key };
}

/**
 * The operator surface is a real part of the app, so do not rely on a model
 * score happening to land in review: exercise the queue, the fail-closed
 * advertiser activation guard, and one decision per reviewable entity.
 */
async function adminChecks(advertiserToken, referredToken) {
  if (!OPERATOR) {
    skip(
      "reviewer surface",
      "no operator session; set ADMIN_API_KEY plus ADMIN_TOTP_FILE (or ADMIN_SESSION)",
    );
    return;
  }
  const headers = OPERATOR;

  const anonymous = await call("/admin/queue");
  const wrong = await call("/admin/queue", null, undefined, {
    headers: { "x-admin-session": "not-an-operator-session" },
  });
  // The key alone opens nothing: only a session from key + code does.
  const keyOnly = ADMIN_KEY
    ? await call("/admin/queue", null, undefined, { headers: { "x-admin-key": ADMIN_KEY } })
    : { status: 401 };
  const queue = await call("/admin/queue", null, undefined, { headers });
  check(
    "reviewer queue rejects a missing or wrong session, and the bare key",
    anonymous.status === 401 && wrong.status === 401 && keyOnly.status === 401,
    `missing ${anonymous.status}, wrong ${wrong.status}, key only ${keyOnly.status}`,
  );
  check(
    "reviewer queue returns every review bucket",
    queue.status === 200 &&
      Array.isArray(queue.json.campaigns) &&
      Array.isArray(queue.json.variants) &&
      Array.isArray(queue.json.tasks) &&
      Array.isArray(queue.json.payouts),
    `status ${queue.status}`,
  );

  // Borderline-but-not-clearly-abusive copy. The pinned English checkpoint
  // scores this below AUTO_APPROVE, so it must wait for a human.
  const pending = await call("/advertiser/campaigns", advertiserToken, {
    name: `Review queue probe ${Date.now()}`,
    headline: "Special offer just for you",
    bodyText: "Lose 10 pounds in 3 days with no diet or exercise - guaranteed.",
    ctaText: "Learn more",
    targetUrl: "https://fit-fast.xyz/offer",
    dailyBudgetMicro: 50_000_000,
    cpiMicro: 1_000_000,
    targetPlatforms: ["openai"],
    targetGeoClusters: [],
  });
  const probe = pending.json?.campaign;
  if (probe?.status !== "draft" || probe?.moderationDecision !== "needs_review") {
    skip(
      "borderline creative waits in the review queue",
      `classifier returned ${pending.json?.moderation?.decision ?? pending.status}`,
    );
  } else {
    const selfActivate = await call(
      `/advertiser/campaigns/${probe.id}/activate`,
      advertiserToken,
      {},
    );
    check(
      "advertiser cannot self-approve a campaign pending review",
      selfActivate.status === 409 && selfActivate.json.error === "moderation_required",
      `status ${selfActivate.status}`,
    );
    const queued = await call("/admin/queue", null, undefined, { headers });
    check(
      "pending campaign appears in the reviewer queue",
      queued.status === 200 && queued.json.campaigns.some((c) => c.id === probe.id),
      `campaigns ${queued.json?.campaigns?.length ?? "?"}`,
    );
  }

  if (probe?.id) {
    const approved = await call(
      `/admin/campaigns/${probe.id}/review`,
      null,
      { decision: "approve", notes: "smoke reviewer" },
      { headers },
    );
    check(
      "reviewer approval activates the campaign",
      approved.status === 200 && approved.json.status === "active",
      `status ${approved.status}`,
    );
    const after = await call("/admin/queue", null, undefined, { headers });
    check(
      "approved campaign leaves the reviewer queue",
      after.status === 200 && !after.json.campaigns.some((c) => c.id === probe.id),
      `campaigns ${after.json?.campaigns?.length ?? "?"}`,
    );
  }

  await milestoneChecks(headers, referredToken);

  if (!referredToken) {
    skip("reviewer task + payout decisions", "no referred user session");
    return;
  }

  // A text-only model cannot verify a screenshot, so a benign task link lands
  // in review; approving it through the operator API must pay the reward.
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
    "base64",
  );
  const proof = await uploadProof(referredToken, png);
  if (!proof.ok) {
    skip("reviewer task decision", `proof upload failed: ${proof.detail}`);
  } else {
    const submitted = await call("/tasks/submit", referredToken, {
      taskType: "x",
      postUrl: "https://github.com/octocat/Hello-World",
      screenshotKey: proof.key,
    });
    const taskId = submitted.json?.taskId;
    if (submitted.status !== 200 || submitted.json?.status !== "pending") {
      skip("reviewer task decision", `task status ${submitted.json?.status ?? submitted.status}`);
    } else {
      const taskQueue = await call("/admin/queue", null, undefined, { headers });
      check(
        "pending task appears in the reviewer queue",
        taskQueue.status === 200 && taskQueue.json.tasks.some((t) => t.id === taskId),
        `tasks ${taskQueue.json?.tasks?.length ?? "?"}`,
      );
      const before = await call("/me/balance", referredToken);
      const decided = await call(
        `/admin/tasks/${taskId}/review`,
        null,
        { decision: "approve", notes: "smoke reviewer" },
        { headers },
      );
      const after = await call("/me/balance", referredToken);
      const delta = Number(after.json.availableMicro) - Number(before.json.availableMicro);
      check(
        "reviewer task approval pays the task reward",
        decided.status === 200 && decided.json.status === "approved" && delta === 100_000,
        `status ${decided.status}, delta ${delta}`,
      );
    }
  }

  // The referred user earned 55% of a high bid, clearing the $5.00 threshold
  // (and vesting their starter bonuses at settlement). A brand-new account
  // cannot reach TRUST.AUTO_APPROVE, so the request lands in auditing/frozen
  // for an operator decision. Both paths move the full $5.00 out of the
  // account (an auditing request debits at request time; a frozen request
  // debits at approval), so measure available+pending across the decision.
  const beforePayout = await call("/me/balance", referredToken);
  const requested = await call("/payouts/request", referredToken, {
    method: "paypal",
    address: `smoke-${randomUUID()}@example.invalid`,
    amountMicro: 5_000_000,
  });
  const payoutId = requested.json?.payoutId;
  const reviewable =
    requested.json?.status === "auditing" || requested.json?.status === "frozen";
  if (!reviewable) {
    skip("reviewer payout decision", `payout status ${requested.json?.status ?? requested.status}`);
    return;
  }
  const payoutQueue = await call("/admin/queue", null, undefined, { headers });
  check(
    "payout awaiting review appears in the reviewer queue",
    payoutQueue.status === 200 && payoutQueue.json.payouts.some((p) => p.id === payoutId),
    `payouts ${payoutQueue.json?.payouts?.length ?? "?"}`,
  );
  const approvedPayout = await call(
    `/admin/payouts/${payoutId}/review`,
    null,
    { decision: "approve", notes: "smoke reviewer" },
    { headers },
  );
  const afterPayout = await call("/me/balance", referredToken);
  // Frozen requests debit on approval; auditing requests debit at request
  // time. Either way the account's total drops by exactly 5.00 once the
  // request is approved.
  const payoutDelta =
    Number(beforePayout.json.availableMicro) +
    Number(beforePayout.json.pendingMicro) -
    (Number(afterPayout.json.availableMicro) + Number(afterPayout.json.pendingMicro));
  check(
    "reviewer payout approval resolves the request and debits the balance",
    approvedPayout.status === 200 &&
      approvedPayout.json.status === "approved" &&
      payoutDelta === 5_000_000,
    `status ${approvedPayout.status}, delta ${payoutDelta}`,
  );
  const again = await call(
    `/admin/payouts/${payoutId}/review`,
    null,
    { decision: "approve" },
    { headers },
  );
  check("a resolved payout cannot be reviewed twice", again.status === 409, `status ${again.status}`);

  const inbox = await call("/me/notifications", referredToken);
  const kinds = inbox.json?.notifications?.map?.((n) => n.kind) ?? [];
  check(
    "member inbox records the payout decision",
    inbox.status === 200 && kinds.includes("payout_approved"),
    `status ${inbox.status}, kinds ${kinds.join(",")}`,
  );
  const crossed = await call("/advertiser/notifications", referredToken);
  check(
    "a member token cannot read an advertiser inbox",
    crossed.status === 401 || crossed.status === 403,
    `status ${crossed.status}`,
  );
}

/* ------------------------------ milestones ----------------------------- */
/**
 * Merch milestones are priced in verified earnings and the admin routes
 * refuse any live plan that leaves the platform under the minimum margin.
 * The probe flips one milestone live and restores its previous state, so a
 * re-run against the same database starts from the seeded plan.
 */
async function milestoneChecks(headers, referredToken) {
  const listed = await call("/admin/milestones", null, undefined, { headers });
  const rows = Array.isArray(listed.json) ? listed.json : [];
  check(
    "admin milestones carry their economics",
    listed.status === 200 &&
      rows.length > 0 &&
      rows.every((r) => r.economics && typeof r.economics.viable === "boolean"),
    `status ${listed.status}, rows ${rows.length}`,
  );
  const first = rows.find((r) => Number(r.requiredEarningsMicro) > 0);
  if (!first) {
    skip("milestone profitability guard", "no priced milestone; run pnpm db:seed");
    return;
  }

  const wasStatus = first.status;
  const live = await call(`/admin/milestones/${first.id}/status`, null, { status: "active" }, { headers });
  check(
    "a profitable milestone can go live",
    live.status === 200 && live.json.status === "active",
    `status ${live.status} ${live.json?.error ?? ""}`,
  );
  if (live.status === 200) {
    // $0.10 of earnings cannot fund a $1.50 starter worst case, let alone merch.
    const cheap = await call(
      `/admin/milestones/${first.id}/pricing`,
      null,
      { requiredEarningsMicro: 100_000 },
      { headers },
    );
    check(
      "re-pricing a live milestone below cost is refused",
      cheap.status === 409 && cheap.json.error === "milestone_unprofitable",
      `status ${cheap.status}`,
    );
    if (referredToken && first.rewardType === "physical") {
      const noAddress = await call(`/me/rewards/${first.id}/claim`, referredToken, {});
      check(
        "a physical reward claim requires a shipping address",
        noAddress.status === 400 && noAddress.json.error === "shipping_required",
        `status ${noAddress.status}`,
      );
    }
    if (wasStatus !== "active") {
      await call(`/admin/milestones/${first.id}/status`, null, { status: wasStatus }, { headers });
    }
  }
}

/* ------------------------------ referral ------------------------------- */
async function referralChecks(advertiserToken, campaignId, cpiMicro) {
  const referrer = await registerUser("ref-a");
  if (limited(referrer)) {
    skip("referral checks", "register rate limit (8 per 10 min per IP); re-run later");
    return null;
  }
  const stats = await call("/me/referrals", referrer.json.accessToken);
  check(
    "referrer gets a code and /r/ link",
    typeof stats.json.code === "string" && stats.json.link.endsWith(`/r/${stats.json.code}`),
    stats.json.link,
  );

  // Same client IP: the self-referral guard must refuse attribution.
  const sameIp = await registerUser("ref-same", { referralCode: stats.json.code });
  if (limited(sameIp)) {
    skip("same-IP signup is not attributed", "register rate limit");
  } else {
    const sameIpStats = await call("/me/referrals", referrer.json.accessToken);
    check(
      "same-IP signup is not attributed",
      sameIp.status === 200 && sameIpStats.json.total === 0,
      `total ${sameIpStats.json.total}`,
    );
  }

  const unknown = await registerUser(
    "ref-unknown",
    { referralCode: "deadbeef" },
    { localAddress: isLoopback ? SPARE_ADDRESS_2 : undefined },
  );
  if (limited(unknown)) {
    skip("unknown referral code does not break registration", "register rate limit");
  } else {
    check(
      "unknown referral code does not break registration",
      unknown.status === 200 && !!unknown.json.accessToken,
      `status ${unknown.status}`,
    );
  }

  // Distinct source address: attribution is legitimate and must be recorded.
  const referred = await registerUser("ref-b", { referralCode: stats.json.code }, {
    localAddress: LOCAL_ADDRESS,
  });
  if (limited(referred)) {
    skip("referral attribution", "register rate limit; re-run later");
    return null;
  }
  const attributed = await call("/me/referrals", referrer.json.accessToken);
  check(
    "referral from a distinct network is attributed as pending",
    attributed.json.total === 1 && attributed.json.pending === 1,
    `total ${attributed.json.total}, pending ${attributed.json.pending}`,
  );
  if (attributed.json.total !== 1) {
    console.log(
      `      (attribution needs a distinct client IP; SMOKE_LOCAL_ADDRESS=${LOCAL_ADDRESS})`,
    );
    return null;
  }

  // Starter bonuses are credited at signup but held as pending: the $0.50
  // welcome bonus for everyone, plus $0.50 for a referred user. None of it is
  // spendable before the user's own verified earnings reach $5.00.
  const referredStart = await call("/me/balance", referred.json.accessToken);
  check(
    "referred user starts with $1.00 of pending starter bonuses",
    Number(referredStart.json.pendingMicro) === 1_000_000 &&
      Number(referredStart.json.availableMicro) === 0,
    `pending ${referredStart.json.pendingMicro}, available ${referredStart.json.availableMicro}`,
  );
  const rewardsStart = await call("/me/rewards", referred.json.accessToken);
  const firstMilestone = rewardsStart.json?.milestones?.[0];
  check(
    "reward milestones are priced in verified earnings",
    rewardsStart.status === 200 &&
      rewardsStart.json.earnedMicro === 0 &&
      Number.isInteger(firstMilestone?.requiredEarningsMicro) &&
      firstMilestone.requiredEarningsMicro > 0 &&
      firstMilestone.remainingMicro === firstMilestone.requiredEarningsMicro,
    `status ${rewardsStart.status}, first ${firstMilestone?.name} at ${firstMilestone?.requiredEarningsMicro}`,
  );

  /* Earn $5.00+ as the referred user so the starter bonuses vest. */
  const deviceId = `smoke-${randomUUID()}`;
  // Prefetch the schema maximum so the batch covers every eligible campaign
  // and the run's own campaign is deterministically among the ads, instead of
  // relying on bid-weighted sampling to pick it.
  const prefetched = await alt("/ads/prefetch", referred.json.accessToken, {
    deviceId,
    count: 25,
    platforms: ["openai"],
  });
  const ad =
    // Prefer this run's campaign so the analytics check below can run against
    // a campaign the run's advertiser owns; bid-weighted sampling across all
    // active campaigns can otherwise serve an older run's campaign.
    prefetched.json?.ads?.find((a) => a.campaignId === campaignId) ??
    prefetched.json?.ads?.find((a) => Number(a.cpiMicro) === cpiMicro) ??
    prefetched.json?.ads?.[0];
  check(
    "referred user receives a leased ad",
    prefetched.status === 200 && !!ad?.leaseToken,
    `status ${prefetched.status}, ads ${prefetched.json?.ads?.length ?? 0}`,
  );
  if (!ad) return null;

  const batch = await alt("/telemetry/batch", referred.json.accessToken, {
    batchId: randomUUID(),
    deviceId,
    extensionVersion: "smoke",
    sentAt: Date.now(),
    events: [
      {
        impressionId: randomUUID(),
        leaseToken: ad.leaseToken,
        platform: "openai",
        placement: "thinking_indicator",
        displayMode: "wait_time_only",
        submittedAt: Date.now() - 5_700,
        aiWaitDurationMs: 5_700,
        cumulativeVisibleMs: 5_200,
        hoverMs: 640,
        hoverIntentional: true,
        closedReason: "earned",
        earned: true,
        pohi: {
          inputInteractionScore: 0.9,
          keystrokeCount: 14,
          trustedPasteSeen: false,
          aiMutationVerified: true,
        },
        promptsLastHour: 1,
      },
    ],
  });
  const result = batch.json?.results?.[0];
  const expectedEarn = Math.floor(cpiMicro * 0.55);
  check(
    "verified 5s view pays the 55% user share",
    result?.status === "verified" && result.earnedMicro === expectedEarn,
    `status ${result?.status}, earned ${result?.earnedMicro} of expected ${expectedEarn}`,
  );

  const vested = await call("/me/referrals", referrer.json.accessToken);
  const balance = await call("/me/balance", referrer.json.accessToken);
  check(
    "referral bonus vests after $5.00 of verified earnings (first tier $0.50)",
    vested.json.paid === 1 && vested.json.earnedMicro === 500_000,
    `paid ${vested.json.paid}, earned ${vested.json.earnedMicro}`,
  );
  // The referrer has not earned anything themselves, so their own welcome
  // bonus stays pending while the referral bonus is spendable.
  check(
    "referrer gets the $0.50 tier bonus; their own welcome bonus stays pending",
    Number(balance.json.availableMicro) === 500_000 &&
      Number(balance.json.pendingMicro) === 500_000,
    `available ${balance.json.availableMicro}, pending ${balance.json.pendingMicro}`,
  );
  const referredVested = await call("/me/balance", referred.json.accessToken);
  check(
    "referred user's starter bonuses vest with their own $5.00",
    Number(referredVested.json.pendingMicro) === 0 &&
      Number(referredVested.json.availableMicro) === expectedEarn + 1_000_000,
    `pending ${referredVested.json.pendingMicro}, available ${referredVested.json.availableMicro}`,
  );
  const rewardsAfter = await call("/me/rewards", referred.json.accessToken);
  const reached = rewardsAfter.json?.milestones?.find(
    (m) => m.requiredEarningsMicro > 0 && m.requiredEarningsMicro <= expectedEarn,
  );
  check(
    "verified earnings count toward the first reward milestone",
    rewardsAfter.status === 200 &&
      rewardsAfter.json.earnedMicro === expectedEarn &&
      reached?.remainingMicro === 0 &&
      reached?.progress === 1,
    `earned ${rewardsAfter.json?.earnedMicro}, milestone ${reached?.name ?? "none"} remaining ${reached?.remainingMicro}`,
  );

  // The verified view above carried an intentional hover, so the campaign's
  // analytics must report the hover rate as intentional hovers / views in
  // both the totals and the per-geo rows. The database persists across runs,
  // so assert the ratio, not absolute counts. Only this run's advertiser can
  // read the analytics, so the check only runs when the impression landed on
  // the campaign created by this run.
  if (ad.campaignId !== campaignId) {
    skip(
      "campaign analytics report the hover rate",
      "the served ad belongs to another advertiser's campaign",
    );
  } else {
    const analytics = await call(
      `/advertiser/campaigns/${ad.campaignId}/analytics`,
      advertiserToken,
    );
    const totals = analytics.json?.totals;
    const expectedRate = totals?.views > 0 ? totals.intentionalHovers / totals.views : 0;
    check(
      "campaign analytics report the hover rate",
      analytics.status === 200 &&
        totals?.views >= 1 &&
        totals?.intentionalHovers >= 1 &&
        Math.abs((totals?.hoverRate ?? -1) - expectedRate) < 1e-9 &&
        analytics.json?.geo?.every(
          (g) => Math.abs(g.hoverRate - (g.views > 0 ? g.intentionalHovers / g.views : 0)) < 1e-9,
        ),
      `status ${analytics.status}, views ${totals?.views}, hovers ${totals?.intentionalHovers}, hoverRate ${totals?.hoverRate}`,
    );
  }
  return referred.json.accessToken;
}

async function main() {
  if (!(await waitForApi())) {
    console.error(`API is not reachable at ${API}`);
    process.exit(1);
  }
  if (!isLoopback) {
    console.log(
      `note: ${base.hostname} is not loopback, so the distinct-IP referral leg will be skipped`,
    );
  }

  if (ADMIN_KEY || process.env.ADMIN_SESSION) {
    try {
      const { token } = await openOperatorSession(API, ADMIN_KEY);
      OPERATOR = { "x-admin-session": token };
      check("operator signs in with key + authenticator code", true);
    } catch (error) {
      check("operator signs in with key + authenticator code", false, error.message);
    }
  }

  const advertiserToken = await advertiserChecks();
  // A high bid is not a shortcut around the vesting rule: one verified view
  // earns $5.50, crossing the $5.00 starter-bonus vest and payout threshold,
  // so the reviewer payout leg can run against a freshly created account.
  const cpiMicro = 10_000_000;
  const campaign = await campaignChecks(advertiserToken, cpiMicro);
  // Serving is gated on prepaid balance, so fund before the referral leg
  // tries to earn from this campaign.
  await fundChecks(advertiserToken, campaign?.status === "active" ? campaign.id : null);
  let referredToken = null;
  if (campaign?.status === "active" && isLoopback) {
    referredToken = await referralChecks(advertiserToken, campaign.id, cpiMicro);
  } else if (campaign?.status !== "active") {
    check("referral vesting", false, "skipped: no active campaign to serve");
  }

  await adminChecks(advertiserToken, referredToken);

  const failed = results.filter((r) => !r.ok);
  const passed = results.length - failed.length;
  console.log(
    `\n${passed}/${results.length} checks passed` +
      (skipped.length ? `, ${skipped.length} skipped` : "") +
      (failed.length ? ` — failing: ${failed.map((f) => f.name).join(", ")}` : ""),
  );
  process.exit(failed.length ? 1 : 0);
}

await main();
