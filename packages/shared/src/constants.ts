/** Monetary amounts are stored as micro-dollars: $1.00 = 1_000_000. */
export const MICRO_DOLLARS_PER_USD = 1_000_000;

export const REVENUE_SHARE = {
  USER_BPS: 5_500,
  PLATFORM_BPS: 4_500,
} as const;

export const PAYOUT_THRESHOLD_USD = 5_000_000; // $5.00 in micro-dollars
export const WELCOME_BONUS_USD = 1_000_000; // $1.00
export const SOCIAL_TASK_REWARD_USD = 100_000; // $0.10

/**
 * Referral program. The bonus vests only after the referred user earns
 * REFERRAL_QUALIFY_EARNINGS_USD in *verified* ad views — an account that
 * signs up and never really uses the product pays nothing, which kills
 * bonus-farming economics.
 */
export const REFERRAL_BONUS_USD = 500_000; // $0.50 to the referrer
export const REFERRAL_QUALIFY_EARNINGS_USD = 1_000_000; // $1.00 verified
export const MAX_CAMPAIGN_VARIANTS = 3;

/**
 * Accepted task-proof image content types. The single source for both the
 * presign validation and the submit-time HeadObject check, so a client can
 * never mint a presigned URL for an object type review would later reject.
 */
export const PROOF_CONTENT_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

/** Cumulative active-viewport time required for an impression to be paid. Default 5s. */
export const MIN_VIEWABLE_MS = 5_000;

export const CAMPAIGN_DURATION = {
  MIN_SEC: 2,
  MAX_SEC: 15,
  DEFAULT_SEC: 5,
  /** Minimum bid per second of required view time (micro-dollars). $0.002/s = $0.010 for 5s. */
  MIN_CPI_MICRO_PER_SEC: 2_000,
} as const;

export function minCpiForDuration(durationSec: number): number {
  const clamped = Math.max(CAMPAIGN_DURATION.MIN_SEC, Math.min(CAMPAIGN_DURATION.MAX_SEC, durationSec));
  return clamped * CAMPAIGN_DURATION.MIN_CPI_MICRO_PER_SEC;
}
/** Fraction of the ad element that must be visible to accrue time. */
export const VIEWABILITY_THRESHOLD = 0.75;
/** A hover only counts as intentional after this much continuous hover time. */
export const HOVER_INTENT_MIN_MS = 500;
/**
 * Hard cap on how long a completed/streaming ad is held open while the pointer
 * rests on it. The user asked the ad not to vanish under their cursor; this
 * bounds that courtesy so a parked pointer cannot pin a lease forever.
 */
export const HOVER_HOLD_MAX_MS = 60_000;

/** Human labels for the two ad slots, shared by popup and docs. */
export const PLACEMENT_LABELS = {
  thinking_indicator: "In the thinking bubble",
  above_composer: "Above prompt box",
} as const;

/** Laya auto-moderation score bands (0–100). */
export const LAYA = {
  AUTO_APPROVE: 85,
  AUTO_REJECT: 40,
  /** Social tasks auto-approve only above this stricter band. */
  TASK_AUTO_APPROVE: 90,
} as const;

/** Geo targeting is expressed as coarse clusters, never raw location. */
export const GEO_CLUSTER_UNKNOWN = "XX-UNKNOWN";

export const EXTENSION_CACHE = {
  MAX_CACHED_ADS: 25,
  LOW_WATER_MARK: 5,
  PREFETCH_BATCH_SIZE: 15,
} as const;

export const TELEMETRY = {
  FLUSH_INTERVAL_MINUTES: 15,
  FLUSH_QUEUE_SIZE: 15,
  MAX_EVENTS_PER_BATCH: 50,
  /** Compression stats (algorithms can also declare their own ranges). */
  DEFLATE_FORMAT: "deflate",
} as const;

/** Pacing tiers for Layer-4 velocity dampening. */
export const PACING = {
  WINDOW_SECONDS: 3_600,
  TIER1_MAX_PER_HOUR: 12,
  TIER2_MAX_PER_HOUR: 25,
  /** In tier 2, one ad is shown every N prompts. */
  TIER2_PROMPT_DIVISOR: 3,
} as const;

