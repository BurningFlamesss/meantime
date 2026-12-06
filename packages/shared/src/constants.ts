/** Monetary amounts are stored as micro-dollars: $1.00 = 1_000_000. */
export const MICRO_DOLLARS_PER_USD = 1_000_000;

export const REVENUE_SHARE = {
  USER_BPS: 5_500,
  PLATFORM_BPS: 4_500,
} as const;

export const PAYOUT_THRESHOLD_MICRO = 5_000_000; // $5.00 in micro-dollars
export const SOCIAL_TASK_REWARD_USD = 100_000; // $0.10
// Welcome bonus, referral tiers and milestone margins live in economics.ts.
export const MAX_CAMPAIGN_VARIANTS = 3;

/**
 * Accepted task-proof image content types. The single source for both the
 * presign validation and the submit-time HeadObject check, so a client can
 * never mint a presigned URL for an object type review would later reject.
 */
export const PROOF_CONTENT_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

/**
 * Default cumulative active-viewport time for a paid impression. Each campaign
 * may set its own (CAMPAIGN_DURATION); resolve it with requiredViewSec.
 */
export const MIN_VIEWABLE_MS = 5_000;

export const CAMPAIGN_DURATION = {
  MIN_SEC: 2,
  MAX_SEC: 15,
  DEFAULT_SEC: 5,
  /**
   * Minimum bid per second of required view time (micro-dollars).
   * $0.0002/s = $0.001 per 5 s view, i.e. a $1.00 CPM floor. Bids are quoted
   * per 1,000 verified views in the studio; the ledger still settles per view.
   */
  MIN_CPI_MICRO_PER_SEC: 200,
} as const;

/** Studio bid presets, in micro-dollars per 1,000 verified views (CPM). */
export const BID_PRESETS_CPM_MICRO = [2_000_000, 2_500_000, 5_000_000] as const;
/** Upper end of the studio bid slider (CPM, micro-dollars). The API caps cpiMicro separately. */
export const BID_SLIDER_MAX_CPM_MICRO = 20_000_000;

/**
 * The view time an ad requires, in whole seconds. Ads from an older API (or
 * an older cache entry) may lack `durationSec`; they fall back to the
 * campaign default, and anything out of range is clamped like the bid floor.
 */
export function requiredViewSec(durationSec: number | null | undefined): number {
  if (typeof durationSec !== "number" || !Number.isFinite(durationSec)) {
    return CAMPAIGN_DURATION.DEFAULT_SEC;
  }
  return Math.max(CAMPAIGN_DURATION.MIN_SEC, Math.min(CAMPAIGN_DURATION.MAX_SEC, Math.round(durationSec)));
}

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

/**
 * Advertiser logos travel inline as small data URLs (no object storage): a
 * cross-origin image URL can be blocked by the host AI page's CSP, and a
 * 128px square WebP is a few KB. The studio resizes before upload; the API
 * re-checks type, size and magic bytes. SVG is never accepted (script risk).
 */
export const AD_LOGO = {
  MAX_BYTES: 24_576,
  /** base64 inflates by 4/3, plus the `data:image/webp;base64,` prefix. */
  MAX_DATA_URL_CHARS: 32_800,
  SIZE_PX: 128,
  TYPES: ["image/png", "image/jpeg", "image/webp"],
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
 * Advertiser prepaid funding. Spend draws down the `advertiser:{id}` ledger
 * balance; a campaign serves only while that balance covers its in-flight
 * leases. Card top-ups go through Stripe Checkout and are credited by the
 * signed webhook; every other rail is credited by an admin when the money
 * arrives.
 */
export const FUNDING = {
  MIN_DEPOSIT_MICRO: 10_000_000, // $10
  MAX_DEPOSIT_MICRO: 100_000_000_000, // $100,000 per request
  /** Open (pending) requests an advertiser may hold at once. */
  MAX_PENDING: 5,
  /** Rails an admin confirms by hand (`POST /advertiser/funds`). */
  METHODS: ["bank_transfer", "wire", "nepal_qr", "other"] as const,
  /** Stripe charges whole cents. */
  STRIPE_STEP_MICRO: 10_000,
  /** Stripe Checkout sessions expire after this; Stripe's floor is 30 minutes. */
  STRIPE_SESSION_TTL_SEC: 60 * 60,
  /** Nepal QR rail: the amount is shown and charged in rupees. */
  NEPAL_CURRENCY: "NPR",
} as const;

export type ManualFundMethod = (typeof FUNDING.METHODS)[number];
export type FundMethod = ManualFundMethod | "card" | "stripe";

/**
 * NPR due for a USD top-up, in paisa, rounded up to a whole rupee so the
 * platform never receives less than it credits. `paisaPerUsd` is the
 * operator's rate (135.50 NPR/USD = 13_550).
 */
export function nprMinorForUsdMicro(amountMicro: number | bigint, paisaPerUsd: number): bigint {
  const micro = BigInt(amountMicro);
  const rate = BigInt(Math.trunc(paisaPerUsd));
  if (micro <= 0n || rate <= 0n) return 0n;
  const paisa = (micro * rate + 999_999n) / 1_000_000n;
  return ((paisa + 99n) / 100n) * 100n;
}

/** Surcharge for a card top-up, in micro-dollars, rounded up to a cent. */
export function cardSurchargeMicro(amountMicro: number, feeBps: number, feeFixedCents: number): number {
  if (feeBps <= 0 && feeFixedCents <= 0) return 0;
  const cents = Math.ceil((amountMicro * Math.max(0, feeBps)) / 10_000 / 10_000) + Math.max(0, feeFixedCents);
  return cents * 10_000;
}

/**
 * Member payout rails. eSewa and Khalti pay out to a Nepali mobile wallet,
 * sent in NPR by an admin.
 */
export const PAYOUT_METHODS = ["paypal", "stripe_connect", "wise", "usdc", "usdt", "esewa", "khalti"] as const;
export const NEPAL_WALLET_METHODS = ["esewa", "khalti"] as const;

export function isNepalWalletMethod(method: string): method is (typeof NEPAL_WALLET_METHODS)[number] {
  return (NEPAL_WALLET_METHODS as readonly string[]).includes(method);
}

/**
 * eSewa and Khalti wallet ids are Nepali mobile numbers (98/97/96 + 8 digits).
 * Returns the bare 10 digits, or null. Accepts spaces, dashes and a +977 prefix.
 */
export function normalizeNepalWalletId(raw: string): string | null {
  let digits = raw.replace(/[\s\-().]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (digits.length === 13 && digits.startsWith("977")) digits = digits.slice(3);
  return /^9[678]\d{8}$/.test(digits) ? digits : null;
}

/**
 * In-app notifications replace status emails. Email stays for verification
 * and password reset only, so routine updates cost nothing to send.
 */
export const NOTIFICATIONS = {
  KINDS: [
    "funds_credited",
    "funds_not_received",
    "campaign_approved",
    "campaign_live",
    "campaign_rejected",
    "payout_approved",
    "payout_paid",
    "payout_rejected",
    "task_approved",
    "task_rejected",
    "reward_approved",
    "reward_shipped",
    "reward_declined",
  ] as const,
  /** Newest notifications returned per list call. */
  PAGE_SIZE: 30,
} as const;
export type NotificationKind = (typeof NOTIFICATIONS.KINDS)[number];

/**
 * Merch shipping. Addresses are sealed with AES-256-GCM at rest and purged
 * once the claim is fulfilled or rejected; the queue only shows the country.
 */
export const SHIPPING = {
  /** How long the admin console keeps a revealed address on screen. */
  REVEAL_SECONDS: 60,
} as const;
