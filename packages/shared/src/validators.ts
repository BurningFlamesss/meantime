import { z } from "zod";
import {
  AD_COPY_LIMITS,
  AD_LOGO,
  CAMPAIGN_DURATION,
  FUNDING,
  INSIGHT,
  INTEREST_IDS,
  MAX_CAMPAIGN_VARIANTS,
  PAYOUT_METHODS,
  PLATFORM_IDS,
  PROOF_CONTENT_TYPES,
  TELEMETRY,
} from "./constants.js";

export const platformIdSchema = z.enum(PLATFORM_IDS);

export const pohiSignalsSchema = z.object({
  inputInteractionScore: z.number().min(0).max(1),
  keystrokeCount: z.number().int().min(0).max(10_000),
  trustedPasteSeen: z.boolean(),
  aiMutationVerified: z.boolean(),
});

export const impressionEventSchema = z.object({
  impressionId: z.string().uuid(),
  leaseToken: z.string().min(16).max(2048),
  waitingSessionId: z.string().uuid().optional(),
  rotationIndex: z.number().int().min(0).max(10).optional(),
  platform: z.string().min(1).max(32),
  placement: z.enum(["thinking_indicator", "above_composer"]),
  displayMode: z.enum(["wait_time_only", "persist_until_5s"]),
  submittedAt: z.number().int().positive(),
  aiWaitDurationMs: z.number().min(0).max(600_000),
  cumulativeVisibleMs: z.number().min(0).max(600_000),
  hoverMs: z.number().min(0).max(600_000).default(0),
  hoverIntentional: z.boolean().default(false),
  closedReason: z.enum([
    "stream_started",
    "earned",
    "dismissed",
    "snoozed",
    "navigated",
    "superseded",
  ]),
  earned: z.boolean(),
  durationSec: z.number().int().min(CAMPAIGN_DURATION.MIN_SEC).max(CAMPAIGN_DURATION.MAX_SEC).optional(),
  pohi: pohiSignalsSchema,
  promptsLastHour: z.number().int().min(0).max(100_000),
});

export const telemetryBatchSchema = z.object({
  batchId: z.string().uuid(),
  deviceId: z.string().min(8).max(128),
  extensionVersion: z.string().max(32),
  sentAt: z.number().int().positive(),
  events: z.array(impressionEventSchema).min(1).max(TELEMETRY.MAX_EVENTS_PER_BATCH),
});

export const prefetchRequestSchema = z.object({
  deviceId: z.string().min(8).max(128),
  count: z.number().int().min(1).max(25),
  platforms: z.array(z.string().max(32)).max(8).default([]),
  maxDurationSec: z.number().int().min(CAMPAIGN_DURATION.MIN_SEC).max(CAMPAIGN_DURATION.MAX_SEC).optional(),
  /** Campaigns the client already holds, so a batch never wastes leases on duplicates. */
  excludeCampaignIds: z.array(z.string().uuid()).max(50).default([]),
});

export const validateLeasesRequestSchema = z.object({
  leaseIds: z.array(z.string().uuid()).min(1).max(100),
});

/**
 * Ads and task proofs must point at a normal web page. Zod's `.url()` accepts
 * any scheme (`javascript:`, `data:`, `file:`), which would let a campaign send
 * the extension or a reviewer somewhere dangerous, so the scheme is pinned.
 */
