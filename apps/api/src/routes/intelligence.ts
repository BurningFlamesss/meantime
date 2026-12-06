import type { FastifyInstance } from "fastify";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import {
  type CampaignForecast,
  type CampaignHourlyPoint,
  type CreativeRecommendation,
} from "@meantime/shared";
import { campaignVariants, campaigns, clickEvents, impressions } from "@meantime/shared/db";
import type { AppContext } from "../context.js";
import { requireAdvertiser } from "../context.js";
import { countedClicksFor } from "../clicks.js";

const estimateQuery = z.object({
  platforms: z.string().max(200).optional(),
  geoClusters: z.string().max(300).optional(),
  cpiMicro: z.coerce.number().int().positive().max(100_000_000).default(20_000),
  durationSec: z.coerce.number().int().min(2).max(15).default(5),
  dailyBudgetMicro: z.coerce.number().int().positive().max(1_000_000_000_000).optional(),
});

/** Standard normal CDF via the Abramowitz–Stegun erf approximation. */
export function normalCdf(zScore: number): number {
  const sign = zScore < 0 ? -1 : 1;
  const x = Math.abs(zScore) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t *
      Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

export interface ProportionResult {
  sufficient: boolean;
  z: number | null;
  confidence: number;
  winner: "a" | "b" | null;
}

/**
 * Two-proportion z-test with a minimum sample on both sides. Below the sample
 * floor the answer is explicitly "not enough data", never a winner.
 */
export function compareProportions(
  a: { views: number; verified: number },
  b: { views: number; verified: number },
  minPerSide = 100,
): ProportionResult {
  if (a.views < minPerSide || b.views < minPerSide) {
    return { sufficient: false, z: null, confidence: 0, winner: null };
  }
  const p1 = a.verified / a.views;
  const p2 = b.verified / b.views;
  const pooled = (a.verified + b.verified) / (a.views + b.views);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / a.views + 1 / b.views));
  if (se === 0) return { sufficient: true, z: 0, confidence: 0, winner: null };
  const z = (p1 - p2) / se;
  const confidence = Math.min(0.9999, 2 * normalCdf(Math.abs(z)) - 1);
  const winner =
    confidence >= 0.9 && Math.abs(p1 - p2) > 0.05 ? (p1 > p2 ? "a" : "b") : null;
  return { sufficient: true, z, confidence, winner };
}

async function ownedCampaign(ctx: AppContext, id: string, advertiserId: string) {
  const [campaign] = await ctx.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
  return campaign && campaign.advertiserId === advertiserId ? campaign : null;
}

