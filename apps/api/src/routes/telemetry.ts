import type { FastifyInstance } from "fastify";
import { and, desc, eq, gte, isNull } from "drizzle-orm";
import {
  CAMPAIGN_DURATION,
  REVENUE_SHARE,
  telemetryBatchSchema,
  verifyLeaseToken,
  type ImpressionEvent,
  type TelemetryBatchResponse,
  type TelemetryEventResult,
} from "@meantime/shared";
import {
  adLeases,
  advertisers,
  campaignVariants,
  campaigns,
  impressions,
  telemetryBatches,
} from "@meantime/shared/db";
import type { AppContext } from "../context.js";
import { requireUser } from "../context.js";
import { ACCOUNTS, balanceOf, postTransfer } from "../ledger.js";
import { analyzeCadence, type CadenceFinding } from "../fraud/cadence.js";
import { logFraud } from "../fraud/trust.js";
import { clusterForIp } from "../geo.js";
import {
  maybeQualifyReferral,
  maybeVestStarterBonuses,
  qualifyingAdvertisingEarningsMicro,
} from "../referrals.js";
import { rateLimit } from "../rate-limit.js";

export async function telemetryRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post("/telemetry/batch", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    if (!(await rateLimit(req, reply, "telemetry", 30, 60_000, auth.userId))) return;
    const userId = auth.userId;

    const batch = telemetryBatchSchema.parse(req.body);
    const geoCluster = clusterForIp(req.ip, ctx.env.IP_HASH_SALT);

    // Pull the last hour of history for cadence analysis.
    const hourAgo = new Date(Date.now() - 3600_000);
    const recent = await ctx.db
      .select({
        submittedAt: impressions.submittedAt,
        cumulativeVisibleMs: impressions.cumulativeVisibleMs,
      })
      .from(impressions)
      .where(and(eq(impressions.userId, userId), gte(impressions.createdAt, hourAgo)))
      .orderBy(desc(impressions.createdAt))
      .limit(200);

    const findings: CadenceFinding[] = analyzeCadence(
      batch.events as ImpressionEvent[],
      recent.map((r) => r.submittedAt.getTime()),
      recent.map((r) => r.cumulativeVisibleMs),
    );
    const criticalFindings = findings.filter((f) => f.severity === "critical");

    const [batchRow] = await ctx.db
      .insert(telemetryBatches)
      .values({
        userId,
        deviceId: auth.deviceId ?? null,
        extensionVersion: batch.extensionVersion,
        eventCount: batch.events.length,
        acceptedCount: 0,
        cadenceFindings: findings.map((f) => f.rule),
      })
      .returning();
    if (!batchRow) return reply.code(500).send({ error: "batch_failed" });

    const results: TelemetryEventResult[] = [];
    let accepted = 0;
    let flagged = 0;

    for (const event of batch.events) {
      const result = await processEvent(
        ctx, userId, auth.deviceId ?? batch.deviceId, batchRow.id, event, criticalFindings, geoCluster,
      );
      results.push(result);
      if (result.status === "verified") accepted++;
      if (result.status === "flagged") flagged++;
    }

    await ctx.db
      .update(telemetryBatches)
      .set({ acceptedCount: accepted, flaggedCount: flagged })
      .where(eq(telemetryBatches.id, batchRow.id));

    for (const f of findings) {
      await logFraud(ctx.db, {
        userId,
        severity: f.severity,
        rule: f.rule,
        detail: f.detail,
      });
    }

    // One row per batch, not per event: a copied token replays many leases.
    const foreignLeases = results.filter((r) => r.reasons.includes("lease_device_mismatch")).length;
    if (foreignLeases > 0) {
      await logFraud(ctx.db, {
        userId,
        severity: "warning",
        rule: "lease_device_mismatch",
        detail: { leases: foreignLeases, deviceBound: auth.deviceId !== undefined },
      });
    }

    const response: TelemetryBatchResponse = { accepted, results };
    return response;
  });
}

/**
 * One event, settled exactly once.
 *
 * Ordering is deliberate:
 *  1. Verify the lease HMAC and bind it to the authenticated user.
 *  2. Claim the lease with a single conditional UPDATE. Two concurrent
 *     submissions cannot both win, whether or not Redis is reachable.
 *  3. Score PoHI / viewport / cadence.
 *  4. For a payable view, lock the campaign row, enforce its daily budget,
 *     insert the impression (client UUID is the idempotency key), post the
 *     ledger transfers and update spend inside one transaction.
 *
 * A crash between steps loses at most one lease; it can never double-pay.
 */
