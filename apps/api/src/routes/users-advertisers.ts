import { createHmac } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { S3Client, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  PAYOUT_THRESHOLD_MICRO,
  SOCIAL_TASK_REWARD_USD,
  INTEREST_IDS,
  campaignInputSchema,
  campaignSettingsUpdateSchema,
  campaignVariantsInputSchema,
  clickEventSchema,
  minCpiForDuration,
  requiredViewSec,
  isNepalWalletMethod,
  normalizeNepalWalletId,
  payoutRequestSchema,
  profileUpdateSchema,
  summarizeFilteredViews,
  type FilteredViewBreakdown,
  taskPresignSchema,
  taskSubmissionSchema,
  userSettingsUpdateSchema,
  verifyLeaseToken,
  PROOF_CONTENT_TYPES as PROOF_CONTENT_TYPES_LIST,
  type CampaignStats,
  type ImpressionSummary,
  type TaskSubmission,
  type TransparencyLogEntry,
  type UserBalance,
} from "@meantime/shared";
import {
  campaigns,
  campaignVariants,
  clickEvents,
  impressions,
  payoutDestinations,
  payoutRequests,
  referrals,
  socialTasks,
  users,
  advertisers,
  type Db,
} from "@meantime/shared/db";
import type { AppContext } from "../context.js";
import { countedClicksFor } from "../clicks.js";
import { requireAdvertiser, requireUser } from "../context.js";
import { ACCOUNTS, balanceOf, postTransfer } from "../ledger.js";
import { computeTrustScore, verdictFor, logFraud } from "../fraud/trust.js";
import { moderateCampaign, moderateTask, layaConfigFromEnv } from "../moderation/laya.js";
import { resolveGeo, clusterForIp } from "../geo.js";

/**
 * Views of a campaign that were recorded but not charged, by public outcome.
 * Grouping by the stored reasons keeps this one small query; the mapping to
 * coarse outcomes (which hides fraud rule names) happens in shared code.
 */
async function filteredViews(
  db: Db,
  campaignId: string,
): Promise<FilteredViewBreakdown> {
  const rows = await db
    .select({
      status: impressions.status,
      reasons: impressions.rejectionReasons,
      count: sql<string>`count(*)`,
    })
    .from(impressions)
    .where(
      and(
        eq(impressions.campaignId, campaignId),
        eq(impressions.earned, false),
      ),
    )
    .groupBy(impressions.status, impressions.rejectionReasons);
  return summarizeFilteredViews(
    rows.map((r) => ({
      earned: false,
      status: r.status,
      reasons: r.reasons,
      count: Number(r.count),
    })),
  );
}
import { referralCodeFor } from "../referrals.js";
import { rateLimit } from "../rate-limit.js";

function s3(ctx: AppContext): S3Client {
  return new S3Client({
    endpoint: ctx.env.S3_ENDPOINT,
    region: ctx.env.S3_REGION,
    credentials: { accessKeyId: ctx.env.S3_ACCESS_KEY, secretAccessKey: ctx.env.S3_SECRET_KEY },
    forcePathStyle: true,
    // Newer SDKs add a CRC32 of the empty presign payload to the URL. A real
    // upload then carries different bytes and storage rejects the checksum,
    // so presigned PUTs must not pin a request checksum.
    requestChecksumCalculation: "WHEN_REQUIRED",
  });
}

const MAX_PROOF_BYTES = 5 * 1024 * 1024;
const PROOF_CONTENT_TYPES = new Set<string>(PROOF_CONTENT_TYPES_LIST);

/**
 * A presigned key only proves the client asked for a URL. Confirm the object
 * was actually uploaded, is a plausible screenshot, and is bounded in size
 * before a proof can enter the review queue. Storage being unreachable fails
 * closed: an unverifiable proof must not look acceptable to a reviewer.
 */
async function verifyProofObject(
  ctx: AppContext,
  key: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  try {
    const head = await s3(ctx).send(
      new HeadObjectCommand({ Bucket: ctx.env.S3_BUCKET, Key: key }),
    );
    const size = head.ContentLength ?? 0;
    const contentType = (head.ContentType ?? "").toLowerCase();
    if (size <= 0) return { ok: false, status: 400, error: "proof_empty" };
    if (size > MAX_PROOF_BYTES) return { ok: false, status: 400, error: "proof_too_large" };
    if (!PROOF_CONTENT_TYPES.has(contentType)) {
      return { ok: false, status: 400, error: "proof_not_an_image" };
    }
    return { ok: true };
  } catch (error) {
    const meta = (error as { $metadata?: { httpStatusCode?: number } }).$metadata;
    if (meta?.httpStatusCode === 404 || (error as Error).name === "NotFound") {
      return { ok: false, status: 400, error: "proof_missing" };
    }
    return { ok: false, status: 503, error: "proof_storage_unavailable" };
  }
}