export async function intelligenceRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get("/advertiser/estimate", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const q = estimateQuery.parse(req.query);
    const since = new Date(Date.now() - 7 * 86_400_000);

    const platformList = (q.platforms ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const geoList = (q.geoClusters ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const conditions = [gte(impressions.createdAt, since)];
    if (platformList.length > 0) conditions.push(sql`${impressions.platform} = any(${platformList})`);
    if (geoList.length > 0) {
      conditions.push(
        sql`coalesce(${impressions.geoCluster}, 'XX-UNKNOWN') = any(${geoList})`,
      );
    }

    const [target, all] = await Promise.all([
      ctx.db
        .select({
          verified: sql<number>`count(*) filter (where ${impressions.earned})`,
          users: sql<number>`count(distinct ${impressions.userId})`,
        })
        .from(impressions)
        .where(and(...conditions)),
      ctx.db
        .select({ verified: sql<number>`count(*) filter (where ${impressions.earned})` })
        .from(impressions)
        .where(gte(impressions.createdAt, since)),
    ]);

    const verified = Number(target[0]?.verified ?? 0);
    const totalVerified = Number(all[0]?.verified ?? 0);
    const uniqueUsers = Number(target[0]?.users ?? 0);
    if (verified < 20 || totalVerified < 20) {
      const empty: CampaignForecast = {
        eligible: false,
        reason: "insufficient_network_data",
        sampleViews: verified,
        estimatedDailyViews: null,
        estimatedDaysOfBudget: null,
      };
      return empty;
    }

    const daily = verified / 7;
    const share = totalVerified > 0 ? verified / totalVerified : 1;
    const bidShare = Math.min(1, q.cpiMicro / 20_000);
    const expected = Math.max(1, Math.round(daily * share * bidShare));
    const low = Math.max(0, Math.round(expected * 0.5));
    const high = Math.max(expected, Math.round(expected * 1.5));
    const result: CampaignForecast = {
      eligible: true,
      sampleViews: verified,
      estimatedDailyViews: { low, expected, high },
      estimatedDaysOfBudget:
        q.dailyBudgetMicro && expected > 0
          ? Math.round((q.dailyBudgetMicro / (expected * q.cpiMicro)) * 10) / 10
          : null,
    };
    return { ...result, uniqueUsers };
  });

  app.get("/advertiser/campaigns/:id/hourly", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id } = req.params as { id: string };
    if (!(await ownedCampaign(ctx, id, auth.advertiserId))) {
      return reply.code(404).send({ error: "not_found" });
    }
    const rows = await ctx.db
      .select({
        bucket: sql<Date>`date_trunc('hour', ${impressions.createdAt})`,
        views: sql<number>`count(*)`,
        verifiedViews: sql<number>`count(*) filter (where ${impressions.earned})`,
      })
      .from(impressions)
      .where(eq(impressions.campaignId, id))
      .groupBy(sql`date_trunc('hour', ${impressions.createdAt})`)
      .orderBy(sql`date_trunc('hour', ${impressions.createdAt})`)
      .limit(24 * 14);
    const [campaign] = await ctx.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    const hourly: CampaignHourlyPoint[] = rows.map((r) => {
      const d = new Date(r.bucket);
      return {
        day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
        hour: d.getHours(),
        views: Number(r.views),
        verifiedViews: Number(r.verifiedViews),
        spendMicro: Number(r.verifiedViews) * Number(campaign?.cpiMicro ?? 0n),
      };
    });
    return { campaignId: id, hourly };
  });

  app.get("/advertiser/campaigns/:id/recommendations", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id } = req.params as { id: string };
    if (!(await ownedCampaign(ctx, id, auth.advertiserId))) {
      return reply.code(404).send({ error: "not_found" });
    }
    const [totals] = await ctx.db
      .select({
        views: sql<number>`count(*)`,
        verified: sql<number>`count(*) filter (where ${impressions.earned})`,
        hovers: sql<number>`count(*) filter (where ${impressions.hoverIntentional})`,
      })
      .from(impressions)
      .where(eq(impressions.campaignId, id));
    const [clicks] = await ctx.db
      .select({ count: sql<number>`count(*)` })
      .from(clickEvents)
      .where(countedClicksFor(id));

    const views = Number(totals?.views ?? 0);
    const verified = Number(totals?.verified ?? 0);
    const hovers = Number(totals?.hovers ?? 0);
    const clickCount = Number(clicks?.count ?? 0);
    const completion = views > 0 ? verified / views : 0;
    const ctr = views > 0 ? clickCount / views : 0;
    const hoverRate = views > 0 ? hovers / views : 0;

    if (views < 50) {
      return {
        sampleSufficient: false,
        message: "Not enough data to make a recommendation yet.",
        recommendations: [] as CreativeRecommendation[],
      };
    }

    const recommendations: CreativeRecommendation[] = [];
    if (completion < 0.5) {
      recommendations.push({
        id: "low_completion",
        observation: `Only ${Math.round(completion * 100)}% of shown ads reached the verified view.`,
        recommendation: "Test a shorter, clearer opening line and a more obvious value statement.",
        explanation:
          "Low completion usually means the first line did not earn the remaining seconds; it is not evidence about the landing page.",
        confidence: views >= 200 ? "high" : "medium",
        metric: `completion ${Math.round(completion * 100)}% over ${views} views`,
      });
    }
    if (completion >= 0.7 && ctr < 0.01) {
      recommendations.push({
        id: "low_ctr",
        observation: `Completion is healthy at ${Math.round(completion * 100)}% but CTR is ${(ctr * 100).toFixed(2)}%.`,
        recommendation: "Test a more specific CTA label; keep the body unchanged.",
        explanation:
          "People are watching the ad but not choosing the next step, so the CTA is the first variable to test.",
        confidence: views >= 200 ? "high" : "medium",
        metric: `CTR ${(ctr * 100).toFixed(2)}% over ${views} views`,
      });
    }
    if (ctr >= 0.02 && completion < 0.5) {
      recommendations.push({
        id: "cta_mismatch",
        observation: `CTR is ${(ctr * 100).toFixed(2)}% while only ${Math.round(completion * 100)}% complete the view.`,
        recommendation: "Check that the destination matches the promise in the headline.",
        explanation:
          "A strong click rate with weak view completion can indicate the copy over-promises or the audience is not the intended one.",
        confidence: "low",
        metric: `completion ${Math.round(completion * 100)}%, CTR ${(ctr * 100).toFixed(2)}%`,
      });
    }
    if (hoverRate < 0.05) {
      recommendations.push({
        id: "low_attention",
        observation: `Only ${(hoverRate * 100).toFixed(1)}% of views drew an intentional hover.`,
        recommendation: "Test a more concrete benefit in the body line.",
        explanation:
          "Hover is a deliberate-attention signal. A low rate suggests the copy reads as generic even when it is completed.",
        confidence: "medium",
        metric: `hover rate ${(hoverRate * 100).toFixed(1)}% over ${views} views`,
      });
    }
    if (recommendations.length === 0) {
      recommendations.push({
        id: "healthy",
        observation: `Completion ${Math.round(completion * 100)}%, CTR ${(ctr * 100).toFixed(2)}%, hover rate ${(hoverRate * 100).toFixed(1)}%.`,
        recommendation: "Keep this creative running; test one new variant against it rather than replacing it.",
        explanation:
          "All observed signals are within a healthy range. A controlled variant is a better next step than an unmeasured rewrite.",
        confidence: views >= 200 ? "medium" : "low",
        metric: `${views} views`,
      });
    }
    return { sampleSufficient: true, recommendations };
  });

  app.get("/advertiser/campaigns/:id/experiment", async (req, reply) => {
    const auth = requireAdvertiser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.advertiserId) return;
    const { id } = req.params as { id: string };
    if (!(await ownedCampaign(ctx, id, auth.advertiserId))) {
      return reply.code(404).send({ error: "not_found" });
    }
    const [base] = await ctx.db
      .select({
        views: sql<number>`count(*)`,
        verified: sql<number>`count(*) filter (where ${impressions.earned})`,
      })
      .from(impressions)
      .where(and(eq(impressions.campaignId, id), sql`${impressions.variantId} is null`));
    const variantRows = await ctx.db
      .select()
      .from(campaignVariants)
      .where(eq(campaignVariants.campaignId, id));
    const variants = await Promise.all(
      variantRows.map(async (v) => {
        const [stats] = await ctx.db
          .select({
            views: sql<number>`count(*)`,
            verified: sql<number>`count(*) filter (where ${impressions.earned})`,
          })
          .from(impressions)
          .where(eq(impressions.variantId, v.id));
        return {
          id: v.id,
          label: v.label,
          views: Number(stats?.views ?? 0),
          verified: Number(stats?.verified ?? 0),
          rate: Number(stats?.views ?? 0) > 0 ? Number(stats?.verified ?? 0) / Number(stats?.views ?? 0) : 0,
        };
      }),
    );
    const baseRow = { views: Number(base?.views ?? 0), verified: Number(base?.verified ?? 0) };
    const candidates = [{ id: "base", label: "A", ...baseRow, rate: baseRow.views > 0 ? baseRow.verified / baseRow.views : 0 }, ...variants];
    const sorted = [...candidates].sort((a, b) => b.rate - a.rate);
    const top = sorted[0];
    const second = sorted[1];
    const comparison =
      top && second ? compareProportions(top, second) : { sufficient: false, z: null, confidence: 0, winner: null };
    return {
      variants: candidates,
      comparison,
      message: !comparison.sufficient
        ? "Not enough data to determine a winning creative."
        : comparison.winner
          ? `Variant ${comparison.winner === "a" ? top?.label : second?.label} is ahead with ${(comparison.confidence * 100).toFixed(0)}% confidence.`
          : "The leading difference is not yet conclusive.",
    };
  });
}