async function processEvent(
  ctx: AppContext,
  userId: string,
  deviceId: string,
  batchId: string,
  event: ImpressionEvent,
  batchCriticalFindings: CadenceFinding[],
  geoCluster: string,
): Promise<TelemetryEventResult> {
  const reasons: string[] = [];

  /* ---- Layer 1: cryptographic lease validation ---- */
  const verification = await verifyLeaseToken(
    event.leaseToken,
    ctx.env.LEASE_HMAC_SECRET,
    Math.floor(Date.now() / 1000),
  );
  if (!verification.ok || !verification.payload) {
    reasons.push(`lease_${verification.reason ?? "invalid"}`);
    // No verified campaign id, so there is nothing safe to attach the row to.
    return { impressionId: event.impressionId, status: "rejected", earnedMicro: 0, reasons };
  }
  const lease = verification.payload;
  if (lease.uid !== userId) {
    reasons.push("lease_user_mismatch");
    return { impressionId: event.impressionId, status: "rejected", earnedMicro: 0, reasons };
  }
  // A lease is bound to the device it was issued to. Checked before the claim
  // so a token copied to another device cannot even burn the lease. The device
  // is resolved as prefetch resolved it: the token's device row when it has
  // one, otherwise the client's own id, which is all prefetch had to sign.
  if (lease.did !== deviceId) {
    reasons.push("lease_device_mismatch");
    return { impressionId: event.impressionId, status: "rejected", earnedMicro: 0, reasons };
  }

  // Single-use enforcement is the DB row itself. Redis would only be a cache:
  // marking it first can reject a lease whose DB write never happened.
  const claimed = await ctx.db
    .update(adLeases)
    .set({ consumedAt: new Date(), consumedImpressionId: event.impressionId })
    .where(and(eq(adLeases.id, lease.lid), isNull(adLeases.consumedAt)))
    .returning({
      campaignId: adLeases.campaignId,
      variantId: adLeases.variantId,
      cpiMicro: adLeases.cpiMicro,
      durationSec: adLeases.durationSec,
    });

  const claimedRow = claimed[0];
  if (!claimedRow) {
    reasons.push("lease_already_consumed");
    await persist(
      ctx, batchId, userId, event, lease.lid, "rejected", reasons, 0n, lease.cid, geoCluster,
      lease.dur ?? CAMPAIGN_DURATION.DEFAULT_SEC,
    );
    return { impressionId: event.impressionId, status: "rejected", earnedMicro: 0, reasons };
  }
  const campaignId = claimedRow.campaignId;
  // The lease row is the record of what was served. Leases minted before it
  // carried these fall back to the signed payload, then to the campaign.
  const leaseDurationSec = claimedRow.durationSec ?? lease.dur ?? CAMPAIGN_DURATION.DEFAULT_SEC;
  const leaseVariantId = claimedRow.variantId;
  if (campaignId !== lease.cid) {
    reasons.push("lease_campaign_mismatch");
    await persist(
      ctx, batchId, userId, event, lease.lid, "rejected", reasons, 0n, campaignId, geoCluster,
      leaseDurationSec,
    );
    return { impressionId: event.impressionId, status: "rejected", earnedMicro: 0, reasons };
  }

  /* ---- Layer 2: proof of human interaction ---- */
  if (event.pohi.inputInteractionScore < 0.25) reasons.push("no_trusted_input");
  if (!event.pohi.aiMutationVerified) reasons.push("no_ai_mutation");

  /* ---- Threshold & batch-level cadence ---- */
  // The signed lease carries the required view duration as issued by the
  // server (auth-ads.ts sets `dur` at lease creation). Never consult the
  // client-reported `event.durationSec` here: that would let a client claim
  // a 2-second requirement against a 15-second campaign. The 5s fallback
  // only exists for legacy leases minted before `dur` was signed into the
  // payload, and fails closed to the default duration.
  const requiredMs = leaseDurationSec * 1_000;
  const viewableEnough = event.cumulativeVisibleMs >= requiredMs;
  if (!viewableEnough) reasons.push("below_threshold");
  if (batchCriticalFindings.length > 0) reasons.push(...batchCriticalFindings.map((f) => f.rule));

  const verified = reasons.length === 0 && viewableEnough;
  const status: "verified" | "rejected" | "flagged" = verified
    ? "verified"
    : batchCriticalFindings.length > 0
      ? "flagged"
      : "rejected";

  if (!verified) {
    await persist(
      ctx, batchId, userId, event, lease.lid, status, reasons, 0n, campaignId, geoCluster,
      leaseDurationSec,
    );
    return { impressionId: event.impressionId, status, earnedMicro: 0, reasons };
  }

  /* ---- Revenue share (55/45) on verified views, budget-gated ---- */
  const settlement = await ctx.db.transaction(async (tx) => {
    // Lock the campaign so concurrent views cannot both spend the last dollar.
    const [campaign] = await tx
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .for("update")
      .limit(1);
    if (!campaign) return { ok: false as const, reason: "campaign_missing" };
    // A lease outlives the campaign state it was issued under: the advertiser
    // may pause, or an admin may pull, the campaign while the ad is on screen.
    // Only a running campaign pays. `exhausted` still settles here because the
    // budget checks below decide it, and prefetch revives it the next day.
    if (campaign.status !== "active" && campaign.status !== "exhausted") {
      return { ok: false as const, reason: "campaign_not_running" };
    }

    // A withdrawn creative stops paying: an admin pulled that copy, so a view
    // of it is not something the advertiser should be charged for.
    if (leaseVariantId) {
      const [variant] = await tx
        .select({ decision: campaignVariants.moderationDecision })
        .from(campaignVariants)
        .where(and(eq(campaignVariants.id, leaseVariantId), eq(campaignVariants.campaignId, campaign.id)))
        .limit(1);
      if (variant?.decision !== "auto_approved") {
        return { ok: false as const, reason: "variant_withdrawn" };
      }
    }

    // Charge the price the view was served at. A bid changed after prefetch
    // must not reprice views already on screen; legacy leases use the bid.
    const priceMicro = claimedRow.cpiMicro ?? campaign.cpiMicro;
    const today = new Date().toISOString().slice(0, 10);
    const spentToday = campaign.spendDate === today ? campaign.spentTodayMicro : 0n;
    const nextTotal = campaign.spentTotalMicro + priceMicro;
    const exceedsDaily = spentToday + priceMicro > campaign.dailyBudgetMicro;
    const exceedsTotal =
      campaign.totalBudgetMicro !== null && nextTotal > campaign.totalBudgetMicro;
    if (exceedsDaily || exceedsTotal) {
      if (campaign.status === "active") {
        await tx
          .update(campaigns)
          .set({ status: "exhausted", updatedAt: new Date() })
          .where(eq(campaigns.id, campaign.id));
      }
      return { ok: false as const, reason: "campaign_budget_exhausted" };
    }

    // Prepaid funding: lock the advertiser row so views on two of their
    // campaigns cannot both spend the last cent, then require the ledger
    // balance to cover this view. Prefetch already reserves leased views
    // against the balance, so this only trips on a genuine shortfall.
    await tx
      .select({ id: advertisers.id })
      .from(advertisers)
      .where(eq(advertisers.id, campaign.advertiserId))
      .for("update")
      .limit(1);
    const funded = await balanceOf(tx, ACCOUNTS.advertiser(campaign.advertiserId));
    if (funded < priceMicro) {
      return { ok: false as const, reason: "advertiser_funds_exhausted" };
    }

    const earnedMicro = (priceMicro * BigInt(REVENUE_SHARE.USER_BPS)) / 10_000n;
    const platformMicro = priceMicro - earnedMicro;

    // Idempotency gate: the client UUID is the primary key. A duplicate event
    // (even one carrying a different valid lease) cannot credit twice.
    const inserted = await tx
      .insert(impressions)
      .values({
        id: event.impressionId,
        batchId,
        leaseId: lease.lid,
        userId,
        campaignId,
        variantId: leaseVariantId,
        waitingSessionId: event.waitingSessionId ?? null,
        rotationIndex: event.rotationIndex ?? 0,
        platform: event.platform,
        placement: event.placement,
        displayMode: event.displayMode,
        submittedAt: new Date(event.submittedAt),
        aiWaitDurationMs: Math.round(event.aiWaitDurationMs),
        cumulativeVisibleMs: Math.round(event.cumulativeVisibleMs),
        hoverMs: Math.round(event.hoverMs ?? 0),
        hoverIntentional: event.hoverIntentional ?? false,
        durationSec: leaseDurationSec,
        geoCluster,
        earned: true,
        earnedMicro,
        status: "verified",
        rejectionReasons: [],
        pohi: event.pohi,
      })
      .onConflictDoNothing()
      .returning({ id: impressions.id });
    if (inserted.length === 0) return { ok: false as const, reason: "impression_duplicate" };

    await postTransfer(tx, {
      entryType: "advertiser_spend",
      from: ACCOUNTS.advertiser(campaign.advertiserId),
      to: ACCOUNTS.platformFloat,
      amountMicro: priceMicro,
      referenceType: "impression",
      referenceId: event.impressionId,
    });
    await postTransfer(tx, {
      entryType: "ad_revenue_share",
      from: ACCOUNTS.platformFloat,
      to: ACCOUNTS.user(userId),
      amountMicro: earnedMicro,
      referenceType: "impression",
      referenceId: event.impressionId,
    });
    await postTransfer(tx, {
      entryType: "ad_revenue_share",
      from: ACCOUNTS.platformFloat,
      to: ACCOUNTS.platformRevenue,
      amountMicro: platformMicro,
      referenceType: "impression",
      referenceId: event.impressionId,
    });

    const nextSpentToday = spentToday + priceMicro;
    const isExhausted =
      nextSpentToday >= campaign.dailyBudgetMicro ||
      (campaign.totalBudgetMicro !== null && nextTotal >= campaign.totalBudgetMicro);

    await tx
      .update(campaigns)
      .set({
        spentTodayMicro: nextSpentToday,
        spentTotalMicro: nextTotal,
        spendDate: today,
        status: isExhausted ? "exhausted" : "active",
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, campaign.id));

    // Vesting runs inside the same transaction as the credit: the starter
    // bonuses unlock and the referral pays at $5 of verified ad earnings.
    const lifetimeEarned = await qualifyingAdvertisingEarningsMicro(tx, userId);
    await maybeVestStarterBonuses(tx, userId, lifetimeEarned);
    await maybeQualifyReferral(tx, userId, lifetimeEarned);

    return { ok: true as const, earnedMicro };
  });

  if (!settlement.ok) {
    reasons.push(settlement.reason);
    await persist(
      ctx, batchId, userId, event, lease.lid, "rejected", reasons, 0n, campaignId, geoCluster,
      leaseDurationSec,
    );
    return { impressionId: event.impressionId, status: "rejected", earnedMicro: 0, reasons };
  }

  return {
    impressionId: event.impressionId,
    status: "verified",
    earnedMicro: Number(settlement.earnedMicro),
    reasons,
  };
}

