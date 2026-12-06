import type { FastifyInstance } from "fastify";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  CAMPAIGN_DURATION,
  INTEREST_CATEGORIES,
  INTEREST_IDS,
  MAX_CAMPAIGN_VARIANTS,
  PAYOUT_METHODS,
  PLATFORM_IDS,
  campaignInputSchema,
  campaignVariantsInputSchema,
  isNepalWalletMethod,
  minCpiForDuration,
  normalizeNepalWalletId,
  viewOutcome,
  type ExperienceCampaign,
  type ExperienceCampaignVariant,
  type ExperienceEvent,
  type ExperienceInsight,
  type ExperiencePayoutDestination,
  type ExperienceProfile,
  type ExperienceReferral,
  type ExperienceState,
  type ExperienceSubmission,
  type ExperienceTransaction,
  type PayoutMethod,
} from "@meantime/shared";
import {
  campaigns,
  campaignVariants,
  impressions,
  insightDeliveries,
  insightReactions,
  insights,
  ledgerEntries,
  payoutDestinations,
  payoutRequests,
  referrals,
  socialTasks,
  userInterests,
  userRewards,
  users,
} from "@meantime/shared/db";
import type { AppContext } from "../context.js";
import { requireAdvertiser, requireUser } from "../context.js";
import { moderateCampaign, layaConfigFromEnv } from "../moderation/laya.js";
import { referralCodeFor } from "../referrals.js";
import { rateLimit } from "../rate-limit.js";
import { toExperienceInsight, topicLabel } from "../insight-view.js";
import { buildActivity, type DailyActivityRow, type HourlyActivityRow } from "../activity.js";

const PLATFORM_SET = new Set<string>(PLATFORM_IDS);

/** UI topic label -> stable interest id. */
const TOPIC_BY_LABEL = new Map<string, string>(
  INTEREST_CATEGORIES.map((c) => [c.label.toLowerCase(), c.id]),
);

function interestIdFor(labelOrId: string): string | null {
  if (INTEREST_IDS.includes(labelOrId as (typeof INTEREST_IDS)[number])) return labelOrId;
  return TOPIC_BY_LABEL.get(labelOrId.trim().toLowerCase()) ?? null;
}

const extensionSettingsSchema = z.object({
  enabled: z.boolean().optional(),
  mode: z.enum(["ads", "insights"]).optional(),
  placement: z.enum(["thinking_indicator", "above_composer"]).optional(),
  displayMode: z.enum(["wait_time_only", "persist_until_5s"]).optional(),
  platforms: z.array(z.string()).max(8).optional(),
});

const payoutDestinationSchema = z.object({
  method: z.enum(PAYOUT_METHODS),
  label: z.string().trim().min(2).max(50),
  holder: z.string().trim().max(80).optional(),
  bank: z.string().trim().max(80).optional(),
  last4: z.string().trim().regex(/^\d{4}$/).optional(),
  address: z.string().trim().max(120).optional(),
});

const insightSubmissionSchema = z.object({
  title: z.string().trim().min(5).max(100),
  body: z.string().trim().min(40).max(4000),
  topic: z.string().trim().max(80),
  source: z.string().trim().url().max(300),
});

const reactionSchema = z.object({
  action: z.enum(["upvote", "bookmark", "read", "source"]),
});

function claimStep(status: string): number {
  if (status === "fulfilled") return 3;
  if (status === "approved") return 2;
  if (status === "requested") return 1;
  return 0;
}

function isDigitalWallet(method: PayoutMethod): boolean {
  return method === "paypal" || method === "usdc" || method === "usdt" || isNepalWalletMethod(method);
}

function destinationView(
  method: PayoutMethod,
  label: string | null,
  display: string,
  holder: string | null,
  bank: string | null,
  last4: string | null,
): ExperiencePayoutDestination {
  return {
    label: label ?? display,
    ...(holder ? { holder } : {}),
    ...(bank ? { bank } : {}),
    ...(last4 ? { last4 } : {}),
    ...(isDigitalWallet(method) ? { address: display } : {}),
  };
}

