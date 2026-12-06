import { INTEREST_CATEGORIES, type ExperienceInsight } from "@meantime/shared";
import type { insights } from "@meantime/shared/db";

const INSIGHT_VISUAL: Record<string, ExperienceInsight["visual"]> = {
  "tech.ai": "ai",
  "tech.programming": "systems",
  "tech.devtools": "systems",
  "tech.cloud": "systems",
  "tech.oss": "systems",
  "tech.hardware": "hardware",
  "science.math": "math",
  "business.startups": "startup",
  "business.entrepreneurship": "startup",
};

export function topicLabel(categoryId: string): string {
  return INTEREST_CATEGORIES.find((c) => c.id === categoryId)?.label ?? categoryId;
}

export function visualFor(categoryId: string): ExperienceInsight["visual"] {
  return INSIGHT_VISUAL[categoryId] ?? "decode";
}

/** One published insight row as the web client renders it. */
export function toExperienceInsight(
  row: typeof insights.$inferSelect,
  likes: number,
): ExperienceInsight {
  return {
    id: row.id,
    title: row.title,
    introduction: row.introduction,
    body: row.content,
    topicId: row.categoryId,
    topic: topicLabel(row.categoryId),
    author: row.authorAttribution ?? "MeanTime editorial",
    source: row.sourceAttribution,
    ctaLabel: row.ctaLabel,
    seconds: row.estimatedReadSeconds,
    sourceType: row.sourceType,
    likes,
    visual: visualFor(row.categoryId),
  };
}
