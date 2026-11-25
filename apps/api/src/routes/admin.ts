import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { timingSafeEqual } from "node:crypto";
import {
  adLeases,
  campaigns,
  campaignVariants,
  impressions,
  insights,
  insightReviews,
  ledgerEntries,
  payoutDestinations,
  payoutRequests,
  referrals,
  rewardMilestones,
  socialTasks,
  userRewards,
  users,
} from "@meantime/shared/db";
import { insightReviewSchema, rewardReviewSchema } from "@meantime/shared";
import type { AppContext } from "../context.js";
import { ACCOUNTS, balanceOf, postTransfer } from "../ledger.js";
import { logFraud } from "../fraud/trust.js";
import { rateLimit } from "../rate-limit.js";

const reviewSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  notes: z.string().max(500).optional(),
});
const settlePayoutSchema = z.object({
  processorReference: z.string().min(1).max(255),
  notes: z.string().max(500).optional(),
});
const milestoneStatusSchema = z.object({
  status: z.enum(["active", "paused", "retired"]),
});

type Recommendation = "approve" | "flag";

/** Read Laya's advisory marker from the stored reasons; absent means flag. */
function recommendationOf(reasons: string[] | null | undefined): Recommendation {
  return reasons?.includes("recommendation:approve") ? "approve" : "flag";
}

function withRecommendation<T extends { moderationReasons: string[] | null | undefined }>(
  row: T,
): T & { recommendation: Recommendation } {
  return { ...row, recommendation: recommendationOf(row.moderationReasons) };
}

function adminAuthorized(req: FastifyRequest, ctx: AppContext): "ok" | "disabled" | "denied" {
  const configured = ctx.env.ADMIN_API_KEY;
  if (!configured) return "disabled"; // fail closed when no reviewer key is configured
  const header = req.headers["x-admin-key"];
  if (typeof header !== "string") return "denied";
  const a = Buffer.from(header);
  const b = Buffer.from(configured);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return "denied";
  return "ok";
}

/**
 * Reviewer surface. Deliberately separate from user/advertiser auth: it is
 * gated by an operator key, and every decision is written to fraud_logs with
 * the reviewer note so manual actions are auditable.
 */