export const httpUrlSchema = z
  .string()
  .max(512)
  .url()
  .refine((value) => /^https?:\/\//i.test(value), { message: "must_be_http_url" });

export const taskUrlSchema = z
  .string()
  .max(1024)
  .url()
  .refine((value) => /^https?:\/\//i.test(value), { message: "must_be_http_url" });

const LOGO_DATA_URL_RE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

function decodeBase64Head(base64: string, bytes: number): number[] | null {
  try {
    // 16 base64 chars decode to 12 bytes: enough for every signature below.
    const head = atob(base64.slice(0, Math.ceil(bytes / 3) * 4));
    return Array.from(head, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/**
 * Checks a logo data URL is what it claims: an allowed raster type, within
 * the size cap, whose leading bytes match the declared format. Returns the
 * declared type on success, null otherwise. Pure, so the API, the studio and
 * the unit suite share one rule.
 */
export function sniffLogoDataUrl(value: string): "image/png" | "image/jpeg" | "image/webp" | null {
  if (value.length > AD_LOGO.MAX_DATA_URL_CHARS) return null;
  const match = LOGO_DATA_URL_RE.exec(value);
  const type = match?.[1];
  const base64 = match?.[2];
  if (!type || !base64) return null;
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const decodedBytes = (base64.length / 4) * 3 - padding;
  if (base64.length % 4 !== 0 || decodedBytes > AD_LOGO.MAX_BYTES) return null;
  const head = decodeBase64Head(base64, 12);
  if (!head || head.length < 12) return null;
  const at = (index: number) => head[index] ?? -1;
  if (type === "image/png") {
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    return png.every((byte, index) => at(index) === byte) ? type : null;
  }
  if (type === "image/jpeg") {
    return at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff ? type : null;
  }
  // RIFF....WEBP
  const riff = at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46;
  const webp = at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50;
  return riff && webp ? "image/webp" : null;
}

export const adLogoSchema = z
  .string()
  .max(AD_LOGO.MAX_DATA_URL_CHARS)
  .refine((value) => sniffLogoDataUrl(value) !== null, { message: "invalid_logo" });

export const campaignInputSchema = z.object({
  name: z.string().min(2).max(80),
  headline: z.string().min(4).max(AD_COPY_LIMITS.HEADLINE_MAX),
  bodyText: z.string().min(10).max(AD_COPY_LIMITS.BODY_MAX),
  ctaText: z.string().min(2).max(AD_COPY_LIMITS.CTA_MAX),
  targetUrl: httpUrlSchema,
  /** Optional brand logo; null clears it. Shared by every A/B variant. */
  logoDataUrl: adLogoSchema.nullable().optional(),
  dailyBudgetMicro: z.number().int().positive().max(1_000_000_000_000),
  cpiMicro: z.number().int().positive().max(100_000_000),
  durationSec: z.number().int().min(CAMPAIGN_DURATION.MIN_SEC).max(CAMPAIGN_DURATION.MAX_SEC).default(CAMPAIGN_DURATION.DEFAULT_SEC),
  targetPlatforms: z.array(z.string().max(32)).min(1).max(8),
  targetGeoClusters: z.array(z.string().max(16)).max(32).default([]),
  targetInterestCategories: z.array(z.string().max(64)).max(32).default([]),
  objective: z.string().max(120).optional(),
  totalBudgetMicro: z.number().int().positive().max(1_000_000_000_000).optional(),
  startsAt: z.number().int().positive().optional(),
  endsAt: z.number().int().positive().optional(),
  maxPerDayPerUser: z.number().int().min(1).max(20).default(3),
  cooldownSec: z.number().int().min(0).max(86_400).default(1800),
});

/**
 * Copy for one extra A/B creative (B or C). Same limits as the base creative;
 * the campaign's budget, bid, link and logo are shared by every variant.
 */
export const campaignVariantCopySchema = z.object({
  headline: z.string().trim().min(4).max(AD_COPY_LIMITS.HEADLINE_MAX),
  description: z.string().trim().min(10).max(AD_COPY_LIMITS.BODY_MAX),
  cta: z.string().trim().min(2).max(AD_COPY_LIMITS.CTA_MAX),
});

/** Variants after the base creative: at most B and C (MAX_CAMPAIGN_VARIANTS total). */
export const campaignVariantsInputSchema = z.array(campaignVariantCopySchema).max(MAX_CAMPAIGN_VARIANTS - 1);

/**
 * PATCH /advertiser/campaigns/:id/settings. Spend settings only, so the change
 * applies without another review. `cpiMicro` is micro-dollars per verified
 * view, the same unit as create (a $2.50 CPM is 2_500). `totalBudgetMicro:
 * null` removes the lifetime cap; omitting a field keeps its current value.
 */
export const campaignSettingsUpdateSchema = z
  .object({
    cpiMicro: z.number().int().positive().max(100_000_000).optional(),
    dailyBudgetMicro: z.number().int().positive().max(1_000_000_000_000).optional(),
    totalBudgetMicro: z.number().int().positive().max(1_000_000_000_000).nullable().optional(),
  })
  .strict()
  .refine(
    (v) => v.cpiMicro !== undefined || v.dailyBudgetMicro !== undefined || v.totalBudgetMicro !== undefined,
    { message: "no_settings" },
  );
export type CampaignSettingsUpdate = z.infer<typeof campaignSettingsUpdateSchema>;

/**
 * A profile picture follows the ad-logo rules: a PNG, JPEG or WebP data URL of
 * at most 24 KB, checked by its magic bytes. SVG is never accepted.
 */
export const avatarSchema = z
  .string()
  .max(AD_LOGO.MAX_DATA_URL_CHARS)
  .refine((value) => sniffLogoDataUrl(value) !== null, { message: "invalid_avatar" });

/** `null` clears a field; an omitted field is left as it is. */
export const profileUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(60).nullable().optional(),
    avatar: avatarSchema.nullable().optional(),
  })
  .strict();

export const userSettingsUpdateSchema = z.object({
  maxAdDurationSec: z.number().int().min(CAMPAIGN_DURATION.MIN_SEC).max(CAMPAIGN_DURATION.MAX_SEC).optional(),
});

export const registerUserSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(10).max(128),
  displayName: z.string().min(1).max(60).optional(),
  referralCode: z.string().min(4).max(32).optional(),
  deviceId: z.string().min(8).max(128).optional(),
  fingerprintHash: z.string().min(8).max(128).optional(),
});

export const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
  deviceId: z.string().min(8).max(128).optional(),
  fingerprintHash: z.string().min(8).max(128).optional(),
});