export async function userRoutes(app: FastifyInstance, ctx: AppContext) {
  const layaCfg = layaConfigFromEnv(ctx.env);
  /* ------------------------------ balance ------------------------------- */
  app.get("/me/balance", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const [available, pending, [userRow], platformRevenue] = await Promise.all([
      balanceOf(ctx.db, ACCOUNTS.user(auth.userId)),
      balanceOf(ctx.db, ACCOUNTS.userPending(auth.userId)),
      ctx.db.select({ emailVerified: users.emailVerified }).from(users).where(eq(users.id, auth.userId)).limit(1),
      balanceOf(ctx.db, ACCOUNTS.platformRevenue),
    ]);
    void platformRevenue;
    const balance: UserBalance = {
      availableMicro: Number(available),
      pendingMicro: Number(pending),
      lifetimeMicro: Number(available + pending),
      thresholdMicro: PAYOUT_THRESHOLD_MICRO,
      emailVerified: userRow?.emailVerified ?? false,
    };
    return balance;
  });

  /* -------------------------- transparency log -------------------------- */
  app.get("/me/impressions", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const rows = await ctx.db
      .select({
        impressionId: impressions.id,
        submittedAt: impressions.submittedAt,
        platform: impressions.platform,
        cumulativeVisibleMs: impressions.cumulativeVisibleMs,
        earned: impressions.earned,
        earnedMicro: impressions.earnedMicro,
        headline: campaigns.headline,
      })
      .from(impressions)
      .leftJoin(campaigns, eq(impressions.campaignId, campaigns.id))
      .where(eq(impressions.userId, auth.userId))
      .orderBy(desc(impressions.createdAt))
      .limit(100);
    const log: TransparencyLogEntry[] = rows.map((r) => ({
      impressionId: r.impressionId,
      viewedAt: r.submittedAt.getTime(),
      platform: r.platform,
      cumulativeVisibleMs: r.cumulativeVisibleMs,
      eligible: r.earned,
      earnedMicro: Number(r.earnedMicro),
      campaignHeadline: r.headline ?? "",
    }));
    return log;
  });

  // The log above is capped at 100 rows, so lifetime counts come from here.
  app.get("/me/impressions/summary", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const [row] = await ctx.db
      .select({
        verifiedViews: sql<number>`count(*)`,
        verifiedSeconds: sql<number>`coalesce(sum(${impressions.durationSec}), 0)`,
      })
      .from(impressions)
      .where(and(eq(impressions.userId, auth.userId), eq(impressions.earned, true)));
    const summary: ImpressionSummary = {
      verifiedViews: Number(row?.verifiedViews ?? 0),
      verifiedSeconds: Number(row?.verifiedSeconds ?? 0),
    };
    return summary;
  });

  /* ------------------------------ settings ------------------------------ */
  app.get("/me/settings", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const [user] = await ctx.db
      .select({ maxAdDurationSec: users.maxAdDurationSec })
      .from(users)
      .where(eq(users.id, auth.userId))
      .limit(1);
    return { maxAdDurationSec: user?.maxAdDurationSec ?? 15 };
  });

  app.patch("/me/settings", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const body = userSettingsUpdateSchema.parse(req.body);
    if (body.maxAdDurationSec !== undefined) {
      await ctx.db
        .update(users)
        .set({ maxAdDurationSec: body.maxAdDurationSec, updatedAt: new Date() })
        .where(eq(users.id, auth.userId));
    }
    return { ok: true, maxAdDurationSec: body.maxAdDurationSec ?? 15 };
  });

  /* ------------------------------- profile ------------------------------ */
  app.patch("/me/profile", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    if (!(await rateLimit(req, reply, "profile_update", 30, 3_600_000, auth.userId))) return;
    const body = profileUpdateSchema.parse(req.body ?? {});
    const changes: { displayName?: string | null; avatar?: string | null } = {};
    if (body.displayName !== undefined) changes.displayName = body.displayName;
    if (body.avatar !== undefined) changes.avatar = body.avatar;
    if (Object.keys(changes).length > 0) {
      await ctx.db
        .update(users)
        .set({ ...changes, updatedAt: new Date() })
        .where(eq(users.id, auth.userId));
    }
    const [user] = await ctx.db
      .select({ displayName: users.displayName, avatar: users.avatar })
      .from(users)
      .where(eq(users.id, auth.userId))
      .limit(1);
    if (!user) return reply.code(404).send({ error: "not_found" });
    return { ok: true, displayName: user.displayName, avatar: user.avatar };
  });

  /* ------------------------------ social tasks -------------------------- */
  app.post("/tasks/presign", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    if (!(await rateLimit(req, reply, "task_presign", 20, 3_600_000, auth.userId))) return;
    const body = taskPresignSchema.parse(req.body);
    const key = `task-proofs/${auth.userId}/${crypto.randomUUID()}`;
    const url = await getSignedUrl(
      s3(ctx),
      new PutObjectCommand({
        Bucket: ctx.env.S3_BUCKET,
        Key: key,
        ContentType: body.contentType,
      }),
      { expiresIn: 900 },
    );
    return { uploadUrl: url, key };
  });

  app.post("/tasks/submit", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    if (!(await rateLimit(req, reply, "task_submit", 20, 3_600_000, auth.userId))) return;
    const body = taskSubmissionSchema.parse(req.body);
    const { screenshotKey } = body;
    // A presigned key is scoped to the uploader; reject keys from other users
    // so one account cannot claim another account's proof.
    if (!screenshotKey.startsWith(`task-proofs/${auth.userId}/`)) {
      return reply.code(400).send({ error: "invalid_screenshot_key" });
    }
    const proof = await verifyProofObject(ctx, screenshotKey);
    if (!proof.ok) return reply.code(proof.status).send({ error: proof.error });

    const [user] = await ctx.db
      .select()
      .from(users)
      .where(eq(users.id, auth.userId))
      .limit(1);

    // Laya auto-moderation of the task proof image + claimed URL.
    const moderation = await moderateTask(
      {
        postUrl: body.postUrl,
        taskType: body.taskType,
        screenshotKey,
        accountAgeDays: user ? (Date.now() - user.createdAt.getTime()) / 86_400_000 : 0,
      },
      layaCfg,
    );

    // Laya only advises; every task waits for an operator, who also verifies
    // the screenshot. The unique (user, post) index makes a duplicate
    // submission a no-op instead of a second reward.
    const task = await ctx.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(socialTasks)
        .values({
          userId: auth.userId!,
          taskType: body.taskType,
          postUrl: body.postUrl,
          screenshotKey,
          rewardMicro: BigInt(SOCIAL_TASK_REWARD_USD),
          status: "pending",
          moderationDecision: moderation.decision,
          moderationScore: moderation.score,
          moderationReasons: moderation.reasons,
        })
        .onConflictDoNothing()
        .returning();
      if (!created) return null;

      return created;
    });

    if (!task) return reply.code(409).send({ error: "already_submitted" });
    return { taskId: task.id, status: task.status, moderation };
  });

  app.get("/tasks/mine", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const rows = await ctx.db
      .select()
      .from(socialTasks)
      .where(eq(socialTasks.userId, auth.userId))
      .orderBy(desc(socialTasks.createdAt))
      .limit(50);
    return rows;
  });

  /* ------------------------------- payouts ------------------------------ */
  app.post("/payouts/request", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    if (!(await rateLimit(req, reply, "payout_request", 5, 3_600_000, auth.userId))) return;
    const userId = auth.userId;
    const body = payoutRequestSchema.parse(req.body);
    const amountMicro = BigInt(body.amountMicro);
    // eSewa / Khalti wallets are mobile numbers: one canonical form, so a
    // "+977" prefix cannot dodge the address-uniqueness check.
    let addressNormalized = body.address.trim().toLowerCase();
    let addressDisplay = body.address;
    if (isNepalWalletMethod(body.method)) {
      const walletId = normalizeNepalWalletId(body.address);
      if (!walletId)
        return reply.code(400).send({ error: "invalid_wallet_id" });
      addressNormalized = walletId;
      addressDisplay = walletId;
    }

    // The user row is the per-user mutex. Balance, open-request and destination
    // checks all run under it, so two concurrent withdrawals can never both
    // pass the balance check and overdraw the account. The trust score is
    // computed under the same lock: computing it before the transaction let a
    // concurrent deposit or network event change the score between the read
    // and the request row's `trustScoreAtRequest` commit.
    const outcome = await ctx.db.transaction(async (tx) => {
      const [user] = await tx
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .for("update")
        .limit(1);
      if (!user) return { error: "user_missing" } as const;
      if (user.isFrozen) return { error: "account_frozen" } as const;

      const trust = await computeTrustScore(tx, userId);
      const verdict = verdictFor(trust.total);
      // The trust score is advisory too: every request waits for an operator.
      // Low trust is frozen (not debited) so a reviewer can reject it without
      // a refund; everything else is audited and debited at request time.
      const status = verdict === "freeze" ? "frozen" : "auditing";

      const open = await tx
        .select({ id: payoutRequests.id })
        .from(payoutRequests)
        .where(and(eq(payoutRequests.userId, userId), inArray(payoutRequests.status, ["requested", "auditing", "frozen", "approved"])))
        .limit(1);
      if (open.length > 0) return { error: "payout_in_progress" } as const;

      const available = await balanceOf(tx, ACCOUNTS.user(userId));
      if (available < BigInt(PAYOUT_THRESHOLD_MICRO)) {
        return { error: "below_threshold" } as const;
      }
      // Partial withdrawals are allowed, but every withdrawal must itself
      // clear the $5 minimum. Without this check a $10 balance could withdraw
      // $0.01 and bypass the threshold's audit economics.
      if (amountMicro < BigInt(PAYOUT_THRESHOLD_MICRO)) {
        return { error: "below_threshold" } as const;
      }
      if (amountMicro > available) return { error: "insufficient_balance" } as const;

      // Layer 5: one payout address = one account. The unique index is the
      // final arbiter; this check gives a clean 409 in the common case.
      const conflict = await tx
        .select({ userId: payoutDestinations.userId })
        .from(payoutDestinations)
        .where(
          and(
            eq(payoutDestinations.method, body.method),
            eq(payoutDestinations.addressNormalized, addressNormalized),
            sql`${payoutDestinations.userId} <> ${userId}`,
          ),
        )
        .limit(1);
      if (conflict.length > 0) return { error: "address_in_use" } as const;

      const [dest] = await tx
        .insert(payoutDestinations)
        .values({ userId, method: body.method, addressNormalized, addressDisplay })
        .onConflictDoNothing()
        .returning();
      const destinationId =
        dest?.id ??
        (
          await tx
            .select()
            .from(payoutDestinations)
            .where(
              and(
                eq(payoutDestinations.userId, userId),
                eq(payoutDestinations.method, body.method),
                eq(payoutDestinations.addressNormalized, addressNormalized),
              ),
            )
            .limit(1)
        )[0]?.id;
      if (!destinationId) return { error: "address_in_use" } as const;

      const [request] = await tx
        .insert(payoutRequests)
        .values({
          userId,
          destinationId,
          amountMicro,
          status,
          trustScoreAtRequest: trust.total,
          trustBreakdown: trust as unknown as Record<string, unknown>,
        })
        .returning();
      if (!request) return { error: "request_failed" } as const;

      if (status !== "frozen") {
        await postTransfer(tx, {
          entryType: "payout_debit",
          from: ACCOUNTS.user(userId),
          to: ACCOUNTS.platformFloat,
          amountMicro,
          referenceType: "payout",
          referenceId: request.id,
        });
        // The pending starter bonuses unlock at $5 of verified ad earnings
        // (settlement, maybeVestStarterBonuses), not at withdrawal: a balance
        // topped up by tasks and referrals must not release them early.
      }

      return { request, trust } as const;
    });

    if ("error" in outcome) {
      if (outcome.error === "account_frozen") return reply.code(403).send({ error: outcome.error });
      if (outcome.error === "payout_in_progress" || outcome.error === "address_in_use") {
        if (outcome.error === "address_in_use") {
          await logFraud(ctx.db, {
            userId,
            severity: "critical",
            rule: "sybil_payout_address",
            // A keyed hash, not the wallet number or address: the log only
            // needs to show that two attempts hit the same destination.
            detail: {
              method: body.method,
              addressHash: createHmac("sha256", ctx.env.IP_HASH_SALT)
                .update(`payout:${body.method}:${addressNormalized}`)
                .digest("hex")
                .slice(0, 16),
            },
          });
        }
        return reply.code(409).send({ error: outcome.error });
      }
      if (outcome.error === "below_threshold") {
        return reply.code(400).send({ error: outcome.error, thresholdMicro: PAYOUT_THRESHOLD_MICRO });
      }
      if (outcome.error === "insufficient_balance") {
        return reply.code(400).send({ error: outcome.error });
      }
      return reply.code(400).send({ error: outcome.error });
    }

    const { request, trust } = outcome;
    if (request.status === "frozen") {
      await logFraud(ctx.db, {
        userId,
        severity: "critical",
        rule: "payout_frozen_low_trust",
        detail: trust as unknown as Record<string, unknown>,
      });
    }

    return { payoutId: request.id, status: request.status, trustScore: trust.total };
  });

  /* ------------------------------ referrals ----------------------------- */
  app.get("/me/referrals", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const code = referralCodeFor(auth.userId);
    const rows = await ctx.db
      .select()
      .from(referrals)
      .where(eq(referrals.referrerId, auth.userId))
      .orderBy(desc(referrals.createdAt))
      .limit(100);
    const stats = {
      code,
      link: `${ctx.env.WEB_ORIGIN}/r/${code}`,
      total: rows.length,
      pending: rows.filter((r) => r.status === "pending").length,
      paid: rows.filter((r) => r.status === "paid").length,
      earnedMicro: rows
        .filter((r) => r.status === "paid")
        .reduce((a, r) => a + Number(r.bonusMicro), 0),
    };
    return stats;
  });
}