export async function adminRoutes(app: FastifyInstance, ctx: AppContext) {
  const guard = (req: FastifyRequest, reply: import("fastify").FastifyReply): boolean => {
    if (!rateLimit(req, reply, "admin", 120, 60_000)) return false;
    const auth = adminAuthorized(req, ctx);
    if (auth === "disabled") {
      void reply.code(503).send({ error: "admin_disabled", hint: "Set ADMIN_API_KEY on the API." });
      return false;
    }
    if (auth === "denied") {
      void reply.code(401).send({ error: "invalid_admin_key" });
      return false;
    }
    return true;
  };

  app.get("/admin/queue", async (req, reply) => {
    if (!guard(req, reply)) return;

    const query = (req.query ?? {}) as { filter?: string };
    const campaignWhere =
      query.filter === "active"
        ? eq(campaigns.status, "active")
        : query.filter === "rejected"
          ? eq(campaigns.status, "rejected")
          : query.filter === "all"
            ? undefined
            : or(
                eq(campaigns.status, "draft"),
                eq(campaigns.moderationDecision, "needs_review"),
                eq(campaigns.moderationDecision, "auto_rejected"),
              );

    const [campaignRows, variantRows, taskRows, payoutRows] = await Promise.all([
      ctx.db
        .select({
          id: campaigns.id,
          name: campaigns.name,
          headline: campaigns.headline,
          bodyText: campaigns.bodyText,
          ctaText: campaigns.ctaText,
          targetUrl: campaigns.targetUrl,
          status: campaigns.status,
          moderationDecision: campaigns.moderationDecision,
          moderationScore: campaigns.moderationScore,
          moderationReasons: campaigns.moderationReasons,
          createdAt: campaigns.createdAt,
        })
        .from(campaigns)
        // By default, everything that is not approved is visible to a reviewer,
        // including previously rejected copy. `filter=active|rejected|all` lets
        // admins inspect and overturn any decision in either direction.
        .where(campaignWhere)
        .limit(50),
      ctx.db
        .select({
          id: campaignVariants.id,
          campaignId: campaignVariants.campaignId,
          label: campaignVariants.label,
          headline: campaignVariants.headline,
          bodyText: campaignVariants.bodyText,
          moderationDecision: campaignVariants.moderationDecision,
          moderationScore: campaignVariants.moderationScore,
          moderationReasons: campaignVariants.moderationReasons,
        })
        .from(campaignVariants)
        .where(eq(campaignVariants.moderationDecision, "needs_review"))
        .limit(50),
      ctx.db
        .select({
          id: socialTasks.id,
          userId: socialTasks.userId,
          email: users.email,
          taskType: socialTasks.taskType,
          postUrl: socialTasks.postUrl,
          screenshotKey: socialTasks.screenshotKey,
          rewardMicro: socialTasks.rewardMicro,
          moderationScore: socialTasks.moderationScore,
          moderationReasons: socialTasks.moderationReasons,
          createdAt: socialTasks.createdAt,
        })
        .from(socialTasks)
        .leftJoin(users, eq(socialTasks.userId, users.id))
        .where(eq(socialTasks.status, "pending"))
        .limit(50),
      ctx.db
        .select({
          id: payoutRequests.id,
          userId: payoutRequests.userId,
          email: users.email,
          amountMicro: payoutRequests.amountMicro,
          status: payoutRequests.status,
          trustScoreAtRequest: payoutRequests.trustScoreAtRequest,
          requestedAt: payoutRequests.requestedAt,
          address: payoutDestinations.addressDisplay,
        })
        .from(payoutRequests)
        .leftJoin(users, eq(payoutRequests.userId, users.id))
        .leftJoin(payoutDestinations, eq(payoutRequests.destinationId, payoutDestinations.id))
        .where(inArray(payoutRequests.status, ["auditing", "frozen"]))
        .limit(50),
    ]);

    return {
      campaigns: campaignRows.map((row) => withRecommendation(row)),
      variants: variantRows.map((row) => withRecommendation(row)),
      tasks: taskRows.map((row) => withRecommendation(row)),
      payouts: payoutRows,
    };
  });

  app.get("/admin/campaigns", async (req, reply) => {
    if (!guard(req, reply)) return;
    const query = (req.query ?? {}) as { status?: string; decision?: string; limit?: string };
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));

    const conditions = [];
    if (query.status) conditions.push(eq(campaigns.status, query.status as any));
    if (query.decision) conditions.push(eq(campaigns.moderationDecision, query.decision as any));
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await ctx.db
      .select({
        id: campaigns.id,
        name: campaigns.name,
        headline: campaigns.headline,
        bodyText: campaigns.bodyText,
        ctaText: campaigns.ctaText,
        targetUrl: campaigns.targetUrl,
        status: campaigns.status,
        moderationDecision: campaigns.moderationDecision,
        moderationScore: campaigns.moderationScore,
        moderationReasons: campaigns.moderationReasons,
        createdAt: campaigns.createdAt,
      })
      .from(campaigns)
      .where(whereClause)
      .orderBy(desc(campaigns.createdAt))
      .limit(limit);

    return { campaigns: rows.map((row) => withRecommendation(row)) };
  });

  app.post("/admin/campaigns/:id/review", async (req, reply) => {
    if (!guard(req, reply)) return;
    const { id } = req.params as { id: string };
    const body = reviewSchema.parse(req.body);

    const [existing] = await ctx.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });

    const approve = body.decision === "approve";
    const note = body.notes?.trim();
    const [updated] = await ctx.db
      .update(campaigns)
      .set({
        status: approve ? "active" : "rejected",
        moderationDecision: approve ? "auto_approved" : "auto_rejected",
        moderationReasons: [
          ...existing.moderationReasons,
          `reviewer:${approve ? "approved" : "rejected"}${note ? `:${note}` : ""}`,
        ],
        moderatedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    // If an active campaign was overturned to rejected, immediately expire all in-flight unconsumed leases!
    if (!approve) {
      await ctx.db
        .update(adLeases)
        .set({ expiresAt: new Date() })
        .where(and(eq(adLeases.campaignId, id), sql`${adLeases.consumedAt} IS NULL`));
    }

    await logFraud(ctx.db, {
      severity: "info",
      rule: approve ? "admin_campaign_approved" : "admin_campaign_rejected",
      detail: { campaignId: id, notes: note ?? null, previousStatus: existing.status, previousDecision: existing.moderationDecision },
    });
    return updated;
  });

  app.post("/admin/variants/:id/review", async (req, reply) => {
    if (!guard(req, reply)) return;
    const { id } = req.params as { id: string };
    const body = reviewSchema.parse(req.body);

    const [existing] = await ctx.db
      .select()
      .from(campaignVariants)
      .where(eq(campaignVariants.id, id))
      .limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });

    const approve = body.decision === "approve";
    const note = body.notes?.trim();
    const [updated] = await ctx.db
      .update(campaignVariants)
      .set({
        moderationDecision: approve ? "auto_approved" : "auto_rejected",
        moderationReasons: [
          ...existing.moderationReasons,
          `reviewer:${approve ? "approved" : "rejected"}${note ? `:${note}` : ""}`,
        ],
      })
      .where(eq(campaignVariants.id, id))
      .returning();

    await logFraud(ctx.db, {
      severity: "info",
      rule: approve ? "admin_variant_approved" : "admin_variant_rejected",
      detail: { variantId: id, campaignId: existing.campaignId, notes: note ?? null, previousDecision: existing.moderationDecision },
    });
    return updated;
  });

  app.post("/admin/tasks/:id/review", async (req, reply) => {
    if (!guard(req, reply)) return;
    const { id } = req.params as { id: string };
    const body = reviewSchema.parse(req.body);

    const [existing] = await ctx.db.select().from(socialTasks).where(eq(socialTasks.id, id)).limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });

    const approve = body.decision === "approve";
    const note = body.notes?.trim();

    const updated = await ctx.db.transaction(async (tx) => {
      const [task] = await tx
        .update(socialTasks)
        .set({
          status: approve ? "approved" : "rejected",
          reviewerNotes: note ?? null,
          reviewedAt: new Date(),
        })
        .where(eq(socialTasks.id, id))
        .returning();
      if (!task) return null;

      // Transition from unapproved/pending/rejected to approved: post reward credit
      if (approve && existing.status !== "approved") {
        await postTransfer(tx, {
          entryType: "social_task_reward",
          from: ACCOUNTS.platformPromoLiability,
          to: ACCOUNTS.user(task.userId),
          amountMicro: task.rewardMicro,
          referenceType: "social_task",
          referenceId: task.id,
          memo: "Social task approved by reviewer",
        });
      }
      // Transition from approved to rejected: reverse reward debit
      else if (!approve && existing.status === "approved") {
        await postTransfer(tx, {
          entryType: "social_task_reward",
          from: ACCOUNTS.user(task.userId),
          to: ACCOUNTS.platformPromoLiability,
          amountMicro: task.rewardMicro,
          referenceType: "social_task",
          referenceId: task.id,
          memo: "Social task reversed/rejected by reviewer",
        });
      }
      return task;
    });

    await logFraud(ctx.db, {
      userId: existing.userId,
      severity: "info",
      rule: approve ? "admin_task_approved" : "admin_task_rejected",
      detail: { taskId: id, notes: note ?? null, previousStatus: existing.status },
    });
    return updated;
  });

  app.post("/admin/payouts/:id/review", async (req, reply) => {
    if (!guard(req, reply)) return;
    const { id } = req.params as { id: string };
    const body = reviewSchema.parse(req.body);

    const [existing] = await ctx.db
      .select()
      .from(payoutRequests)
      .where(eq(payoutRequests.id, id))
      .limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });
    if (existing.status !== "auditing" && existing.status !== "frozen") {
      return reply.code(409).send({ error: "already_resolved" });
    }

    const approve = body.decision === "approve";
    const note = body.notes?.trim();

    const outcome = await ctx.db.transaction(async (tx) => {
      if (approve) {
        // A frozen request was never debited; a reviewed approval performs the
        // debit now. An auditing request already moved the money at request
        // time, so only its status changes.
        if (existing.status === "frozen") {
          const [user] = await tx
            .select()
            .from(users)
            .where(eq(users.id, existing.userId))
            .for("update")
            .limit(1);
          if (!user) return { error: "user_missing" } as const;
          const available = await balanceOf(tx, ACCOUNTS.user(existing.userId));
          if (available < existing.amountMicro) return { error: "insufficient_balance" } as const;
        }
        const [request] = await tx
          .update(payoutRequests)
          .set({ status: "approved", resolvedAt: new Date(), failureReason: null })
          .where(
            and(
              eq(payoutRequests.id, id),
              inArray(payoutRequests.status, ["auditing", "frozen"]),
            ),
          )
          .returning();
        if (!request) return { error: "already_resolved" } as const;

        if (existing.status === "frozen") {
          await postTransfer(tx, {
            entryType: "payout_debit",
            from: ACCOUNTS.user(existing.userId),
            to: ACCOUNTS.platformFloat,
            amountMicro: existing.amountMicro,
            referenceType: "payout",
            referenceId: existing.id,
            memo: "Frozen payout approved and debited by reviewer",
          });
        }
        return { request } as const;
      }

      const [request] = await tx
        .update(payoutRequests)
        .set({ status: "rejected", resolvedAt: new Date(), failureReason: note ?? "reviewer_rejected" })
        .where(
          and(eq(payoutRequests.id, id), inArray(payoutRequests.status, ["auditing", "frozen"])),
        )
        .returning();
      if (!request) return { error: "already_resolved" } as const;

      // Auditing requests already debited the user; rejection refunds them.
      if (existing.status === "auditing") {
        await postTransfer(tx, {
          entryType: "adjustment",
          from: ACCOUNTS.platformFloat,
          to: ACCOUNTS.user(existing.userId),
          amountMicro: existing.amountMicro,
          referenceType: "payout",
          referenceId: existing.id,
          memo: "Payout rejected by reviewer — refund",
        });
      }
      return { request } as const;
    });

    if ("error" in outcome) {
      if (outcome.error === "insufficient_balance") return reply.code(400).send({ error: outcome.error });
      return reply.code(409).send({ error: outcome.error });
    }

    await logFraud(ctx.db, {
      userId: existing.userId,
      severity: approve ? "info" : "warning",
      rule: approve ? "admin_payout_approved" : "admin_payout_rejected",
      detail: { payoutId: id, amountMicro: existing.amountMicro.toString(), notes: note ?? null },
    });
    return outcome.request;
  });

  app.get("/admin/payouts", async (req, reply) => {
    if (!guard(req, reply)) return;
    const query = (req.query ?? {}) as { status?: string; limit?: string };
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));

    const whereClause =
      query.status && query.status !== "all"
        ? eq(payoutRequests.status, query.status as any)
        : undefined;

    const rows = await ctx.db
      .select({
        id: payoutRequests.id,
        userId: payoutRequests.userId,
        userEmail: users.email,
        amountMicro: payoutRequests.amountMicro,
        status: payoutRequests.status,
        method: payoutDestinations.method,
        addressDisplay: payoutDestinations.addressDisplay,
        processorReference: payoutRequests.processorReference,
        trustScoreAtRequest: payoutRequests.trustScoreAtRequest,
        failureReason: payoutRequests.failureReason,
        requestedAt: payoutRequests.requestedAt,
        resolvedAt: payoutRequests.resolvedAt,
      })
      .from(payoutRequests)
      .leftJoin(users, eq(payoutRequests.userId, users.id))
      .leftJoin(payoutDestinations, eq(payoutRequests.destinationId, payoutDestinations.id))
      .where(whereClause)
      .orderBy(desc(payoutRequests.requestedAt))
      .limit(limit);

    return { payouts: rows };
  });

  app.post("/admin/payouts/:id/settle", async (req, reply) => {
    if (!guard(req, reply)) return;
    const { id } = req.params as { id: string };
    const body = settlePayoutSchema.parse(req.body);

    const [existing] = await ctx.db
      .select()
      .from(payoutRequests)
      .where(eq(payoutRequests.id, id))
      .limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });
    if (existing.status !== "approved" && existing.status !== "auditing") {
      return reply.code(409).send({ error: "payout_not_in_settleable_state", status: existing.status });
    }

    const [updated] = await ctx.db
      .update(payoutRequests)
      .set({
        status: "paid",
        processorReference: body.processorReference.trim(),
        resolvedAt: new Date(),
        failureReason: null,
      })
      .where(eq(payoutRequests.id, id))
      .returning();

    await logFraud(ctx.db, {
      userId: existing.userId,
      severity: "info",
      rule: "admin_payout_settled",
      detail: {
        payoutId: id,
        amountMicro: existing.amountMicro.toString(),
        processorReference: body.processorReference.trim(),
        notes: body.notes?.trim() ?? null,
      },
    });

    return updated;
  });

  /* -------------------- advertiser educational insights ------------------ */

  app.get("/admin/insights", async (req, reply) => {
    if (!guard(req, reply)) return;
    return ctx.db
      .select()
      .from(insights)
      .where(inArray(insights.editorialStatus, ["needs_review", "rejected", "suspended"]))
      .orderBy(desc(insights.createdAt))
      .limit(100);
  });

  app.post("/admin/insights/:id/review", async (req, reply) => {
    if (!guard(req, reply)) return;
    const { id } = req.params as { id: string };
    const body = insightReviewSchema.parse(req.body);
    const [existing] = await ctx.db.select().from(insights).where(eq(insights.id, id)).limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });

    const nextStatus =
      body.decision === "approve"
        ? "published"
        : body.decision === "suspend"
          ? "suspended"
          : "rejected";
    const [updated] = await ctx.db
      .update(insights)
      .set({
        editorialStatus: nextStatus,
        publishedAt: body.decision === "approve" ? new Date() : existing.publishedAt,
        lastReviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(insights.id, id))
      .returning();

    await ctx.db.insert(insightReviews).values({
      insightId: id,
      reviewType: "human",
      reviewerId: "operator",
      decision: body.decision,
      reason: body.notes ?? null,
      metadata: { previousStatus: existing.editorialStatus },
    });
    await logFraud(ctx.db, {
      severity: "info",
      rule: `admin_insight_${body.decision}`,
      detail: { insightId: id, notes: body.notes ?? null },
    });
    return updated;
  });

  /* ------------------------- referral funding audit ---------------------- */

  app.get("/admin/referrals", async (req, reply) => {
    if (!guard(req, reply)) return;
    return ctx.db
      .select()
      .from(referrals)
      .orderBy(desc(referrals.createdAt))
      .limit(100);
  });

  /* ---------------------------- reward claims ---------------------------- */

  app.get("/admin/rewards", async (req, reply) => {
    if (!guard(req, reply)) return;
    return ctx.db
      .select({
        id: userRewards.id,
        userId: userRewards.userId,
        email: users.email,
        milestone: rewardMilestones.name,
        claimStatus: userRewards.claimStatus,
        shippingName: userRewards.shippingName,
        shippingAddress: userRewards.shippingAddress,
        shippingCountry: userRewards.shippingCountry,
        claimedAt: userRewards.claimedAt,
      })
      .from(userRewards)
      .innerJoin(users, eq(userRewards.userId, users.id))
      .innerJoin(rewardMilestones, eq(userRewards.milestoneId, rewardMilestones.id))
      .where(inArray(userRewards.claimStatus, ["requested", "approved"]))
      .orderBy(desc(userRewards.claimedAt))
      .limit(100);
  });

  app.post("/admin/rewards/:id/review", async (req, reply) => {
    if (!guard(req, reply)) return;
    const { id } = req.params as { id: string };
    const body = rewardReviewSchema.parse(req.body);
    const next =
      body.decision === "fulfill" ? "fulfilled" : body.decision === "approve" ? "approved" : "rejected";
    const [updated] = await ctx.db
      .update(userRewards)
      .set({
        claimStatus: next,
        reviewedAt: new Date(),
        fulfilledAt: body.decision === "fulfill" ? new Date() : null,
        reviewerNotes: body.notes ?? null,
        updatedAt: new Date(),
      })
      .where(eq(userRewards.id, id))
      .returning();
    if (!updated) return reply.code(404).send({ error: "not_found" });
    await logFraud(ctx.db, {
      userId: updated.userId,
      severity: "info",
      rule: `admin_reward_${body.decision}`,
      detail: { rewardId: id, notes: body.notes ?? null },
    });
    return updated;
  });

  app.post("/admin/milestones/:id/status", async (req, reply) => {
    if (!guard(req, reply)) return;
    const { id } = req.params as { id: string };
    const body = milestoneStatusSchema.parse(req.body);
    const [updated] = await ctx.db
      .update(rewardMilestones)
      .set({ status: body.status, updatedAt: new Date() })
      .where(eq(rewardMilestones.id, id))
      .returning();
    if (!updated) return reply.code(404).send({ error: "not_found" });
    return updated;
  });

  /* --------------------------- impression reversal ----------------------- */

  app.post("/admin/impressions/:id/reverse", async (req, reply) => {
    if (!guard(req, reply)) return;
    const { id } = req.params as { id: string };
    const [impression] = await ctx.db
      .select()
      .from(impressions)
      .where(eq(impressions.id, id))
      .limit(1);
    if (!impression) return reply.code(404).send({ error: "not_found" });
    if (!impression.earned || impression.status !== "verified") {
      return reply.code(409).send({ error: "not_verified" });
    }
    const [campaign] = await ctx.db
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, impression.campaignId))
      .limit(1);
    if (!campaign) return reply.code(404).send({ error: "campaign_missing" });

    const earnedMicro = impression.earnedMicro;
    const platformMicro = campaign.cpiMicro - earnedMicro;
    const today = new Date().toISOString().slice(0, 10);

    const reversed = await ctx.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(impressions)
        .set({
          earned: false,
          status: "rejected",
          rejectionReasons: [...(impression.rejectionReasons ?? []), "reversed"],
        })
        .where(and(eq(impressions.id, id), eq(impressions.status, "verified")))
        .returning();
      if (!updated) return null;

      // Reversing entries, never deletion. The original impression row and its
      // earning math stay in place for audit.
      if (earnedMicro > 0n) {
        await postTransfer(tx, {
          entryType: "adjustment",
          from: ACCOUNTS.user(impression.userId),
          to: ACCOUNTS.platformFloat,
          amountMicro: earnedMicro,
          referenceType: "impression",
          referenceId: id,
          memo: "Verified impression reversed by reviewer",
        });
      }
      if (platformMicro > 0n) {
        await postTransfer(tx, {
          entryType: "adjustment",
          from: ACCOUNTS.platformRevenue,
          to: ACCOUNTS.platformFloat,
          amountMicro: platformMicro,
          referenceType: "impression",
          referenceId: id,
          memo: "Platform share reversed by reviewer",
        });
      }
      await postTransfer(tx, {
        entryType: "adjustment",
        from: ACCOUNTS.platformFloat,
        to: ACCOUNTS.advertiser(campaign.advertiserId),
        amountMicro: campaign.cpiMicro,
        referenceType: "impression",
        referenceId: id,
        memo: "Advertiser refund for reversed impression",
      });

      await tx
        .update(campaigns)
        .set({
          spentTotalMicro: sql`greatest(${campaigns.spentTotalMicro} - ${campaign.cpiMicro}, 0)`,
          spentTodayMicro:
            campaign.spendDate === today
              ? sql`greatest(${campaigns.spentTodayMicro} - ${campaign.cpiMicro}, 0)`
              : campaign.spentTodayMicro,
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, campaign.id));
      return updated;
    });
    if (!reversed) return reply.code(409).send({ error: "already_reversed" });

    await logFraud(ctx.db, {
      userId: impression.userId,
      severity: "warning",
      rule: "impression_reversed",
      detail: { impressionId: id, earnedMicro: earnedMicro.toString() },
    });
    return reversed;
  });

  /* -------------------- double-entry ledger reconciliation ---------------- */

  app.get("/admin/ledger/reconcile", async (req, reply) => {
    if (!guard(req, reply)) return;

    const [overall] = await ctx.db
      .select({ total: sql<string>`coalesce(sum(${ledgerEntries.amountMicro}), 0)` })
      .from(ledgerEntries);
    const total = BigInt(overall?.total ?? "0");

    const byType = await ctx.db
      .select({
        entryType: ledgerEntries.entryType,
        entries: sql<number>`count(*)`,
        total: sql<string>`sum(${ledgerEntries.amountMicro})`,
      })
      .from(ledgerEntries)
      .groupBy(ledgerEntries.entryType)
      .orderBy(ledgerEntries.entryType);

    const unbalanced = await ctx.db
      .select({
        referenceType: ledgerEntries.referenceType,
        referenceId: ledgerEntries.referenceId,
        count: sql<number>`count(*)`,
        total: sql<string>`sum(${ledgerEntries.amountMicro})`,
      })
      .from(ledgerEntries)
      .groupBy(ledgerEntries.referenceType, ledgerEntries.referenceId)
      .having(sql`sum(${ledgerEntries.amountMicro}) <> 0`);

    const balanced = total === 0n && unbalanced.length === 0;
    const totalEntries = byType.reduce((acc, row) => acc + Number(row.entries), 0);

    const payload = {
      balanced,
      totalEntries,
      overallSumMicro: total.toString(),
      unbalancedGroupCount: unbalanced.length,
      unbalancedGroups: unbalanced,
      byType: byType.map((r) => ({
        entryType: r.entryType,
        count: Number(r.entries),
        totalMicro: r.total,
      })),
    };

    if (!balanced) {
      return reply.code(409).send(payload);
    }
    return payload;
  });
}