/** A 6-digit authenticator code or a recovery code (`abcde-fghjk`). */
export const mfaCodeSchema = z.string().trim().min(6).max(32);

/** Second step of sign-in, after a password answered with `mfaRequired`. */
export const mfaVerifySchema = z.object({
  mfaToken: z.string().min(16).max(512),
  code: mfaCodeSchema,
  deviceId: z.string().min(8).max(128).optional(),
  fingerprintHash: z.string().min(8).max(128).optional(),
});

export const mfaConfirmSchema = z.object({ code: mfaCodeSchema });

/** Turning 2FA off asks for both factors, so a stolen session alone cannot. */
export const mfaDisableSchema = z.object({
  password: z.string().min(1).max(128),
  code: mfaCodeSchema,
});

export const mfaRecoveryCodesSchema = z.object({ code: mfaCodeSchema });

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(16).max(256),
});

export const verifyEmailSchema = z.object({
  token: z.string().min(16).max(128),
});

export const resendVerificationSchema = z.object({
  email: z.string().email().max(254).optional(),
});

export const requestPasswordResetSchema = z.object({
  email: z.string().email().max(254),
});

/** Same password rules as registration; the token is opaque to the client. */
export const resetPasswordSchema = z.object({
  token: z.string().min(32).max(512),
  password: z.string().min(10).max(128),
});

export const advertiserRegisterSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(10).max(128),
  companyName: z.string().min(1).max(80),
  website: httpUrlSchema.optional(),
});

export const advertiserLoginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(128),
});

export const taskSubmissionSchema = z.object({
  taskType: z.enum(["x", "linkedin", "reddit", "chrome_web_store", "other"]),
  postUrl: taskUrlSchema,
  /** Object key returned by /tasks/presign; must live under the user's prefix. */
  screenshotKey: z
    .string()
    .min(24)
    .max(256)
    .regex(/^task-proofs\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/i, "invalid_screenshot_key"),
});

/**
 * Request body for POST /tasks/presign. The content type is pinned to the
 * exact set /tasks/submit later verifies on the uploaded object, so a client
 * can never mint a presigned URL for an arbitrary content type.
 */
export const taskPresignSchema = z.object({
  contentType: z.enum(PROOF_CONTENT_TYPES),
});

export const payoutRequestSchema = z.object({
  method: z.enum(PAYOUT_METHODS),
  address: z.string().min(4).max(256),
  // Bounded to keep every amount well inside Number.MAX_SAFE_INTEGER.
  amountMicro: z.number().int().positive().max(1_000_000_000_000),
});

export const clickEventSchema = z.object({
  impressionId: z.string().uuid(),
  leaseToken: z.string().min(16).max(2048),
});

export const insightPreferencesSchema = z.object({
  enabled: z.boolean().optional(),
  topics: z.array(z.string().max(64)).max(32).optional(),
  includeSponsored: z.boolean().optional(),
  maxPerDay: z.number().int().min(1).max(20).optional(),
  discoveryEnabled: z.boolean().optional(),
});

