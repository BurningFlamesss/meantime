import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type {
  PublicInsightsResponse,
  PublicRewardMilestone,
  PublicRewardsResponse,
} from "@meantime/shared";
import { insightReactions, insights, rewardMilestones } from "@meantime/shared/db";
import type { AppContext } from "../context.js";
import { rateLimit } from "../rate-limit.js";
import { toExperienceInsight } from "../insight-view.js";

/**
 * Read-only catalogue for signed-out visitors: the published insight library
 * and the reward path. Nothing here reads or returns user data, and the rate
 * limit is an in-memory window keyed by request address — the address is
 * never stored.
 */
const PUBLIC_READ_LIMIT = 120;
const PUBLIC_READ_WINDOW_MS = 60_000;

export async function publicRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get("/public/insights", async (req, reply) => {
    if (!(await rateLimit(req, reply, "public_read", PUBLIC_READ_LIMIT, PUBLIC_READ_WINDOW_MS))) return;
    const rows = await ctx.db
      .select()
      .from(insights)
      .where(eq(insights.editorialStatus, "published"))
      .orderBy(desc(insights.publishedAt))
      .limit(60);
    const ids = rows.map((r) => r.id);
    const counts =
      ids.length === 0
        ? []
        : await ctx.db
            .select({ insightId: insightReactions.insightId, count: sql<number>`count(*)` })
            .from(insightReactions)
            .where(
              and(eq(insightReactions.kind, "upvote"), inArray(insightReactions.insightId, ids)),
            )
            .groupBy(insightReactions.insightId);
    const likes = new Map(counts.map((c) => [c.insightId, Number(c.count)]));
    reply.header("cache-control", "public, max-age=60");
    const body: PublicInsightsResponse = {
      insights: rows.map((row) => toExperienceInsight(row, likes.get(row.id) ?? 0)),
    };
    return body;
  });

  app.get("/public/rewards", async (req, reply) => {
    if (!(await rateLimit(req, reply, "public_read", PUBLIC_READ_LIMIT, PUBLIC_READ_WINDOW_MS))) return;
    const rows = await ctx.db
      .select({
        id: rewardMilestones.id,
        name: rewardMilestones.name,
        requiredEarningsMicro: rewardMilestones.requiredEarningsMicro,
        rewardType: rewardMilestones.rewardType,
        rewardDescription: rewardMilestones.rewardDescription,
        status: rewardMilestones.status,
      })
      .from(rewardMilestones)
      .where(ne(rewardMilestones.status, "retired"))
      .orderBy(asc(rewardMilestones.requiredEarningsMicro), asc(rewardMilestones.name));
    const milestones: PublicRewardMilestone[] = [];
    for (const row of rows) {
      // A row without an earnings threshold is not claimable; keep it off the teaser.
      if (row.status === "retired" || row.requiredEarningsMicro <= 0n) continue;
      milestones.push({ ...row, requiredEarningsMicro: Number(row.requiredEarningsMicro), status: row.status });
    }
    reply.header("cache-control", "public, max-age=60");
    const body: PublicRewardsResponse = { milestones };
    return body;
  });
}
