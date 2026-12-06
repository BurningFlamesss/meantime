import http from "node:http";
import { openOperatorSession } from "./operator-session.mjs";

const API = process.env.API_ORIGIN ?? "http://127.0.0.1:3001";
const ADMIN_KEY =
  process.env.ADMIN_API_KEY?.split(",")[0]?.trim() || "dev-only-admin-key-change-me";

let ipIndex = 10;
function nextIp() {
  return `127.0.0.${ipIndex++}`;
}

function req(path, method = "GET", body = null, token = null, headers = {}, localAddress = nextIp()) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, API);
    const payload = body ? JSON.stringify(body) : null;
    const reqHeaders = {
      ...(payload ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    };

    const client = http.request(
      url,
      {
        method,
        headers: reqHeaders,
        localAddress,
        timeout: 10_000,
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => {
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, json, text });
        });
      },
    );
    client.on("error", reject);
    if (payload) client.write(payload);
    client.end();
  });
}

async function run() {
  console.log("=== Testing Moderation Overturn, Lease Reservation & Staleness Verification ===");

  // Admin routes take a console session (key + authenticator code); see
  // scripts/operator-session.mjs for ADMIN_TOTP_FILE / ADMIN_TOTP_SECRET.
  const { token: operatorToken } = await openOperatorSession(API.replace(/\/+$/, ""), ADMIN_KEY);
  const OPERATOR = { "x-admin-session": operatorToken };

  // 1. Register User 1
  const user1Res = await req("/auth/register", "POST", {
    email: `user-1-${Date.now()}@example.com`,
    password: "password-123456",
    deviceId: "device-1",
  });
  if (user1Res.status !== 200) throw new Error(`User register failed: ${user1Res.status} ${user1Res.text}`);
  const user1Token = user1Res.json.accessToken;

  // 2. Register an Advertiser
  const advRes = await req("/advertiser/register", "POST", {
    email: `adv-${Date.now()}@example.com`,
    password: "password-123456",
    companyName: "Test DevTools Corp",
  });
  if (advRes.status !== 200) throw new Error(`Adv register failed: ${advRes.status} ${advRes.text}`);
  const advToken = advRes.json.accessToken;

  // 3. Create active campaign
  const campRes = await req(
    "/advertiser/campaigns",
    "POST",
    {
      name: "Acme CI Parallel Tests",
      headline: "Ship faster with Acme CI",
      bodyText: "Run your test suite in parallel. Start free, no card required.",
      ctaText: "Start free",
      targetUrl: "https://acme-ci.com/pricing",
      cpiMicro: 10000, // $0.01
      dailyBudgetMicro: 30000, // $0.03 (3 views)
      durationSec: 5,
      targetPlatforms: ["openai"],
    },
    advToken,
  );
  if (campRes.status !== 200) throw new Error(`Create campaign failed: ${campRes.status} ${campRes.text}`);
  const campaignId = campRes.json.campaign.id;
  const initialStatus = campRes.json.campaign.status;
  const initialDecision = campRes.json.campaign.moderationDecision;
  console.log(`Created campaign ${campaignId}: status=${initialStatus}, decision=${initialDecision}`);

  // If in draft (needs_review), have admin approve it
  if (initialStatus !== "active") {
    const approved = await req(`/admin/campaigns/${campaignId}/review`, "POST", { decision: "approve", notes: "Initial approval" }, null, OPERATOR);
    if (approved.status !== 200) throw new Error(`Campaign approval failed: ${approved.status} ${approved.text}`);
  }

  // Advertisers are prepaid: prefetch skips a campaign whose balance cannot
  // cover one view, so credit a bank top-up the way an operator would.
  const topUp = await req("/advertiser/funds", "POST", { amountMicro: 60_000_000, method: "bank_transfer", payerReference: "VERIFY LTD" }, advToken);
  if (topUp.status !== 201) throw new Error(`Top-up request failed: ${topUp.status} ${topUp.text}`);
  const credited = await req(`/admin/funds/${topUp.json.id}/review`, "POST", { decision: "approve", receiptReference: `VERIFY-${Date.now()}` }, null, OPERATOR);
  if (credited.status !== 200) throw new Error(`Top-up credit failed: ${credited.status} ${credited.text}`);

  // 4. Prefetch ads for User 1: lease should be issued
  const preRes = await req("/ads/prefetch", "POST", { deviceId: "device-1", count: 25, platforms: ["openai"] }, user1Token);
  if (preRes.status !== 200) throw new Error(`Prefetch failed: ${preRes.status} ${preRes.text}`);
  const issuedLease = preRes.json.ads.find((a) => a.campaignId === campaignId);
  if (!issuedLease) throw new Error("Expected campaign to be included in prefetch");
  console.log("PASS: Lease issued for campaign with available quota:", issuedLease.leaseId);

  // 5. Test POST /ads/validate-leases: lease should be VALID initially
  const valRes = await req("/ads/validate-leases", "POST", { leaseIds: [issuedLease.leaseId] }, user1Token);
  if (valRes.status !== 200) throw new Error(`Validate leases failed: ${valRes.status} ${valRes.text}`);
  if (!valRes.json.validLeaseIds.includes(issuedLease.leaseId)) {
    throw new Error(`Expected lease to be valid, got: ${JSON.stringify(valRes.json)}`);
  }
  console.log("PASS: POST /ads/validate-leases marks active lease as valid");

  // 6. Test Admin Overturn: Admin rejects the active campaign!
  const rejectRes = await req(
    `/admin/campaigns/${campaignId}/review`,
    "POST",
    { decision: "reject", notes: "Overturned by safety review" },
    null,
    OPERATOR,
  );
  if (rejectRes.status !== 200) throw new Error(`Admin reject failed: ${rejectRes.status} ${rejectRes.text}`);
  if (rejectRes.json.status !== "rejected" || rejectRes.json.moderationDecision !== "auto_rejected") {
    throw new Error(`Expected campaign to be rejected, got ${rejectRes.json.status}`);
  }
  console.log("PASS: Admin overturned active campaign to rejected");

  // 7. Test POST /ads/validate-leases AFTER rejection: lease must now be STALE!
  const valRes2 = await req("/ads/validate-leases", "POST", { leaseIds: [issuedLease.leaseId] }, user1Token);
  if (!valRes2.json.staleLeaseIds.includes(issuedLease.leaseId)) {
    throw new Error(`Expected lease to be stale after campaign rejection, got: ${JSON.stringify(valRes2.json)}`);
  }
  console.log("PASS: Extension staleness check flagged revoked campaign lease as stale");

  // 8. Test Admin Overturn in reverse: Admin approves the rejected campaign!
  const approveRes = await req(
    `/admin/campaigns/${campaignId}/review`,
    "POST",
    { decision: "approve", notes: "Re-approved upon advertiser appeal" },
    null,
    OPERATOR,
  );
  if (approveRes.status !== 200) throw new Error(`Admin approve failed: ${approveRes.status} ${approveRes.text}`);
  if (approveRes.json.status !== "active" || approveRes.json.moderationDecision !== "auto_approved") {
    throw new Error(`Expected campaign to be active, got ${approveRes.json.status}`);
  }
  console.log("PASS: Admin overturned rejected campaign to approved/active");

  // 9. Test GET /admin/campaigns query filters
  const listRes = await req("/admin/campaigns?status=active", "GET", null, null, OPERATOR);
  if (listRes.status !== 200) throw new Error(`Admin campaigns list failed: ${listRes.status}`);
  if (!listRes.json.campaigns.some((c) => c.id === campaignId)) {
    throw new Error("Expected campaign to be in admin active list");
  }
  console.log("PASS: GET /admin/campaigns queries active campaigns correctly");

  // 10. Test In-flight Lease Quota Reservation (750 views for 750 users, no over-issuance)
  console.log("\n--- Testing In-flight Lease Quota Reservation ---");
  // Create a high-priority campaign with daily budget of exactly 2 views ($0.02 at $0.01 CPI)
  const quotaCampRes = await req(
    "/advertiser/campaigns",
    "POST",
    {
      name: "Strict Quota Cloud VPS",
      headline: "Ship faster with Acme Cloud",
      bodyText: "Only 2 server instances available today. Deploy instantly.",
      ctaText: "Deploy now",
      targetUrl: "https://acme-cloud.example.com/deploy",
      cpiMicro: 10000000, // High CPI ($10.00) so it's guaranteed top pick
      dailyBudgetMicro: 20000000, // $20.00 -> exactly 2 views allowed
      durationSec: 5,
      targetPlatforms: ["openai"],
    },
    advToken,
  );
  if (quotaCampRes.status !== 200) throw new Error(`Create quota campaign failed: ${quotaCampRes.status} ${quotaCampRes.text}`);
  const qId = quotaCampRes.json.campaign.id;
  if (quotaCampRes.json.campaign.status !== "active") {
    await req(`/admin/campaigns/${qId}/review`, "POST", { decision: "approve", notes: "Approve quota test" }, null, OPERATOR);
  }

  // User A prefetches (leases 1/2)
  const preA = await req("/ads/prefetch", "POST", { deviceId: "device-A", count: 25, platforms: ["openai"] }, user1Token);
  const leaseA = preA.json.ads.find((a) => a.campaignId === qId);
  if (!leaseA) throw new Error("Expected User A to receive quota campaign (1 of 2)");
  console.log("PASS: User A issued in-flight lease (1/2 quota):", leaseA.leaseId);

  // Register User B and prefetch (leases 2/2)
  const userBRes = await req("/auth/register", "POST", { email: `user-b-${Date.now()}@example.com`, password: "password-123456", deviceId: "device-B" });
  if (userBRes.status !== 200) throw new Error(`Register User B failed: ${userBRes.status} ${userBRes.text}`);
  const preB = await req("/ads/prefetch", "POST", { deviceId: "device-B", count: 25, platforms: ["openai"] }, userBRes.json.accessToken);
  const leaseB = preB.json.ads.find((a) => a.campaignId === qId);
  if (!leaseB) throw new Error("Expected User B to receive quota campaign (2 of 2)");
  console.log("PASS: User B issued in-flight lease (2/2 quota):", leaseB.leaseId);

  // Register User C and prefetch (3rd user: quota is 2/2 fully reserved in-flight!)
  const userCRes = await req("/auth/register", "POST", { email: `user-c-${Date.now()}@example.com`, password: "password-123456", deviceId: "device-C" });
  if (userCRes.status !== 200) throw new Error(`Register User C failed: ${userCRes.status} ${userCRes.text}`);
  const preC = await req("/ads/prefetch", "POST", { deviceId: "device-C", count: 25, platforms: ["openai"] }, userCRes.json.accessToken);
  const leaseC = preC.json.ads.find((a) => a.campaignId === qId);
  if (leaseC) {
    throw new Error("Quota reservation failed! User C received campaign even though 2/2 views were already reserved in-flight!");
  }
  console.log("PASS: User C correctly excluded from prefetch because 2/2 available views are reserved in-flight");

  // 11. Test GET /admin/ledger/reconcile
  console.log("\n--- Testing Programmatic Ledger Reconciliation ---");
  const reconcileRes = await req("/admin/ledger/reconcile", "GET", null, null, OPERATOR);
  if (reconcileRes.status !== 200) {
    throw new Error(`Ledger reconcile endpoint failed: ${reconcileRes.status} ${reconcileRes.text}`);
  }
  if (!reconcileRes.json.balanced || reconcileRes.json.overallSumMicro !== "0" || reconcileRes.json.unbalancedGroupCount !== 0) {
    throw new Error(`Ledger imbalance detected by API: ${JSON.stringify(reconcileRes.json)}`);
  }
  console.log(`PASS: GET /admin/ledger/reconcile confirmed zero-sum books across ${reconcileRes.json.totalEntries} entries`);

  // 12. Test GET /admin/payouts
  console.log("\n--- Testing Payout Settlement & Administration ---");
  const payoutsListRes = await req("/admin/payouts?status=all", "GET", null, null, OPERATOR);
  if (payoutsListRes.status !== 200) {
    throw new Error(`GET /admin/payouts failed: ${payoutsListRes.status} ${payoutsListRes.text}`);
  }
  console.log(`PASS: GET /admin/payouts returned ${payoutsListRes.json.payouts.length} payout records`);

  console.log("\nALL VERIFICATION LAYER, OVERTURN & SOLIDIFICATION TESTS PASSED SUCCESSFULLY!");
}

run().catch((err) => {
  console.error("FAIL:", err);
  process.exit(1);
});
