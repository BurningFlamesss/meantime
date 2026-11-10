import { sql } from "drizzle-orm";
import { loadEnv } from "../env.js";
import {
  createDb,
  advertisers,
  campaigns,
  insights,
  rewardMilestones,
} from "@meantime/shared/db";
import argon2 from "argon2";

const EDITORIAL_INSIGHTS = [
  {
    title: "Why do AI models hallucinate?",
    introduction:
      "Language models predict plausible next tokens; they do not look facts up unless a tool gives them one. That difference explains most confident-sounding errors.",
    content:
      "A language model is trained to continue text, not to maintain a verified database. When a question requires a fact it did not memorise cleanly, the model can produce a fluent continuation that fits the pattern without being true. Retrieval, citations, and tool use reduce this risk because they put checked text in the context window. Treat an uncited factual claim as a draft, not a source, and ask for the underlying reference when the answer matters.",
    categoryId: "tech.ai",
    estimatedReadSeconds: 60,
    sourceAttribution:
      "MeanTime editorial, summarising the standard next-token-prediction explanation used in AI safety and evaluation literature.",
    authorAttribution: "MeanTime editorial",
  },
  {
    title: "What a password manager actually protects",
    introduction:
      "A password manager protects you from reuse and phishing more than from a determined attacker with your unlocked device.",
    content:
      "Reusing a password turns one breached site into many compromised accounts. A manager generates a unique secret per site, so a breach stays contained. It also binds credentials to an origin, which makes a lookalike login page much less likely to receive the real password. The remaining risks are local: an unlocked machine, a malicious browser extension, or a compromised manager itself. Use a strong device passcode, keep the manager updated, and enable two-factor authentication on the accounts that support it.",
    categoryId: "tech.security",
    estimatedReadSeconds: 60,
    sourceAttribution:
      "MeanTime editorial, based on public guidance from CISA and the UK NCSC on password managers and credential reuse.",
    authorAttribution: "MeanTime editorial",
  },
  {
    title: "Why rockets stage",
    introduction:
      "Most of a rocket's mass at launch is propellant. Dropping empty tanks and engines is a mass-saving trick, not a stylistic choice.",
    content:
      "The Tsiolkovsky rocket equation shows that velocity change depends on the ratio of initial to final mass. Carrying an empty first stage all the way to orbit would waste energy accelerating structure that no longer helps. Staging lets each engine operate closer to its optimal altitude and sheds dead mass as soon as it is empty. Reusability changes the economics but not the physics: a booster still separates, returns, and is inspected before it flies again.",
    categoryId: "science.space",
    estimatedReadSeconds: 75,
    sourceAttribution:
      "MeanTime editorial, using the standard Tsiolkovsky rocket equation and public launch-system documentation.",
    authorAttribution: "MeanTime editorial",
  },
  {
    title: "The smallest useful unit of a startup",
    introduction:
      "Before a product, a startup needs one repeated behaviour: someone with a problem returns to the solution without being reminded.",
    content:
      "A landing page and a launch are not evidence of product-market fit. The useful signal is retention: a specific group of users comes back, repeatedly, and would be disappointed if the product disappeared. That is why early teams should instrument one core action and talk to the people who repeat it. Revenue matters, but a paid pilot can hide weak retention. Measure the repeated behaviour first, then decide whether to widen the audience or change the solution.",
    categoryId: "business.startups",
    estimatedReadSeconds: 60,
    sourceAttribution:
      "MeanTime editorial, drawing on the retention-first framing common in early-stage product practice.",
    authorAttribution: "MeanTime editorial",
  },
  {
    title: "How to read a historical primary source",
    introduction:
      "A primary source is evidence of what someone wrote or did, not a direct window onto what happened.",
    content:
      "Start with the author: who were they, what did they have access to, and who was the audience? Then separate what the source claims from what it assumes. A letter can reveal both an event and the writer's incentive to describe it a certain way. Compare independent sources and look for the same detail appearing without a shared origin. The goal is not to find a neutral document; it is to understand the perspective each document carries and to reason from more than one of them.",
    categoryId: "education.history",
    estimatedReadSeconds: 75,
    sourceAttribution:
      "MeanTime editorial, based on standard source-criticism guidance used in history education.",
    authorAttribution: "MeanTime editorial",
  },
] as const;

async function main(): Promise<void> {
  const env = loadEnv();
  const db = createDb(env.DATABASE_URL);

  const passwordHash = await argon2.hash("demo-advertiser-pass-123");
  const [adv] = await db
    .insert(advertisers)
    .values({
      email: "demo@advertiser.test",
      passwordHash,
      companyName: "Demo Tools Co.",
      balanceMicro: 50_000_000n,
    })
    .onConflictDoNothing()
    .returning();

  if (adv) {
    await db.insert(campaigns).values([
      {
        advertiserId: adv.id,
        name: "DevTools Pro — wait-time launch",
        status: "active",
        headline: "Ship faster with DevTools Pro",
        bodyText: "A debugger that understands async stacks. Free for 14 days while you wait on AI.",
        ctaText: "Try free",
        targetUrl: "https://example.com/devtools",
        dailyBudgetMicro: 5_000_000n,
        cpiMicro: 20_000n,
        targetPlatforms: ["openai", "gemini", "claude", "grok", "deepseek"],
        maxPerDayPerUser: 3,
        cooldownSec: 1800,
      },
      {
        advertiserId: adv.id,
        name: "PromptKit — library",
        status: "active",
        headline: "Stop rewriting the same prompt",
        bodyText: "PromptKit saves your best prompts as reusable snippets. Built for power users.",
        ctaText: "Learn more",
        targetUrl: "https://example.com/promptkit",
        dailyBudgetMicro: 3_000_000n,
        cpiMicro: 15_000n,
        targetPlatforms: ["openai", "gemini", "claude", "grok", "deepseek"],
        maxPerDayPerUser: 2,
        cooldownSec: 3600,
      },
    ]);
  }

  const [insightCount] = await db.select({ count: sql<number>`count(*)` }).from(insights);
  if (Number(insightCount?.count ?? 0) === 0) {
    await db.insert(insights).values(
      EDITORIAL_INSIGHTS.map((item) => ({
        ...item,
        sourceType: "editorial" as const,
        editorialStatus: "published" as const,
        publishedAt: new Date(),
        lastReviewedAt: new Date(),
      })),
    );
  }

  // Physical rewards stay paused until fulfillment and unit economics are
  // verified. Operators can activate them through the admin endpoint.
  await db
    .insert(rewardMilestones)
    .values([
      {
        name: "Sticker pack",
        requiredVerifiedViews: 100,
        rewardType: "physical",
        rewardDescription: "MeanTime sticker pack",
        estimatedCostMicro: 3_000_000n,
        status: "paused",
      },
      {
        name: "T-shirt",
        requiredVerifiedViews: 500,
        rewardType: "physical",
        rewardDescription: "MeanTime T-shirt",
        estimatedCostMicro: 18_000_000n,
        status: "paused",
      },
      {
        name: "Hoodie",
        requiredVerifiedViews: 1_000,
        rewardType: "physical",
        rewardDescription: "MeanTime hoodie",
        estimatedCostMicro: 42_000_000n,
        status: "paused",
      },
    ])
    .onConflictDoNothing();

  console.log("Seed complete (demo advertiser/campaigns, editorial insights, reward milestones).");
  process.exit(0);
}

void main();
