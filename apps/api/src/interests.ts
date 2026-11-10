import { and, eq, gte, sql } from "drizzle-orm";
import { userInterests, type Db } from "@meantime/shared/db";
import { INTEREST_IDS } from "@meantime/shared";

/**
 * Explainable interest inference. Only interactions that happen inside
 * MeanTime are inputs: an insight delivery, a completed read, and a CTA click.
 * Prompt text, AI conversations, browser history, and unrelated pages are never
 * available to this function.
 */

export interface InterestInteraction {
  categoryId: string;
  interactionType: string;
  occurredAt: Date;
}

const WEIGHTS: Record<string, number> = {
  insight_delivered: 1,
  insight_read: 1.5,
  insight_cta_click: 2.5,
  interest_dismissed: -2,
};

/** Half-life of an interaction, in days. */
const DECAY_DAYS = 30;
/** A single interaction can never reach this on its own. */
const STRONG_INTEREST_SCORE = 4;

export interface InferredInterest {
  categoryId: string;
  confidence: number;
  score: number;
}

/**
 * Confidence is a 0–100 integer. A single CTA click (2.5) maps to 38 and stays
 * below the 60 threshold used for targeting; two meaningful interactions are
 * required before an inferred interest can influence delivery.
 */
export function inferInterests(
  interactions: InterestInteraction[],
  now = Date.now(),
): InferredInterest[] {
  const scores = new Map<string, number>();
  for (const item of interactions) {
    if (!INTEREST_IDS.includes(item.categoryId as (typeof INTEREST_IDS)[number])) continue;
    const weight = WEIGHTS[item.interactionType] ?? 0;
    if (weight === 0) continue;
    const ageDays = Math.max(0, (now - item.occurredAt.getTime()) / 86_400_000);
    const decay = Math.exp(-ageDays / DECAY_DAYS);
    scores.set(item.categoryId, (scores.get(item.categoryId) ?? 0) + weight * decay);
  }

  return [...scores.entries()]
    .map(([categoryId, score]) => ({
      categoryId,
      score,
      confidence: Math.min(100, Math.round(score * 15)),
    }))
    .filter((row) => row.score >= STRONG_INTEREST_SCORE)
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 20);
}

/** Categories a campaign may use for server-side eligibility matching. */
export function targetingInterestIds(
  declared: string[],
  discovered: { categoryId: string; confidence: number }[],
): Set<string> {
  return new Set([
    ...declared,
    ...discovered.filter((d) => d.confidence >= 60).map((d) => d.categoryId),
  ]);
}

export async function loadTargetingInterests(db: Db, userId: string): Promise<Set<string>> {
  const rows = await db
    .select({
      categoryId: userInterests.categoryId,
      interestType: userInterests.interestType,
      confidence: userInterests.confidence,
    })
    .from(userInterests)
    .where(and(eq(userInterests.userId, userId), sql`${userInterests.dismissedAt} is null`));
  return targetingInterestIds(
    rows.filter((r) => r.interestType === "declared").map((r) => r.categoryId),
    rows
      .filter((r) => r.interestType === "discovered")
      .map((r) => ({ categoryId: r.categoryId, confidence: r.confidence })),
  );
}

/**
 * Recompute discovered interests from the last 90 days. Dismissed categories
 * stay dismissed: a user's explicit "not interested" always wins.
 */
export async function refreshDiscoveredInterests(db: Db, userId: string): Promise<void> {
  const since = new Date(Date.now() - 90 * 86_400_000);
  const rows = await db
    .select({
      categoryId: sql<string>`category_id`,
      interactionType: sql<string>`interaction_type`,
      occurredAt: sql<Date>`occurred_at`,
    })
    .from(sql`interest_interactions`)
    .where(sql`user_id = ${userId} and occurred_at >= ${since}`);

  const inferred = inferInterests(
    rows.map((r) => ({
      categoryId: r.categoryId,
      interactionType: r.interactionType,
      occurredAt: new Date(r.occurredAt),
    })),
  );

  const existing = await db
    .select({
      categoryId: userInterests.categoryId,
      dismissedAt: userInterests.dismissedAt,
    })
    .from(userInterests)
    .where(and(eq(userInterests.userId, userId), eq(userInterests.interestType, "discovered")));
  const dismissed = new Set(
    existing.filter((row) => row.dismissedAt !== null).map((row) => row.categoryId),
  );

  for (const item of inferred) {
    if (dismissed.has(item.categoryId)) continue;
    await db
      .insert(userInterests)
      .values({
        userId,
        categoryId: item.categoryId,
        interestType: "discovered",
        confidence: item.confidence,
        source: "insight_engagement",
      })
      .onConflictDoUpdate({
        target: [userInterests.userId, userInterests.categoryId, userInterests.interestType],
        set: { confidence: item.confidence, updatedAt: new Date() },
      });
  }
}