async function persist(
  ctx: AppContext,
  batchId: string,
  userId: string,
  event: ImpressionEvent,
  leaseId: string,
  status: "verified" | "rejected" | "flagged",
  reasons: string[],
  earnedMicro: bigint,
  campaignId: string | null,
  geoCluster: string = "XX-UNKNOWN",
  /** Server-authoritative view duration from the verified lease, never the client claim. */
  durationSec: number = CAMPAIGN_DURATION.DEFAULT_SEC,
): Promise<void> {
  if (!campaignId) return;
  try {
    await ctx.db
      .insert(impressions)
      .values({
      id: event.impressionId,
      batchId,
      leaseId,
      userId,
      campaignId,
      waitingSessionId: event.waitingSessionId ?? null,
      rotationIndex: event.rotationIndex ?? 0,
      platform: event.platform,
      placement: event.placement,
      displayMode: event.displayMode,
      submittedAt: new Date(event.submittedAt),
      aiWaitDurationMs: Math.round(event.aiWaitDurationMs),
      cumulativeVisibleMs: Math.round(event.cumulativeVisibleMs),
      hoverMs: Math.round(event.hoverMs ?? 0),
      hoverIntentional: event.hoverIntentional ?? false,
      durationSec,
      geoCluster,
      earned: false,
      earnedMicro,
      status,
      rejectionReasons: reasons,
        pohi: event.pohi,
      })
      .onConflictDoNothing();
  } catch {
    // Audit rows must never turn a settled event into a 500. The authoritative
    // credit (if any) already committed in the settlement transaction.
  }
}
