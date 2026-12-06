import type { FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, gte, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import {
  INTEREST_CATEGORIES,
  INTEREST_IDS,
  INSIGHT,
  type Insight,
  type InsightPreferences,
  type RewardMilestoneView,
  discoveredInterestActionSchema,
  insightPreferencesSchema,
  insightSubmissionSchema,
  interestsUpdateSchema,
  rewardClaimSchema,
} from "@meantime/shared";
import {
  advertisers,
  campaigns,
  impressions,
  insightDeliveries,
  insightPreferences,
  insights,
  interestInteractions,
  rewardMilestones,
  userInterests,
  userRewards,
  users,
} from "@meantime/shared/db";
import type { AppContext } from "../context.js";
import { requireAdvertiser, requireUser } from "../context.js";
import { rateLimit } from "../rate-limit.js";
import { moderateCampaign, layaConfigFromEnv } from "../moderation/laya.js";
import { refreshDiscoveredInterests } from "../interests.js";
import { sealShipping } from "../shipping.js";
import { qualifyingAdvertisingEarningsMicro } from "../referrals.js";

const DAY_MS = 86_400_000;

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

async function getPreferences(ctx: AppContext, userId: string): Promise<InsightPreferences> {
  const [row] = await ctx.db
    .select()
    .from(insightPreferences)
    .where(eq(insightPreferences.userId, userId))
    .limit(1);
  return {
    enabled: row?.enabled ?? true,
    topics: row?.topics ?? [],
    includeSponsored: row?.includeSponsored ?? true,
    maxPerDay: row?.maxPerDay ?? INSIGHT.DAILY_QUEUE,
    discoveryEnabled: row?.discoveryEnabled ?? true,
  };
}

async function recordInteraction(
  ctx: AppContext,
  userId: string,
  categoryId: string,
  interactionType: string,
  sourceEntityId: string,
): Promise<void> {
  await ctx.db.insert(interestInteractions).values({
    userId,
    categoryId,
    interactionType,
    sourceEntityId,
  });
  const prefs = await getPreferences(ctx, userId);
  if (prefs.discoveryEnabled) await refreshDiscoveredInterests(ctx.db, userId);
}

/**
 * Ads always outrank insights. This endpoint is only called after an ad request
 * returned nothing, and it has no money path: no impression, no lease, no
 * ledger entry, and no campaign spend.
 */
export async function growthRoutes(app: FastifyInstance, ctx: AppContext) {
  const layaCfg = layaConfigFromEnv(ctx.env);

  /* ------------------------------- insights ------------------------------ */

  app.get("/me/insights/preferences", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    return getPreferences(ctx, auth.userId);
  });

  app.patch("/me/insights/preferences", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const patch = insightPreferencesSchema.parse(req.body);
    const current = await getPreferences(ctx, auth.userId);
    const topics = (patch.topics ?? current.topics).filter((id) =>
      INTEREST_IDS.includes(id as (typeof INTEREST_IDS)[number]),
    );
    const next: InsightPreferences = {
      enabled: patch.enabled ?? current.enabled,
      topics,
      includeSponsored: patch.includeSponsored ?? current.includeSponsored,
      maxPerDay: patch.maxPerDay ?? current.maxPerDay,
      discoveryEnabled: patch.discoveryEnabled ?? current.discoveryEnabled,
    };
    await ctx.db
      .insert(insightPreferences)
      .values({ userId: auth.userId, ...next })
      .onConflictDoUpdate({
        target: insightPreferences.userId,
        set: { ...next, updatedAt: new Date() },
      });
    return next;
  });

  app.get("/me/insights/next", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const userId = auth.userId;
    const prefs = await getPreferences(ctx, userId);
    if (!prefs.enabled) return { insight: null, reason: "disabled" as const };

    const today = startOfToday();
    const delivered = await ctx.db
      .select({ insightId: insightDeliveries.insightId })
      .from(insightDeliveries)
      .where(and(eq(insightDeliveries.userId, userId), gte(insightDeliveries.deliveredAt, today)));
    if (delivered.length >= prefs.maxPerDay) {
      return { insight: null, reason: "daily_limit" as const };
    }

    const conditions: SQL[] = [
      eq(insights.editorialStatus, "published"),
      or(isNull(insights.expiresAt), gt(insights.expiresAt, new Date())) as SQL,
    ];
    if (prefs.topics.length > 0) conditions.push(inArray(insights.categoryId, prefs.topics));
    if (!prefs.includeSponsored) conditions.push(eq(insights.sourceType, "editorial"));
    if (delivered.length > 0) {
      conditions.push(
        sql`${insights.id} not in (${sql.join(
          delivered.map((d) => sql`${d.insightId}`),
          sql`, `,
        )})`,
      );
    }

    const [row] = await ctx.db
      .select({
        insight: insights,
        advertiserName: advertisers.companyName,
      })
      .from(insights)
      .leftJoin(advertisers, eq(insights.advertiserId, advertisers.id))
      .where(and(...conditions))
      .orderBy(desc(insights.publishedAt))
      .limit(1);

    if (!row) return { insight: null, reason: "no_inventory" as const };
    const insight: Insight = {
      id: row.insight.id,
      title: row.insight.title,
      introduction: row.insight.introduction,
      content: row.insight.content,
      categoryId: row.insight.categoryId,
      sourceType: row.insight.sourceType,
      advertiserId: row.insight.advertiserId,
      advertiserName: row.advertiserName,
      destinationUrl: row.insight.destinationUrl,
      ctaLabel: row.insight.ctaLabel,
      estimatedReadSeconds: row.insight.estimatedReadSeconds,
      sourceAttribution: row.insight.sourceAttribution,
      authorAttribution: row.insight.authorAttribution,
      status: row.insight.editorialStatus,
      publishedAt: row.insight.publishedAt?.getTime() ?? null,
    };
    return { insight };
  });

  app.post("/me/insights/:id/delivered", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    if (!(await rateLimit(req, reply, "insight_delivery", 60, 60_000, auth.userId))) return;
    const { id } = req.params as { id: string };
    const [row] = await ctx.db.select().from(insights).where(eq(insights.id, id)).limit(1);
    if (!row || row.editorialStatus !== "published") {
      return reply.code(404).send({ error: "not_found" });
    }
    await ctx.db
      .insert(insightDeliveries)
      .values({ userId: auth.userId, insightId: id })
      .onConflictDoNothing();
    await recordInteraction(ctx, auth.userId, row.categoryId, "insight_delivered", id);
    return { ok: true };
  });

  app.post("/me/insights/:id/read", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const { id } = req.params as { id: string };
    const [row] = await ctx.db.select().from(insights).where(eq(insights.id, id)).limit(1);
    if (!row || row.editorialStatus !== "published") {
      return reply.code(404).send({ error: "not_found" });
    }
    await recordInteraction(ctx, auth.userId, row.categoryId, "insight_read", id);
    return { ok: true };
  });

  app.post("/me/insights/:id/click", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const { id } = req.params as { id: string };
    const [row] = await ctx.db.select().from(insights).where(eq(insights.id, id)).limit(1);
    if (!row || row.editorialStatus !== "published") {
      return reply.code(404).send({ error: "not_found" });
    }
    await ctx.db
      .update(insightDeliveries)
      .set({ clickedAt: new Date() })
      .where(and(eq(insightDeliveries.userId, auth.userId), eq(insightDeliveries.insightId, id)));
    await recordInteraction(ctx, auth.userId, row.categoryId, "insight_cta_click", id);
    return { ok: true };
  });

  app.get("/me/insights/history", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    return ctx.db
      .select({
        insightId: insightDeliveries.insightId,
        deliveredAt: insightDeliveries.deliveredAt,
        clickedAt: insightDeliveries.clickedAt,
        title: insights.title,
        categoryId: insights.categoryId,
        sourceType: insights.sourceType,
      })
      .from(insightDeliveries)
      .innerJoin(insights, eq(insightDeliveries.insightId, insights.id))
      .where(eq(insightDeliveries.userId, auth.userId))
      .orderBy(desc(insightDeliveries.deliveredAt))
      .limit(50);
  });

  /* ------------------------------- interests ----------------------------- */

  app.get("/me/interests", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const rows = await ctx.db
      .select()
      .from(userInterests)
      .where(and(eq(userInterests.userId, auth.userId), sql`${userInterests.dismissedAt} is null`));
    return {
      categories: INTEREST_CATEGORIES,
      declared: rows.filter((r) => r.interestType === "declared").map((r) => r.categoryId),
      discovered: rows
        .filter((r) => r.interestType === "discovered")
        .map((r) => ({
          categoryId: r.categoryId,
          confidence: r.confidence,
          source: r.source,
          updatedAt: r.updatedAt,
        })),
    };
  });

  app.put("/me/interests/declared", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const { declared } = interestsUpdateSchema.parse(req.body);
    const unique = [...new Set(declared)];
    const existing = await ctx.db
      .select()
      .from(userInterests)
      .where(
        and(eq(userInterests.userId, auth.userId), eq(userInterests.interestType, "declared")),
      );
    const remove = existing.filter((r) => !unique.includes(r.categoryId)).map((r) => r.categoryId);
    if (remove.length > 0) {
      await ctx.db
        .delete(userInterests)
        .where(
          and(
            eq(userInterests.userId, auth.userId),
            eq(userInterests.interestType, "declared"),
            inArray(userInterests.categoryId, remove),
          ),
        );
    }
    for (const categoryId of unique) {
      await ctx.db
        .insert(userInterests)
        .values({
          userId: auth.userId,
          categoryId,
          interestType: "declared",
          confidence: 100,
          source: "user_selected",
        })
        .onConflictDoNothing();
    }
    return { declared: unique };
  });

  app.post("/me/interests/discovered", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const body = discoveredInterestActionSchema.parse(req.body);
    const [row] = await ctx.db
      .select()
      .from(userInterests)
      .where(
        and(
          eq(userInterests.userId, auth.userId),
          eq(userInterests.categoryId, body.categoryId),
          eq(userInterests.interestType, "discovered"),
        ),
      )
      .limit(1);
    if (!row) return reply.code(404).send({ error: "not_found" });

    if (body.action === "accept") {
      await ctx.db
        .insert(userInterests)
        .values({
          userId: auth.userId,
          categoryId: body.categoryId,
          interestType: "declared",
          confidence: 100,
          source: "discovered_accepted",
        })
        .onConflictDoNothing();
      await ctx.db.delete(userInterests).where(eq(userInterests.id, row.id));
    } else {
      await ctx.db
        .update(userInterests)
        .set({ dismissedAt: new Date(), updatedAt: new Date() })
        .where(eq(userInterests.id, row.id));
      await recordInteraction(ctx, auth.userId, body.categoryId, "interest_dismissed", row.id);
    }
    return { ok: true };
  });

  app.delete("/me/interests/discovered", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    await ctx.db
      .delete(userInterests)
      .where(
        and(
          eq(userInterests.userId, auth.userId),
          eq(userInterests.interestType, "discovered"),
        ),
      );
    return { ok: true };
  });

  /* -------------------------------- rewards ------------------------------ */

  app.get("/me/rewards", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const userId = auth.userId;
    const [countRow] = await ctx.db
      .select({ count: sql<number>`count(*)` })
      .from(impressions)
      .where(
        and(
          eq(impressions.userId, userId),
          eq(impressions.earned, true),
          eq(impressions.status, "verified"),
        ),
      );
    const verifiedViews = Number(countRow?.count ?? 0);
    // Milestones unlock on verified ad earnings, not views: per-view pay
    // follows each campaign's bid, and only earnings fund the merch.
    const earnedMicro = Math.max(0, Number(await qualifyingAdvertisingEarningsMicro(ctx.db, userId)));
    const milestones = await ctx.db
      .select()
      .from(rewardMilestones)
      .orderBy(asc(rewardMilestones.requiredEarningsMicro), asc(rewardMilestones.name));
    const claims = await ctx.db
      .select()
      .from(userRewards)
      .where(eq(userRewards.userId, userId));
    const claimsByMilestone = new Map(claims.map((c) => [c.milestoneId, c]));

    const rows: RewardMilestoneView[] = milestones.map((m) => {
      const claim = claimsByMilestone.get(m.id);
      const required = Number(m.requiredEarningsMicro);
      return {
        id: m.id,
        name: m.name,
        requiredEarningsMicro: required,
        rewardType: m.rewardType,
        rewardDescription: m.rewardDescription,
        status: m.status,
        earnedMicro,
        remainingMicro: Math.max(0, required - earnedMicro),
        progress: required > 0 ? Math.min(1, earnedMicro / required) : 0,
        verifiedViews,
        claimStatus: claim?.claimStatus ?? null,
      };
    });
    return { verifiedViews, earnedMicro, milestones: rows };
  });

  app.post("/me/rewards/:milestoneId/claim", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    if (!(await rateLimit(req, reply, "reward_claim", 10, 3_600_000, auth.userId))) return;
    const userId = auth.userId;
    const { milestoneId } = req.params as { milestoneId: string };
    const body = rewardClaimSchema.parse(req.body ?? {});

    const [milestone] = await ctx.db
      .select()
      .from(rewardMilestones)
      .where(eq(rewardMilestones.id, milestoneId))
      .limit(1);
    if (!milestone) return reply.code(404).send({ error: "not_found" });
    if (milestone.status !== "active") {
      return reply.code(409).send({ error: "reward_unavailable", status: milestone.status });
    }
    const physical = milestone.rewardType === "physical";
    if (physical && !body.shipping) {
      return reply.code(400).send({ error: "shipping_required" });
    }
    // Fail closed: without the sealing key an address would have to be stored
    // in plaintext, so the claim waits until the operator configures one.
    const shippingKey = ctx.env.SHIPPING_ENCRYPTION_KEY;
    if (physical && !shippingKey) {
      return reply.code(503).send({ error: "shipping_unavailable" });
    }

    // A milestone without an earnings threshold (a legacy view-count row the
    // admin has not re-priced) is never claimable.
    const required = milestone.requiredEarningsMicro;
    const earned = await qualifyingAdvertisingEarningsMicro(ctx.db, userId);
    if (required <= 0n || earned < required) {
      return reply.code(409).send({
        error: "not_eligible",
        requiredEarningsMicro: Number(required),
        earnedMicro: Number(earned),
      });
    }

    const [existing] = await ctx.db
      .select()
      .from(userRewards)
      .where(and(eq(userRewards.userId, userId), eq(userRewards.milestoneId, milestoneId)))
      .limit(1);
    if (
      existing &&
      ["requested", "approved", "fulfilled"].includes(existing.claimStatus)
    ) {
      return reply.code(409).send({ error: "already_claimed", status: existing.claimStatus });
    }

    // The claim id is sealed into the address as associated data, so it is
    // fixed before the row is written.
    const claimId = existing?.id ?? randomUUID();
    const shipping = physical && shippingKey && body.shipping ? body.shipping : null;
    const values = {
      userId,
      milestoneId,
      claimStatus: "requested" as const,
      shippingSealed: shipping && shippingKey ? sealShipping(shippingKey, claimId, shipping) : null,
      shippingCountry: shipping ? shipping.country : null,
      claimedAt: new Date(),
      updatedAt: new Date(),
    };
    const [claim] = existing
      ? await ctx.db.update(userRewards).set(values).where(eq(userRewards.id, existing.id)).returning()
      : await ctx.db.insert(userRewards).values({ id: claimId, ...values }).returning();
    if (!claim) return reply.code(500).send({ error: "internal_error" });
    // Never echo the sealed blob; the user already knows what they typed.
    return {
      ok: true,
      claim: {
        id: claim.id,
        milestoneId: claim.milestoneId,
        claimStatus: claim.claimStatus,
        shippingCountry: claim.shippingCountry,
        hasShippingAddress: claim.shippingSealed !== null,
        claimedAt: claim.claimedAt,
      },
    };
  });

  /* ------------------- advertiser-contributed insights ------------------- */

  app.get("/advertiser/insights", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const rows = await ctx.db
      .select()
      .from(insights)
      .where(eq(insights.advertiserId, auth.advertiserId))
      .orderBy(desc(insights.createdAt))
      .limit(50);
    return Promise.all(
      rows.map(async (row) => {
        const [stats] = await ctx.db
          .select({
            deliveries: sql<number>`count(*)`,
            clicks: sql<number>`count(*) filter (where ${insightDeliveries.clickedAt} is not null)`,
          })
          .from(insightDeliveries)
          .where(eq(insightDeliveries.insightId, row.id));
        return {
          ...row,
          deliveries: Number(stats?.deliveries ?? 0),
          clicks: Number(stats?.clicks ?? 0),
          ctr:
            Number(stats?.deliveries ?? 0) > 0
              ? Number(stats?.clicks ?? 0) / Number(stats?.deliveries ?? 0)
              : 0,
        };
      }),
    );
  });

  app.post("/advertiser/insights", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    if (!(await rateLimit(req, reply, "insight_submit", 10, 86_400_000, auth.advertiserId))) return;
    const body = insightSubmissionSchema.parse(req.body);
    if (!INTEREST_IDS.includes(body.categoryId as (typeof INTEREST_IDS)[number])) {
      return reply.code(400).send({ error: "invalid_category" });
    }

    const [advertiser] = await ctx.db
      .select()
      .from(advertisers)
      .where(eq(advertisers.id, auth.advertiserId))
      .limit(1);
    const moderation = await moderateCampaign(
      {
        headline: body.title,
        bodyText: `${body.introduction}\n\n${body.content}`,
        ctaText: body.ctaLabel ?? "Learn more",
        targetUrl: body.destinationUrl ?? advertiser?.website ?? "https://meantime.tech",
        advertiserAgeDays: advertiser
          ? (Date.now() - advertiser.createdAt.getTime()) / DAY_MS
          : 0,
        advertiserRejectedCount: 0,
        advertiserApprovedCount: 0,
      },
      layaCfg,
    );

    // Laya is a recommendation only: an educational contribution always needs
    // human approval, even when the classifier likes it. Clear policy abuse is
    // flagged, not auto-rejected.
    const [created] = await ctx.db
      .insert(insights)
      .values({
        title: body.title,
        introduction: body.introduction,
        content: body.content,
        categoryId: body.categoryId,
        sourceType: "advertiser",
        advertiserId: auth.advertiserId,
        destinationUrl: body.destinationUrl ?? advertiser?.website ?? null,
        ctaLabel: body.ctaLabel ?? null,
        estimatedReadSeconds: body.estimatedReadSeconds,
        sourceAttribution: body.sourceAttribution,
        authorAttribution: body.authorAttribution ?? advertiser?.companyName ?? null,
        editorialStatus: "needs_review",
        moderationDecision: moderation.decision,
        moderationScore: moderation.score,
        moderationReasons: [...moderation.reasons, "human_review_required"],
      })
      .returning();
    return { insight: created, moderation };
  });

  app.get("/advertiser/insights/analytics", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const rows = await ctx.db
      .select({
        categoryId: insights.categoryId,
        deliveries: sql<number>`count(${insightDeliveries.id})`,
        clicks: sql<number>`count(${insightDeliveries.clickedAt})`,
      })
      .from(insights)
      .leftJoin(insightDeliveries, eq(insightDeliveries.insightId, insights.id))
      .where(eq(insights.advertiserId, auth.advertiserId))
      .groupBy(insights.categoryId);
    return rows.map((row) => ({
      categoryId: row.categoryId,
      deliveries: Number(row.deliveries),
      clicks: Number(row.clicks),
      ctr: Number(row.deliveries) > 0 ? Number(row.clicks) / Number(row.deliveries) : 0,
    }));
  });
}