export const insightSubmissionSchema = z.object({
  title: z.string().min(8).max(120),
  introduction: z.string().min(20).max(400),
  content: z.string().min(100).max(INSIGHT.MAX_CONTENT_CHARS),
  categoryId: z.enum(INTEREST_IDS as [string, ...string[]]),
  sourceAttribution: z.string().min(2).max(200),
  authorAttribution: z.string().min(2).max(120).optional(),
  destinationUrl: httpUrlSchema.optional(),
  ctaLabel: z.string().min(2).max(40).optional(),
  estimatedReadSeconds: z.number().int().min(15).max(600).default(60),
});

export const insightReviewSchema = z.object({
  decision: z.enum(["approve", "reject", "suspend"]),
  notes: z.string().max(500).optional(),
});

export const interestsUpdateSchema = z.object({
  declared: z.array(z.enum(INTEREST_IDS as [string, ...string[]])).max(32),
});

export const discoveredInterestActionSchema = z.object({
  categoryId: z.enum(INTEREST_IDS as [string, ...string[]]),
  action: z.enum(["accept", "dismiss"]),
});

const shippingLine = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    // Control characters have no place on a parcel label.
    .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), "control_characters");

/** A structured postal address. Sealed at rest; never logged. */
export const shippingAddressSchema = z.object({
  name: shippingLine(2, 120),
  line1: shippingLine(3, 160),
  line2: shippingLine(1, 160).optional(),
  city: shippingLine(2, 80),
  region: shippingLine(1, 80).optional(),
  postalCode: shippingLine(2, 20),
  country: shippingLine(2, 80),
  phone: z
    .string()
    .trim()
    .regex(/^[+0-9 ()-]{6,24}$/, "invalid_phone")
    .optional(),
});

export const rewardClaimSchema = z.object({
  shipping: shippingAddressSchema.optional(),
});

export const rewardReviewSchema = z.object({
  decision: z.enum(["approve", "fulfill", "reject"]),
  notes: z.string().max(500).optional(),
});

export const fundRequestSchema = z.object({
  amountMicro: z
    .number()
    .int()
    .min(FUNDING.MIN_DEPOSIT_MICRO)
    .max(FUNDING.MAX_DEPOSIT_MICRO),
  method: z.enum(FUNDING.METHODS),
  /** Bank reference or last digits. Never a full account or card number. */
  payerReference: z
    .string()
    .trim()
    .max(80)
    .refine((v) => !/\d{12,}/.test(v.replace(/[\s-]/g, "")), "looks_like_account_number")
    .optional(),
  /** Set when paying from an approved campaign's "pay to go live" prompt. */
  campaignId: z.string().uuid().optional(),
});

/** Card top-up through Stripe Checkout. Whole cents only. */
export const fundCheckoutSchema = z.object({
  amountMicro: z
    .number()
    .int()
    .min(FUNDING.MIN_DEPOSIT_MICRO)
    .max(FUNDING.MAX_DEPOSIT_MICRO)
    .refine((v) => v % FUNDING.STRIPE_STEP_MICRO === 0, "whole_cents"),
  campaignId: z.string().uuid().optional(),
});

/** The advertiser's "I've paid" for a QR top-up: the wallet's transaction id. */
export const fundPaidSchema = z.object({
  payerReference: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9 ._:/-]{2,78}[A-Za-z0-9]$/, "transaction_id"),
});

export const fundReviewSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  /** Required on approval: the bank line / processor id the money arrived on. */
  receiptReference: z.string().trim().min(3).max(120).optional(),
  notes: z.string().max(500).optional(),
});

/** Mark notifications read: specific ids, or every unread one. */
export const notificationReadSchema = z.union([
  z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }),
  z.object({ all: z.literal(true) }),
]);

export type ShippingAddress = z.infer<typeof shippingAddressSchema>;
export type FundRequestInput = z.infer<typeof fundRequestSchema>;
export type FundCheckoutInput = z.infer<typeof fundCheckoutSchema>;
export type TelemetryBatchInput = z.infer<typeof telemetryBatchSchema>;
export type ImpressionEventInput = z.infer<typeof impressionEventSchema>;
export type PrefetchRequestInput = z.infer<typeof prefetchRequestSchema>;
export type CampaignInputSchema = z.infer<typeof campaignInputSchema>;