/** Layer-3 cadence analysis thresholds. */
export const CADENCE = {
  /** Minimum prompts in a sliding window before CV is evaluated. */
  MIN_SAMPLE: 15,
  /** Batches with coefficient of variation below this are flagged. */
  CV_FLAG_THRESHOLD: 0.08,
  /** Humans typically sit well above this; informational. */
  CV_HUMAN_TYPICAL: 0.35,
  /** Impressions with viewable-ms in [5001, 5015]... */
  CLUSTER_MIN_MS: 5_001,
  CLUSTER_MAX_MS: 5_015,
  /** ...across this many consecutive impressions triggers a flag. */
  CLUSTER_STREAK: 50,
} as const;

/** Layer-5 composite trust score bands. */
export const TRUST = {
  AUTO_APPROVE: 80,
  MANUAL_REVIEW: 50,
} as const;

export const AD_COPY_LIMITS = {
  HEADLINE_MAX: 70,
  BODY_MAX: 140,
  CTA_MAX: 24,
} as const;

export const LEASE = {
  TTL_SECONDS: 43_200, // 12 hours
  CLOCK_SKEW_SECONDS: 120,
} as const;

export const SNOOZE_OPTIONS_MINUTES = [10, 15, 60] as const;

export const PLATFORM_IDS = [
  "openai",
  "gemini",
  "grok",
  "claude",
  "deepseek",
] as const;

export type PlatformId = (typeof PLATFORM_IDS)[number];

/**
 * Rotation during a long generation. Rotation is a *replacement*, never a
 * stack: the current ad must be settled and destroyed before the next lease is
 * mounted. The interval is measured from the previous mount and only applies
 * after that ad has been paid, so a rotation never discards a partial view.
 */
export const ROTATION = {
  MIN_SESSION_AGE_MS: 15_000,
  INTERVAL_MS: 15_000,
  MAX_ROTATIONS: 3,
  MAX_SESSION_MS: 180_000,
} as const;

/** Number of approved insights offered in a user's daily queue. */
export const INSIGHT = {
  DAILY_QUEUE: 5,
  MAX_TOPICS: 32,
  MAX_CONTENT_CHARS: 4_000,
} as const;

/**
 * Centrally managed interest taxonomy. IDs are stable; labels are display
 * only. Advertisers target IDs, never individual users.
 */
export const INTEREST_CATEGORIES = [
  { id: "tech.ai", label: "AI / ML", group: "Technology" },
  { id: "tech.programming", label: "Programming", group: "Technology" },
  { id: "tech.devtools", label: "Developer tools", group: "Technology" },
  { id: "tech.security", label: "Cybersecurity", group: "Technology" },
  { id: "tech.cloud", label: "Cloud infrastructure", group: "Technology" },
  { id: "tech.oss", label: "Open source", group: "Technology" },
  { id: "tech.hardware", label: "Hardware", group: "Technology" },
  { id: "science.physics", label: "Physics", group: "Science" },
  { id: "science.math", label: "Mathematics", group: "Science" },
  { id: "science.biology", label: "Biology", group: "Science" },
  { id: "science.space", label: "Space", group: "Science" },
  { id: "science.robotics", label: "Robotics", group: "Science" },
  { id: "sports.cricket", label: "Cricket", group: "Sports" },
  { id: "sports.football", label: "Football", group: "Sports" },
  { id: "sports.basketball", label: "Basketball", group: "Sports" },
  { id: "sports.tennis", label: "Tennis", group: "Sports" },
  { id: "business.entrepreneurship", label: "Entrepreneurship", group: "Business" },
  { id: "business.startups", label: "Startups", group: "Business" },
  { id: "business.finance", label: "Finance", group: "Business" },
  { id: "business.marketing", label: "Marketing", group: "Business" },
  { id: "education.cs", label: "Computer science", group: "Education" },
  { id: "education.engineering", label: "Engineering", group: "Education" },
  { id: "education.history", label: "History", group: "Education" },
  { id: "education.languages", label: "Languages", group: "Education" },
] as const;

export const INTEREST_IDS = INTEREST_CATEGORIES.map((c) => c.id);
export type InterestId = (typeof INTEREST_CATEGORIES)[number]["id"];

/**
 * Reward programme. Physical milestones stay `paused` until fulfillment and
 * unit economics are verified; the flow exists so progress and claims are
 * never blocked on a schema change later.
 */
export const REWARD = {
  BONUS_RATE_BPS: 500,
  BONUS_EARNINGS_CAP_MICRO: 30_000_000,
  BONUS_CAP_MICRO: 1_500_000,
} as const;

/** Operating-cost reserve subtracted from platform margin before referral funding. */
export const REFERRAL_COST_RESERVE_MICRO = 0;