export async function advertiserRoutes(app: FastifyInstance, ctx: AppContext) {
  const layaCfg = layaConfigFromEnv(ctx.env);

  app.post("/advertiser/campaigns/:id/variants", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id } = req.params as { id: string };
    const [campaign] = await ctx.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!campaign || campaign.advertiserId !== auth.advertiserId) {
      return reply.code(404).send({ error: "not_found" });
    }

    const body = campaignInputSchema.pick({ headline: true, bodyText: true, ctaText: true }).parse(req.body);
    const existing = await ctx.db
      .select({ label: campaignVariants.label })
      .from(campaignVariants)
      .where(eq(campaignVariants.campaignId, id));
    if (existing.length >= 2) {
      return reply.code(400).send({ error: "max_variants_reached", max: 3 });
    }

    // Each variant goes through Laya independently, with the advertiser's
    // real reputation — the same stats the base-campaign path uses, so a
    // rejected advertiser cannot slip cleaner copy through as a variant.
    const [advertiser] = await ctx.db
      .select()
      .from(advertisers)
      .where(eq(advertisers.id, auth.advertiserId))
      .limit(1);
    const ageDays = advertiser
      ? (Date.now() - advertiser.createdAt.getTime()) / 86_400_000
      : 0;
    const rejected = await ctx.db
      .select({ count: sql<number>`count(*)` })
      .from(campaigns)
      .where(and(eq(campaigns.advertiserId, auth.advertiserId), eq(campaigns.status, "rejected")));
    const approved = await ctx.db
      .select({ count: sql<number>`count(*)` })
      .from(campaigns)
      .where(and(eq(campaigns.advertiserId, auth.advertiserId), inArray(campaigns.status, ["active", "paused"])));

    const moderation = await moderateCampaign(
      {
        headline: body.headline,
        bodyText: body.bodyText,
        ctaText: body.ctaText,
        targetUrl: campaign.targetUrl,
        advertiserAgeDays: ageDays,
        advertiserRejectedCount: Number(rejected[0]?.count ?? 0),
        advertiserApprovedCount: Number(approved[0]?.count ?? 0),
      },
      layaCfg,
    );

    // Moderation is a network call, so the slot is re-checked under the
    // campaign's row lock rather than held across it. The unique index on
    // (campaign_id, label) is the final arbiter if anything slips past.
    const variant = await ctx.db
      .transaction(async (tx) => {
        await tx
          .select({ id: campaigns.id })
          .from(campaigns)
          .where(eq(campaigns.id, id))
          .for("update")
          .limit(1);
        const taken = await tx
          .select({ label: campaignVariants.label })
          .from(campaignVariants)
          .where(eq(campaignVariants.campaignId, id));
        if (taken.length >= 2) return null;
        const label = taken.some((row) => row.label === "B") ? "C" : "B";
        const [row] = await tx
          .insert(campaignVariants)
          .values({
            campaignId: id,
            label,
            headline: body.headline,
        bodyText: body.bodyText,
        ctaText: body.ctaText,
        moderationDecision: moderation.decision,
        moderationScore: moderation.score,
            moderationReasons: moderation.reasons,
          })
          .returning();
        return row ?? null;
      })
      .catch((err: unknown) => {
        if ((err as { code?: unknown })?.code === "23505") return null;
        throw err;
      });
    if (!variant) return reply.code(409).send({ error: "max_variants_reached", max: 3 });
    return { variant, moderation };
  });

  // Removing a variant adds no copy, so it skips moderation and leaves the
  // campaign's status alone: a live campaign keeps serving its other
  // creatives. The rest are renamed by position (removing B makes C the new
  // B). Past impressions keep their ledger entries; only their variant link is
  // cleared (impressions.variant_id is ON DELETE SET NULL). A lease already
  // issued for the removed copy still settles against the campaign.
  app.delete("/advertiser/campaigns/:id/variants/:variantId", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id, variantId } = req.params as { id: string; variantId: string };
    const uuid = z.string().uuid();
    if (!uuid.safeParse(id).success || !uuid.safeParse(variantId).success) {
      return reply.code(404).send({ error: "not_found" });
    }
    const [campaign] = await ctx.db
      .select({ id: campaigns.id })
      .from(campaigns)
      .where(and(eq(campaigns.id, id), eq(campaigns.advertiserId, auth.advertiserId)))
      .limit(1);
    if (!campaign) return reply.code(404).send({ error: "not_found" });

    const remaining = await ctx.db.transaction(async (tx) => {
      // Same lock as variant creation, so a relabel cannot race an insert.
      await tx.select({ id: campaigns.id }).from(campaigns).where(eq(campaigns.id, id)).for("update").limit(1);
      const [removed] = await tx
        .delete(campaignVariants)
        .where(and(eq(campaignVariants.id, variantId), eq(campaignVariants.campaignId, id)))
        .returning({ id: campaignVariants.id });
      if (!removed) return null;
      const rest = await tx
        .select()
        .from(campaignVariants)
        .where(eq(campaignVariants.campaignId, id))
        .orderBy(campaignVariants.label);
      for (let index = 0; index < rest.length; index++) {
        const row = rest[index];
        if (!row) continue;
        const label = String.fromCharCode(66 + index);
        if (row.label !== label) {
          await tx.update(campaignVariants).set({ label }).where(eq(campaignVariants.id, row.id));
          row.label = label;
        }
      }
      return rest;
    });
    if (!remaining) return reply.code(404).send({ error: "not_found" });
    return { variants: remaining };
  });

  app.get("/advertiser/campaigns/:id/variants", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id } = req.params as { id: string };
    const [campaign] = await ctx.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!campaign || campaign.advertiserId !== auth.advertiserId) {
      return reply.code(404).send({ error: "not_found" });
    }
    const rows = await ctx.db
      .select()
      .from(campaignVariants)
      .where(eq(campaignVariants.campaignId, id));

    // Per-variant performance.
    const withStats = await Promise.all(
      rows.map(async (v) => {
        const [agg] = await ctx.db
          .select({
            views: sql<number>`count(*)`,
            verifiedViews: sql<number>`count(*) filter (where ${impressions.earned})`,
            avgRetentionMs: sql<number>`coalesce(avg(${impressions.cumulativeVisibleMs}), 0)`,
          })
          .from(impressions)
          .where(eq(impressions.variantId, v.id));
        const views = Number(agg?.views ?? 0);
        return {
          ...v,
          views,
          verifiedViews: Number(agg?.verifiedViews ?? 0),
          completionRate: views > 0 ? Number(agg?.verifiedViews ?? 0) / views : 0,
          avgRetentionMs: Math.round(Number(agg?.avgRetentionMs ?? 0)),
        };
      }),
    );
    return withStats;
  });

  app.post("/advertiser/campaigns", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    // Variants B and C arrive with the base on first save, so a new campaign
    // does not lose them before it has an id to attach them to.
    const body = campaignInputSchema
      .extend({ variants: campaignVariantsInputSchema.optional() })
      .parse(req.body);

    const [advertiser] = await ctx.db
      .select()
      .from(advertisers)
      .where(eq(advertisers.id, auth.advertiserId))
      .limit(1);
    const ageDays = advertiser
      ? (Date.now() - advertiser.createdAt.getTime()) / 86_400_000
      : 0;
    const rejected = await ctx.db
      .select({ count: sql<number>`count(*)` })
      .from(campaigns)
      .where(and(eq(campaigns.advertiserId, auth.advertiserId), eq(campaigns.status, "rejected")));
    const approved = await ctx.db
      .select({ count: sql<number>`count(*)` })
      .from(campaigns)
      .where(and(eq(campaigns.advertiserId, auth.advertiserId), inArray(campaigns.status, ["active", "paused"])));

    const durationSec = requiredViewSec(body.durationSec);
    const invalidInterest = body.targetInterestCategories.find(
      (id) => !INTEREST_IDS.includes(id as (typeof INTEREST_IDS)[number]),
    );
    if (invalidInterest) {
      return reply.code(400).send({ error: "invalid_interest_category", categoryId: invalidInterest });
    }
    if (body.startsAt && body.endsAt && body.endsAt <= body.startsAt) {
      return reply.code(400).send({ error: "invalid_schedule" });
    }
    const minBid = minCpiForDuration(durationSec);
    if (body.cpiMicro < minBid) {
      return reply.code(400).send({
        error: "cpi_below_minimum_for_duration",
        minCpiMicro: minBid,
        durationSec,
      });
    }

    // Laya auto-moderation. Each variant is judged on its own copy with the
    // same reputation, as on the single-variant route.
    const reputation = {
      targetUrl: body.targetUrl,
      advertiserAgeDays: ageDays,
      advertiserRejectedCount: Number(rejected[0]?.count ?? 0),
      advertiserApprovedCount: Number(approved[0]?.count ?? 0),
    };
    const moderation = await moderateCampaign(
      {
        headline: body.headline,
        bodyText: body.bodyText,
        ctaText: body.ctaText,
        ...reputation,
      },
      layaCfg,
    );
    const variantInputs = body.variants ?? [];
    const variantVerdicts = await Promise.all(
      variantInputs.map((v) =>
        moderateCampaign(
          {
            headline: v.headline,
            bodyText: v.description,
            ctaText: v.cta,
            ...reputation,
          },
          layaCfg,
        ),
      ),
    );

    // Laya's verdict is advisory. New and edited campaigns stay in draft until
    // an operator approves them; status becomes active only after review.

    const advertiserId = auth.advertiserId;
    const { campaign, variants } = await ctx.db.transaction(async (tx) => {
      const [campaign] = await tx
        .insert(campaigns)
        .values({
          advertiserId,
          name: body.name,
          status: "draft",
          headline: body.headline,
          bodyText: body.bodyText,
          ctaText: body.ctaText,
          targetUrl: body.targetUrl,
          logoDataUrl: body.logoDataUrl ?? null,
          dailyBudgetMicro: BigInt(body.dailyBudgetMicro),
          cpiMicro: BigInt(body.cpiMicro),
          durationSec,
          targetPlatforms: body.targetPlatforms,
          targetGeoClusters: body.targetGeoClusters,
          targetInterestCategories: body.targetInterestCategories,
          objective: body.objective ?? null,
          totalBudgetMicro:
            body.totalBudgetMicro !== undefined ? BigInt(body.totalBudgetMicro) : null,
          startsAt: body.startsAt ? new Date(body.startsAt) : null,
          endsAt: body.endsAt ? new Date(body.endsAt) : null,
          maxPerDayPerUser: body.maxPerDayPerUser,
          cooldownSec: body.cooldownSec,
          moderationDecision: moderation.decision,
          moderationScore: moderation.score,
          moderationReasons: moderation.reasons,
          moderatedAt: new Date(),
        })
        .returning();
      if (!campaign) throw new Error("campaign_insert_failed");
      const variants =
        variantInputs.length === 0
          ? []
          : await tx
              .insert(campaignVariants)
              .values(
                variantInputs.map((v, index) => {
                  const verdict = variantVerdicts[index];
                  return {
                    campaignId: campaign.id,
                    // Named by position: the base is A, then B, C.
                    label: String.fromCharCode(66 + index),
                    headline: v.headline,
                    bodyText: v.description,
                    ctaText: v.cta,
                    moderationDecision: verdict?.decision ?? "needs_review",
                    moderationScore: verdict?.score ?? null,
                    moderationReasons: verdict?.reasons ?? [],
                  };
                }),
              )
              .returning();
      return { campaign, variants };
    });
    return { campaign, moderation, variants };
  });

  app.post("/advertiser/campaigns/:id/activate", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id } = req.params as { id: string };
    const [existing] = await ctx.db
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.id, id), eq(campaigns.advertiserId, auth.advertiserId)))
      .limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });
    // Fail closed: an advertiser cannot self-approve content that moderation
    // left in review or rejected. A human reviewer must clear it first.
    if (existing.moderationDecision !== "auto_approved") {
      return reply.code(409).send({ error: "moderation_required", decision: existing.moderationDecision });
    }
    // Conditional on the approval still standing: an edit or an operator
    // rejection between the read and this write must not be overwritten.
    const [campaign] = await ctx.db
      .update(campaigns)
      .set({ status: "active", updatedAt: new Date() })
      .where(
        and(
          eq(campaigns.id, id),
          eq(campaigns.advertiserId, auth.advertiserId),
          eq(campaigns.moderationDecision, "auto_approved"),
          inArray(campaigns.status, ["draft", "paused", "active"]),
        ),
      )
      .returning();
    if (!campaign) return reply.code(409).send({ error: "invalid_status", status: existing.status });
    return campaign;
  });

  // Pause and resume move only between `active` and `paused`; neither touches
  // moderation. Prefetch serves only `active` campaigns, and a lease already
  // handed out for a paused campaign is not paid (telemetry checks the status),
  // so pausing stops spend at once. Resuming needs the approval to still stand.
  const setRunning =
    (from: "active" | "paused", to: "active" | "paused") =>
    async (req: FastifyRequest, reply: FastifyReply) => {
      const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
      if (!auth?.advertiserId) return;
      const { id } = req.params as { id: string };
      const [campaign] = await ctx.db
        .update(campaigns)
        .set({ status: to, updatedAt: new Date() })
        .where(
          and(
            eq(campaigns.id, id),
            eq(campaigns.advertiserId, auth.advertiserId),
            eq(campaigns.status, from),
            eq(campaigns.moderationDecision, "auto_approved"),
          ),
        )
        .returning();
      if (campaign) return campaign;
      const [existing] = await ctx.db
        .select({ status: campaigns.status })
        .from(campaigns)
        .where(
          and(
            eq(campaigns.id, id),
            eq(campaigns.advertiserId, auth.advertiserId),
          ),
        )
        .limit(1);
      if (!existing) return reply.code(404).send({ error: "not_found" });
      return reply
        .code(409)
        .send({ error: "invalid_status", status: existing.status });
    };
  app.post("/advertiser/campaigns/:id/pause", setRunning("active", "paused"));
  app.post("/advertiser/campaigns/:id/resume", setRunning("paused", "active"));

  // Spend settings only: bid, daily cap, lifetime cap. None of them changes
  // what a viewer sees, so the campaign keeps its status and moderation verdict
  // and a live campaign stays live. Prefetch and settlement read the caps from
  // the row on every request, so a lower cap applies to the next lease.
  app.patch("/advertiser/campaigns/:id/settings", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id } = req.params as { id: string };
    if (!z.string().uuid().safeParse(id).success)
      return reply.code(404).send({ error: "not_found" });
    const body = campaignSettingsUpdateSchema.parse(req.body);
    const [existing] = await ctx.db
      .select()
      .from(campaigns)
      .where(
        and(
          eq(campaigns.id, id),
          eq(campaigns.advertiserId, auth.advertiserId),
        ),
      )
      .limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });

    const minBid = minCpiForDuration(existing.durationSec);
    if (body.cpiMicro !== undefined && body.cpiMicro < minBid) {
      return reply.code(400).send({
        error: "cpi_below_minimum_for_duration",
        minCpiMicro: minBid,
        durationSec: existing.durationSec,
      });
    }

    const [campaign] = await ctx.db
      .update(campaigns)
      .set({
        ...(body.cpiMicro !== undefined
          ? { cpiMicro: BigInt(body.cpiMicro) }
          : {}),
        ...(body.dailyBudgetMicro !== undefined
          ? { dailyBudgetMicro: BigInt(body.dailyBudgetMicro) }
          : {}),
        ...(body.totalBudgetMicro !== undefined
          ? {
              totalBudgetMicro:
                body.totalBudgetMicro === null
                  ? null
                  : BigInt(body.totalBudgetMicro),
            }
          : {}),
        updatedAt: new Date(),
      })
      // The floor was checked against this duration; an edit that changed it
      // in between must not leave a bid under the new floor.
      .where(
        and(
          eq(campaigns.id, id),
          eq(campaigns.advertiserId, auth.advertiserId),
          eq(campaigns.durationSec, existing.durationSec),
        ),
      )
      .returning();
    if (!campaign) return reply.code(409).send({ error: "campaign_changed" });
    return campaign;
  });

  app.get("/advertiser/campaigns/:id/stats", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id } = req.params as { id: string };

    const [campaign] = await ctx.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!campaign || campaign.advertiserId !== auth.advertiserId) {
      return reply.code(404).send({ error: "not_found" });
    }

    const [agg] = await ctx.db
      .select({
        impressions: sql<number>`count(*)`,
        verifiedViews: sql<number>`count(*) filter (where ${impressions.earned})`,
        avgVisibleMs: sql<number>`coalesce(avg(${impressions.cumulativeVisibleMs}), 0)`,
      })
      .from(impressions)
      .where(eq(impressions.campaignId, id));
    const [clicks] = await ctx.db
      .select({ count: sql<number>`count(*)` })
      .from(clickEvents)
      .where(countedClicksFor(id));

    const impressionCount = Number(agg?.impressions ?? 0);
    const verifiedViews = Number(agg?.verifiedViews ?? 0);
    const clickCount = Number(clicks?.count ?? 0);

    const stats: CampaignStats = {
      campaignId: id,
      impressions: impressionCount,
      verifiedViews,
      completionRate: impressionCount > 0 ? verifiedViews / impressionCount : 0,
      clicks: clickCount,
      ctr: impressionCount > 0 ? clickCount / impressionCount : 0,
      spendMicro: Number(campaign.spentTotalMicro),
      avgVisibleMs: Math.round(Number(agg?.avgVisibleMs ?? 0)),
      filtered: await filteredViews(ctx.db, id),
    };
    return stats;
  });

  app.post("/ads/click", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    if (!(await rateLimit(req, reply, "ad_click", 60, 60_000, auth.userId))) return;
    const body = clickEventSchema.parse(req.body);

    // A click is only meaningful when it is signed by the server and belongs
    // to a verified impression owned by this user. Never parse-and-trust.
    const verification = await verifyLeaseToken(
      body.leaseToken,
      ctx.env.LEASE_HMAC_SECRET,
      Math.floor(Date.now() / 1000),
    );
    if (!verification.ok || !verification.payload) {
      return reply.code(400).send({ error: "invalid_lease" });
    }
    const lease = verification.payload;
    if (lease.uid !== auth.userId) return reply.code(403).send({ error: "lease_user_mismatch" });

    // The lease is the authority. A click can arrive before the batched
    // telemetry flush, so an absent impression is allowed; an existing
    // impression must belong to this user, this lease, and be paid.
    const [impression] = await ctx.db
      .select({ id: impressions.id, campaignId: impressions.campaignId, earned: impressions.earned })
      .from(impressions)
      .where(and(eq(impressions.leaseId, lease.lid), eq(impressions.userId, auth.userId)))
      .limit(1);
    if (impression) {
      if (!impression.earned) return reply.code(409).send({ error: "impression_not_verified" });
      if (impression.campaignId !== lease.cid) return reply.code(409).send({ error: "campaign_mismatch" });
      if (impression.id !== body.impressionId) return reply.code(409).send({ error: "impression_mismatch" });
    }

    // Geo from request IP; raw IP is resolved to a cluster and discarded.
    const geo = resolveGeo(req.ip, ctx.env.IP_HASH_SALT);
    const inserted = await ctx.db
      .insert(clickEvents)
      .values({
        impressionId: impression?.id ?? null,
        leaseId: lease.lid,
        campaignId: lease.cid,
        userId: auth.userId,
        geoCluster: geo.cluster,
      })
      .onConflictDoNothing()
      .returning({ id: clickEvents.id });
    return { ok: true, duplicate: inserted.length === 0 };
  });

  /* ------------------- advertiser analytics (per geo) ------------------- */
  app.get("/advertiser/campaigns/:id/analytics", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id } = req.params as { id: string };

    const [campaign] = await ctx.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!campaign || campaign.advertiserId !== auth.advertiserId) {
      return reply.code(404).send({ error: "not_found" });
    }

    const [totals] = await ctx.db
      .select({
        views: sql<number>`count(*)`,
        verifiedViews: sql<number>`count(*) filter (where ${impressions.earned})`,
        uniqueUsers: sql<number>`count(distinct ${impressions.userId})`,
        intentionalHovers: sql<number>`count(*) filter (where ${impressions.hoverIntentional})`,
        totalHoverMs: sql<number>`coalesce(sum(${impressions.hoverMs}), 0)`,
        avgHoverMs: sql<number>`coalesce(avg(${impressions.hoverMs}), 0)`,
        avgRetentionMs: sql<number>`coalesce(avg(${impressions.cumulativeVisibleMs}), 0)`,
      })
      .from(impressions)
      .where(eq(impressions.campaignId, id));
    const [clicks] = await ctx.db
      .select({ count: sql<number>`count(*)` })
      .from(clickEvents)
      .where(countedClicksFor(id));

    const views = Number(totals?.views ?? 0);
    const clicksCount = Number(clicks?.count ?? 0);

    // Per-geo-cluster breakdown. Only cluster labels and counts — never IPs.
    const geoRows = await ctx.db
      .select({
        geoCluster: impressions.geoCluster,
        uniqueUsers: sql<number>`count(distinct ${impressions.userId})`,
        views: sql<number>`count(*)`,
        verifiedViews: sql<number>`count(*) filter (where ${impressions.earned})`,
        intentionalHovers: sql<number>`count(*) filter (where ${impressions.hoverIntentional})`,
        totalHoverMs: sql<number>`coalesce(sum(${impressions.hoverMs}), 0)`,
        avgRetentionMs: sql<number>`coalesce(avg(${impressions.cumulativeVisibleMs}), 0)`,
      })
      .from(impressions)
      .where(eq(impressions.campaignId, id))
      .groupBy(impressions.geoCluster);

    const geoClicks = await ctx.db
      .select({
        geoCluster: clickEvents.geoCluster,
        clicks: sql<number>`count(*)`,
      })
      .from(clickEvents)
      .where(countedClicksFor(id))
      .groupBy(clickEvents.geoCluster);
    const clicksByGeo = new Map(geoClicks.map((r) => [r.geoCluster ?? "XX-UNKNOWN", Number(r.clicks)]));

    const geo = geoRows.map((r) => {
      const cluster = r.geoCluster ?? "XX-UNKNOWN";
      const geoViews = Number(r.views);
      const geoHovers = Number(r.intentionalHovers);
      return {
        geoCluster: cluster,
        uniqueUsers: Number(r.uniqueUsers),
        views: geoViews,
        verifiedViews: Number(r.verifiedViews),
        intentionalHovers: geoHovers,
        hoverRate: geoViews > 0 ? geoHovers / geoViews : 0,
        totalHoverMs: Number(r.totalHoverMs),
        clicks: clicksByGeo.get(cluster) ?? 0,
        avgRetentionMs: Math.round(Number(r.avgRetentionMs)),
      };
    });

    return {
      campaignId: id,
      totals: {
        views,
        verifiedViews: Number(totals?.verifiedViews ?? 0),
        uniqueUsers: Number(totals?.uniqueUsers ?? 0),
        intentionalHovers: Number(totals?.intentionalHovers ?? 0),
        hoverRate: views > 0 ? Number(totals?.intentionalHovers ?? 0) / views : 0,
        totalHoverMs: Number(totals?.totalHoverMs ?? 0),
        avgHoverMs: Math.round(Number(totals?.avgHoverMs ?? 0)),
        clicks: clicksCount,
        ctr: views > 0 ? clicksCount / views : 0,
        avgRetentionMs: Math.round(Number(totals?.avgRetentionMs ?? 0)),
        completionRate: views > 0 ? Number(totals?.verifiedViews ?? 0) / views : 0,
        spendMicro: Number(campaign.spentTotalMicro),
      },
      filtered: await filteredViews(ctx.db, id),
      geo,
    };
  });
}