export async function experienceRoutes(app: FastifyInstance, ctx: AppContext) {
  const layaCfg = layaConfigFromEnv(ctx.env);

  /* ------------------------------- state -------------------------------- */
  app.get("/me/state", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const userId = auth.userId;

    const [
      [user],
      [viewRow],
      interestRows,
      referralRows,
      claimRows,
      reactionRows,
      payoutRows,
      destinationRows,
      bonusRows,
      taskRows,
      insightRows,
      reactionCounts,
      submissionRows,
      previewCampaignRows,
      impressionRows,
      insightEventRows,
    ] = await Promise.all([
      ctx.db.select().from(users).where(eq(users.id, userId)).limit(1),
      ctx.db
        .select({
          views: sql<number>`count(*) filter (where ${impressions.earned})`,
          visibleMs: sql<number>`coalesce(sum(${impressions.cumulativeVisibleMs}), 0)`,
        })
        .from(impressions)
        .where(eq(impressions.userId, userId)),
      ctx.db
        .select()
        .from(userInterests)
        .where(and(eq(userInterests.userId, userId), sql`${userInterests.dismissedAt} is null`)),
      ctx.db
        .select({
          id: referrals.id,
          verifiedMicro: referrals.qualifiedEarningsMicro,
          status: referrals.status,
          createdAt: referrals.createdAt,
          email: users.email,
          displayName: users.displayName,
        })
        .from(referrals)
        .leftJoin(users, eq(referrals.referredUserId, users.id))
        .where(eq(referrals.referrerId, userId))
        .orderBy(desc(referrals.createdAt))
        .limit(50),
      ctx.db.select().from(userRewards).where(eq(userRewards.userId, userId)),
      ctx.db.select().from(insightReactions).where(eq(insightReactions.userId, userId)),
      ctx.db
        .select()
        .from(payoutRequests)
        .where(eq(payoutRequests.userId, userId))
        .orderBy(desc(payoutRequests.requestedAt))
        .limit(50),
      ctx.db.select().from(payoutDestinations).where(eq(payoutDestinations.userId, userId)),
      ctx.db
        .select()
        .from(ledgerEntries)
        .where(
          and(
            eq(ledgerEntries.account, `user:${userId}`),
            inArray(ledgerEntries.entryType, ["referral_bonus", "welcome_bonus"]),
          ),
        )
        .orderBy(desc(ledgerEntries.createdAt))
        .limit(40),
      ctx.db
        .select()
        .from(socialTasks)
        .where(eq(socialTasks.userId, userId))
        .orderBy(desc(socialTasks.createdAt))
        .limit(20),
      ctx.db
        .select()
        .from(insights)
        .where(eq(insights.editorialStatus, "published"))
        .orderBy(desc(insights.publishedAt))
        .limit(60),
      ctx.db
        .select({ insightId: insightReactions.insightId, count: sql<number>`count(*)` })
        .from(insightReactions)
        .where(eq(insightReactions.kind, "upvote"))
        .groupBy(insightReactions.insightId),
      ctx.db
        .select()
        .from(insights)
        .where(eq(insights.submittedByUserId, userId))
        .orderBy(desc(insights.createdAt))
        .limit(30),
      ctx.db
        .select()
        .from(campaigns)
        .where(eq(campaigns.status, "active"))
        .orderBy(desc(campaigns.createdAt))
        .limit(12),
      ctx.db
        .select({
          id: impressions.id,
          variantId: impressions.variantId,
          earned: impressions.earned,
          status: impressions.status,
          reasons: impressions.rejectionReasons,
          visibleMs: impressions.cumulativeVisibleMs,
          durationSec: impressions.durationSec,
          earnedMicro: impressions.earnedMicro,
          platform: impressions.platform,
          geoCluster: impressions.geoCluster,
          rotationIndex: impressions.rotationIndex,
          submittedAt: impressions.submittedAt,
          headline: campaigns.headline,
        })
        .from(impressions)
        .leftJoin(campaigns, eq(impressions.campaignId, campaigns.id))
        .where(eq(impressions.userId, userId))
        .orderBy(desc(impressions.submittedAt))
        .limit(120),
      ctx.db
        .select({
          insightId: insightDeliveries.insightId,
          deliveredAt: insightDeliveries.deliveredAt,
          title: insights.title,
        })
        .from(insightDeliveries)
        .innerJoin(insights, eq(insightDeliveries.insightId, insights.id))
        .where(eq(insightDeliveries.userId, userId))
        .orderBy(desc(insightDeliveries.deliveredAt))
        .limit(20),
    ]);

    if (!user) return reply.code(404).send({ error: "user_missing" });

    const utcSubmitted = sql`(${impressions.submittedAt} at time zone 'UTC')`;
    const [[availableRow], [pendingRow], dailyRows, hourlyRows] = await Promise.all([
      ctx.db
        .select({ total: sql<string>`coalesce(sum(${ledgerEntries.amountMicro}), 0)` })
        .from(ledgerEntries)
        .where(eq(ledgerEntries.account, `user:${userId}`)),
      // Starter bonuses held until $5 of verified ad earnings.
      ctx.db
        .select({ total: sql<string>`coalesce(sum(${ledgerEntries.amountMicro}), 0)` })
        .from(ledgerEntries)
        .where(eq(ledgerEntries.account, `user_pending:${userId}`)),
      ctx.db
        .select({
          day: sql<string>`to_char(date_trunc('day', ${utcSubmitted}), 'YYYY-MM-DD')`,
          views: sql<string>`count(*)`,
          earnedMicro: sql<string>`coalesce(sum(${impressions.earnedMicro}), 0)::text`,
        })
        .from(impressions)
        .where(
          and(
            eq(impressions.userId, userId),
            eq(impressions.earned, true),
            sql`${impressions.submittedAt} > now() - interval '31 days'`,
            // Lets impressions_user_idx (user_id, created_at) bound the scan.
            sql`${impressions.createdAt} > now() - interval '32 days'`,
          ),
        )
        .groupBy(sql`1`) satisfies Promise<DailyActivityRow[]>,
      ctx.db
        .select({
          dow: sql<string>`extract(isodow from ${utcSubmitted})::int`,
          hour: sql<string>`extract(hour from ${utcSubmitted})::int`,
          views7: sql<string>`count(*) filter (where ${impressions.submittedAt} > now() - interval '7 days')`,
          views30: sql<string>`count(*)`,
        })
        .from(impressions)
        .where(
          and(
            eq(impressions.userId, userId),
            eq(impressions.earned, true),
            sql`${impressions.submittedAt} > now() - interval '30 days'`,
            // Lets impressions_user_idx (user_id, created_at) bound the scan.
            sql`${impressions.createdAt} > now() - interval '31 days'`,
          ),
        )
        .groupBy(sql`1`, sql`2`) satisfies Promise<HourlyActivityRow[]>,
    ]);

    const reactionsByInsight = new Map(
      reactionCounts.map((r) => [r.insightId, Number(r.count)]),
    );
    const referralEarnedMicro = bonusRows
      .filter((b) => b.entryType === "referral_bonus")
      .reduce((sum, b) => sum + Number(b.amountMicro), 0);
    const pendingMicro = Math.max(0, Number(pendingRow?.total ?? 0));

    // History shows the rail each payout was requested on, not the method the
    // user prefers today.
    const destinationMethod = new Map(destinationRows.map((d) => [d.id, d.method]));
    const transactions: ExperienceTransaction[] = [
      ...bonusRows
        .filter((b) => b.entryType === "referral_bonus")
        .map((b) => ({
          id: b.id,
          kind: "referral" as const,
          amountMicro: Number(b.amountMicro),
          date: b.createdAt.getTime(),
        })),
      ...taskRows
        .filter((t) => t.status === "approved")
        .map((t) => ({
          id: t.id,
          kind: "task" as const,
          amountMicro: Number(t.rewardMicro),
          date: t.createdAt.getTime(),
        })),
      ...payoutRows.map((p) => ({
        id: p.id,
        kind: "payout" as const,
        amountMicro: Number(p.amountMicro),
        date: p.requestedAt.getTime(),
        method: destinationMethod.get(p.destinationId) ?? user.preferredPayoutMethod,
        status: p.status,
      })),
    ].sort((a, b) => b.date - a.date);

    const profile: ExperienceProfile = {
      email: user.email,
      displayName: user.displayName,
      emailVerified: user.emailVerified,
      avatar: user.avatar,
      memberSince: user.createdAt.getTime(),
      availableMicro: Number(availableRow?.total ?? 0),
      pendingMicro,
      views: Number(viewRow?.views ?? 0),
      seconds: Math.round(Number(viewRow?.visibleMs ?? 0) / 1000),
      interests: interestRows
        .filter((i) => i.interestType === "declared")
        .map((i) => i.categoryId),
      discovered: interestRows
        .filter((i) => i.interestType === "discovered")
        .map((i) => ({ categoryId: i.categoryId, confidence: i.confidence })),
      referralCode: referralCodeFor(userId),
      referralEarnedMicro,
      referrals: referralRows.map<ExperienceReferral>((r) => ({
        id: r.id,
        name:
          r.displayName ??
          (r.email ? r.email.split("@")[0] ?? "Invited member" : "Invited member"),
        verifiedMicro: Number(r.verifiedMicro ?? 0),
        claimed: r.status === "paid",
        joinedAt: r.createdAt.getTime(),
      })),
      extension: {
        enabled: user.extensionEnabled,
        mode: user.extensionMode === "insights" ? "insights" : "ads",
        placement:
          user.extensionPlacement === "above_composer" ? "above_composer" : "thinking_indicator",
        displayMode:
          user.extensionDisplayMode === "wait_time_only" ? "wait_time_only" : "persist_until_5s",
        platforms: ((user.extensionPlatforms ?? []) as string[]).filter((p) =>
          PLATFORM_SET.has(p),
        ) as ExperienceProfile["extension"]["platforms"],
      },
      claims: Object.fromEntries(
        claimRows.map((c) => [
          c.milestoneId,
          {
            status: c.claimStatus,
            step: claimStep(c.claimStatus),
            shippingCountry: c.shippingCountry,
            hasShippingAddress: c.shippingSealed !== null,
          },
        ]),
      ),
      reads: reactionRows.filter((r) => r.kind === "read").map((r) => r.insightId),
      bookmarks: reactionRows.filter((r) => r.kind === "bookmark").map((r) => r.insightId),
      upvotes: reactionRows.filter((r) => r.kind === "upvote").map((r) => r.insightId),
      transactions: transactions.slice(0, 40),
      payoutMethod: user.preferredPayoutMethod,
      payoutDestinations: Object.fromEntries(
        destinationRows.map((d) => [
          d.method,
          destinationView(d.method, d.label, d.addressDisplay, d.holder, d.bank, d.last4),
        ]),
      ),
      payouts: payoutRows.map((p) => ({
        id: p.id,
        amountMicro: Number(p.amountMicro),
        method: destinationMethod.get(p.destinationId) ?? user.preferredPayoutMethod,
        status: p.status,
        requestedAt: p.requestedAt.getTime(),
      })),
      decisions: 0,
      maxAdDurationSec: user.maxAdDurationSec,
    };

    const insightItems: ExperienceInsight[] = insightRows.map((row) =>
      toExperienceInsight(row, reactionsByInsight.get(row.id) ?? 0),
    );

    const submissions: ExperienceSubmission[] = submissionRows.map((row) => ({
      id: row.id,
      title: row.title,
      topic: topicLabel(row.categoryId),
      status: row.editorialStatus,
      submittedAt: row.createdAt.getTime(),
    }));

    const previews: ExperienceCampaign[] = await Promise.all(
      previewCampaignRows.map(async (campaign) => {
        const variantRows = await ctx.db
          .select()
          .from(campaignVariants)
          .where(
            and(
              eq(campaignVariants.campaignId, campaign.id),
              eq(campaignVariants.moderationDecision, "auto_approved"),
            ),
          )
          .limit(MAX_CAMPAIGN_VARIANTS - 1);
        const variants: ExperienceCampaignVariant[] = [
          {
            id: campaign.id,
            label: "A",
            headline: campaign.headline,
            description: campaign.bodyText,
            cta: campaign.ctaText,
          },
          ...variantRows.map((v) => ({
            id: v.id,
            label: v.label,
            headline: v.headline,
            description: v.bodyText,
            cta: v.ctaText,
          })),
        ];
        return {
          id: campaign.id,
          name: campaign.name,
          status: campaign.status,
          variants,
          logo: campaign.logoDataUrl ?? null,
          topics: (campaign.targetInterestCategories ?? []).map(topicLabel),
          bidMicro: Number(campaign.cpiMicro),
          budgetMicro: Number(campaign.dailyBudgetMicro),
          url: campaign.targetUrl,
          durationSeconds: campaign.durationSec,
          countries: (campaign.targetGeoClusters ?? []) as string[],
          createdAt: campaign.createdAt.getTime(),
        };
      }),
    );

    const variantLabels = new Map<string, string>();
    for (const campaign of previews) {
      for (const variant of campaign.variants) variantLabels.set(variant.id, variant.label);
    }
    const events: ExperienceEvent[] = impressionRows.map((row) => ({
      id: row.id,
      title: row.headline ?? "Ad impression",
      kind: "ad",
      status: viewOutcome(row.earned, row.status, row.reasons ?? []),
      watchedSeconds: Math.round(row.visibleMs / 100) / 10,
      requiredSeconds: row.durationSec,
      amountMicro: Number(row.earnedMicro),
      platform: row.platform,
      variant: (row.variantId && variantLabels.get(row.variantId)) || "A",
      country: row.geoCluster ?? "XX-UNKNOWN",
      slot: row.rotationIndex + 1,
      at: row.submittedAt.getTime(),
    }));
    events.push(
      ...insightEventRows.map((row) => ({
        id: `insight-${row.insightId}`,
        title: row.title,
        kind: "insight" as const,
        status: "insight",
        watchedSeconds: 0,
        requiredSeconds: 0,
        amountMicro: 0,
        platform: "meantime",
        variant: "insight",
        country: "XX-UNKNOWN",
        slot: 1,
        at: row.deliveredAt.getTime(),
      })),
    );
    events.sort((a, b) => b.at - a.at);

    const state: ExperienceState = {
      profile,
      activity: buildActivity(dailyRows, hourlyRows),
      insights: insightItems,
      submissions,
      campaigns: [],
      previewCampaigns: previews,
      events: events.slice(0, 140),
    };
    return state;
  });

  /* --------------------------- extension settings ------------------------ */
  app.put("/me/extension-settings", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const body = extensionSettingsSchema.parse(req.body);

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (body.enabled !== undefined) patch.extensionEnabled = body.enabled;
    if (body.mode !== undefined) patch.extensionMode = body.mode;
    if (body.placement !== undefined) patch.extensionPlacement = body.placement;
    if (body.displayMode !== undefined) patch.extensionDisplayMode = body.displayMode;
    if (body.platforms !== undefined) {
      patch.extensionPlatforms = body.platforms.filter((p) => PLATFORM_SET.has(p));
    }
    await ctx.db.update(users).set(patch).where(eq(users.id, auth.userId));
    return { ok: true };
  });

  /* -------------------------------- interests ---------------------------- */
  app.post("/me/interests/toggle", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const body = z
      .object({ topic: z.string().min(1).max(80), discovered: z.boolean().optional() })
      .parse(req.body);
    const categoryId = interestIdFor(body.topic);
    if (!categoryId) return reply.code(400).send({ error: "unknown_topic" });

    if (body.discovered) {
      await ctx.db
        .update(userInterests)
        .set({ dismissedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(userInterests.userId, auth.userId),
            eq(userInterests.categoryId, categoryId),
            eq(userInterests.interestType, "discovered"),
          ),
        );
      return { ok: true };
    }

    const [existing] = await ctx.db
      .select()
      .from(userInterests)
      .where(
        and(
          eq(userInterests.userId, auth.userId),
          eq(userInterests.categoryId, categoryId),
          eq(userInterests.interestType, "declared"),
        ),
      )
      .limit(1);
    if (existing) {
      await ctx.db.delete(userInterests).where(eq(userInterests.id, existing.id));
    } else {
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
    return { ok: true };
  });

  app.post("/me/interests/reset", async (req, reply) => {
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

  /* ---------------------------- insight actions -------------------------- */
  app.post("/me/insights/:id/action", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const { id } = req.params as { id: string };
    const body = reactionSchema.parse(req.body);
    const [row] = await ctx.db.select().from(insights).where(eq(insights.id, id)).limit(1);
    if (!row || row.editorialStatus !== "published") {
      return reply.code(404).send({ error: "not_found" });
    }

    if (body.action === "read") {
      await ctx.db
        .insert(insightDeliveries)
        .values({ userId: auth.userId, insightId: id })
        .onConflictDoNothing();
      await ctx.db
        .insert(insightReactions)
        .values({ userId: auth.userId, insightId: id, kind: "read" })
        .onConflictDoNothing();
      return { ok: true };
    }
    if (body.action === "source") {
      await ctx.db
        .update(insightDeliveries)
        .set({ clickedAt: new Date() })
        .where(
          and(
            eq(insightDeliveries.userId, auth.userId),
            eq(insightDeliveries.insightId, id),
          ),
        );
      return { ok: true };
    }

    const kind = body.action;
    const [existing] = await ctx.db
      .select()
      .from(insightReactions)
      .where(
        and(
          eq(insightReactions.userId, auth.userId),
          eq(insightReactions.insightId, id),
          eq(insightReactions.kind, kind),
        ),
      )
      .limit(1);
    if (existing) {
      await ctx.db.delete(insightReactions).where(eq(insightReactions.id, existing.id));
      return { ok: true, active: false };
    }
    await ctx.db.insert(insightReactions).values({ userId: auth.userId, insightId: id, kind });
    return { ok: true, active: true };
  });

  app.post("/me/insights/submit", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    if (!(await rateLimit(req, reply, "insight_submit_user", 5, 86_400_000, auth.userId))) return;
    const body = insightSubmissionSchema.parse(req.body);
    const categoryId = interestIdFor(body.topic) ?? "tech.ai";
    const [user] = await ctx.db.select().from(users).where(eq(users.id, auth.userId)).limit(1);

    // Reader contributions always need a human. Laya scores the copy so the
    // reviewer has a signal, but never auto-publishes reader content.
    const moderation = await moderateCampaign(
      {
        headline: body.title,
        bodyText: body.body,
        ctaText: "Read more",
        targetUrl: body.source,
        advertiserAgeDays: user ? (Date.now() - user.createdAt.getTime()) / 86_400_000 : 0,
        advertiserRejectedCount: 0,
        advertiserApprovedCount: 0,
      },
      layaCfg,
    );
    // Reader submissions always need an operator; Laya only advises.
    const [created] = await ctx.db
      .insert(insights)
      .values({
        title: body.title,
        introduction: body.body.slice(0, 180),
        content: body.body,
        categoryId,
        sourceType: "editorial",
        submittedByUserId: auth.userId,
        destinationUrl: body.source,
        ctaLabel: "Source",
        estimatedReadSeconds: Math.max(30, Math.round(body.body.split(/\s+/).length / 3.5)),
        sourceAttribution: body.source,
        authorAttribution: user?.displayName ?? user?.email ?? "MeanTime reader",
        editorialStatus: "needs_review",
        moderationDecision: moderation.decision,
        moderationScore: moderation.score,
        moderationReasons: [...moderation.reasons, "human_review_required"],
      })
      .returning();
    return { submission: created, moderation };
  });

  /* ------------------------------- payouts ------------------------------- */
  app.put("/me/payouts/settings", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const body = z
      .object({ method: z.enum(PAYOUT_METHODS) })
      .parse(req.body);
    await ctx.db
      .update(users)
      .set({ preferredPayoutMethod: body.method, updatedAt: new Date() })
      .where(eq(users.id, auth.userId));
    return { ok: true, method: body.method };
  });

  app.put("/me/payouts/destination", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    const body = payoutDestinationSchema.parse(req.body);
    const method = body.method as PayoutMethod;

    let display: string;
    let normalized: string;
    if (isNepalWalletMethod(method)) {
      // eSewa and Khalti wallets are keyed by the holder's mobile number. One
      // canonical form, so "+977-98..." and "98..." count as the same wallet
      // for the address-uniqueness check.
      if (!body.address) return reply.code(400).send({ error: "address_required" });
      const walletId = normalizeNepalWalletId(body.address);
      if (!walletId) return reply.code(400).send({ error: "invalid_wallet_id" });
      display = walletId;
      normalized = walletId;
    } else if (isDigitalWallet(method)) {
      if (!body.address) return reply.code(400).send({ error: "address_required" });
      display = body.address;
      normalized = body.address.trim().toLowerCase();
    } else {
      if (!body.bank || !body.last4) {
        return reply.code(400).send({ error: "bank_details_required" });
      }
      // A bank rail is identified by bank + last four. The full account number
      // is never collected: the form intentionally asks only for the last four.
      display = `${body.bank} ···· ${body.last4}`;
      normalized = `${body.bank.trim().toLowerCase()}:${body.last4}`;
    }

    await ctx.db
      .insert(payoutDestinations)
      .values({
        userId: auth.userId,
        method,
        addressNormalized: normalized,
        addressDisplay: display,
        label: body.label,
        holder: body.holder ?? null,
        bank: body.bank ?? null,
        last4: body.last4 ?? null,
      })
      .onConflictDoNothing();
    await ctx.db
      .update(users)
      .set({ preferredPayoutMethod: method, updatedAt: new Date() })
      .where(eq(users.id, auth.userId));
    return {
      ok: true,
      destination: destinationView(
        method,
        body.label,
        display,
        body.holder ?? null,
        body.bank ?? null,
        body.last4 ?? null,
      ),
    };
  });

  /* ------------------------------- advertiser ---------------------------- */
  const advertiserCampaignSchema = campaignInputSchema.extend({
    variants: campaignVariantsInputSchema.optional(),
    status: z.enum(["draft", "pending"]).optional(),
  });

  app.put("/advertiser/campaigns/:id", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id } = req.params as { id: string };
    const body = advertiserCampaignSchema.parse(req.body);
    const [existing] = await ctx.db
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.id, id), eq(campaigns.advertiserId, auth.advertiserId)))
      .limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });

    const durationSec = Math.max(
      CAMPAIGN_DURATION.MIN_SEC,
      Math.min(CAMPAIGN_DURATION.MAX_SEC, body.durationSec ?? existing.durationSec),
    );
    if (body.cpiMicro < minCpiForDuration(durationSec)) {
      return reply.code(400).send({
        error: "cpi_below_minimum_for_duration",
        minCpiMicro: minCpiForDuration(durationSec),
      });
    }

    const moderation = await moderateCampaign(
      {
        headline: body.headline,
        bodyText: body.bodyText,
        ctaText: body.ctaText,
        targetUrl: body.targetUrl,
        advertiserAgeDays: 30,
        advertiserRejectedCount: 0,
        advertiserApprovedCount: 0,
      },
      layaCfg,
    );
    // Editing creative always sends it back to the draft queue: Laya advises,
    // the operator makes the final call before it can serve again.
    //
    // A variant whose copy is unchanged keeps its row, id and verdict, so its
    // impressions stay attributed to it; it is only relabelled by position
    // (removing B makes C the new B). Only new or changed copy is moderated.
    const variants = body.variants ?? [];
    const currentVariants = await ctx.db
      .select()
      .from(campaignVariants)
      .where(eq(campaignVariants.campaignId, id));
    const unclaimed = [...currentVariants];
    const plan = variants.map((variant) => {
      const at = unclaimed.findIndex(
        (row) =>
          row.headline === variant.headline &&
          row.bodyText === variant.description &&
          row.ctaText === variant.cta,
      );
      const kept = at === -1 ? undefined : unclaimed.splice(at, 1)[0];
      return { variant, kept };
    });
    const variantVerdicts = await Promise.all(
      plan.map(({ variant, kept }) =>
        kept
          ? Promise.resolve({ variant, kept, verdict: null })
          : moderateCampaign(
              {
                headline: variant.headline,
                bodyText: variant.description,
                ctaText: variant.cta,
                targetUrl: body.targetUrl,
                advertiserAgeDays: 30,
                advertiserRejectedCount: 0,
                advertiserApprovedCount: 0,
              },
              layaCfg,
            ).then((verdict) => ({ variant, kept, verdict })),
      ),
    );

    const campaign = await ctx.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(campaigns)
        .set({
          name: body.name,
          headline: body.headline,
          bodyText: body.bodyText,
          ctaText: body.ctaText,
          targetUrl: body.targetUrl,
          // Omitted keeps the current logo; null clears it. A new logo also
          // sends the campaign back to review, since Laya cannot see images.
          logoDataUrl: body.logoDataUrl === undefined ? existing.logoDataUrl : body.logoDataUrl,
          dailyBudgetMicro: BigInt(body.dailyBudgetMicro),
          cpiMicro: BigInt(body.cpiMicro),
          durationSec,
          targetPlatforms: body.targetPlatforms,
          targetGeoClusters: body.targetGeoClusters,
          targetInterestCategories: body.targetInterestCategories,
          objective: body.objective ?? null,
          totalBudgetMicro:
            body.totalBudgetMicro !== undefined ? BigInt(body.totalBudgetMicro) : null,
          maxPerDayPerUser: body.maxPerDayPerUser,
          cooldownSec: body.cooldownSec,
          status: "draft",
          moderationDecision: moderation.decision,
          moderationScore: moderation.score,
          moderationReasons: moderation.reasons,
          moderatedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, id))
        .returning();
      if (!updated) return null;

      // Budget and bid stay on the campaign, so variants never overspend. A
      // removed variant's row goes; its impressions keep their ledger entries
      // and lose only the variant link (ON DELETE SET NULL).
      if (unclaimed.length > 0) {
        await tx.delete(campaignVariants).where(
          inArray(
            campaignVariants.id,
            unclaimed.map((row) => row.id),
          ),
        );
      }
      for (let index = 0; index < variantVerdicts.length; index++) {
        const entry = variantVerdicts[index];
        if (!entry) continue;
        const label = String.fromCharCode(66 + index);
        if (entry.kept) {
          if (entry.kept.label !== label) {
            await tx.update(campaignVariants).set({ label }).where(eq(campaignVariants.id, entry.kept.id));
          }
          continue;
        }
        if (!entry.verdict) continue;
        await tx.insert(campaignVariants).values({
          campaignId: id,
          label,
          headline: entry.variant.headline,
          bodyText: entry.variant.description,
          ctaText: entry.variant.cta,
          moderationDecision: entry.verdict.decision,
          moderationScore: entry.verdict.score,
          moderationReasons: entry.verdict.reasons,
        });
      }
      return updated;
    });
    return { campaign, moderation };
  });

  app.delete("/advertiser/campaigns/:id", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id } = req.params as { id: string };
    const deleted = await ctx.db
      .delete(campaigns)
      .where(and(eq(campaigns.id, id), eq(campaigns.advertiserId, auth.advertiserId)))
      .returning({ id: campaigns.id });
    if (deleted.length === 0) return reply.code(404).send({ error: "not_found" });
    return { ok: true };
  });
}
