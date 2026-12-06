import type { FilteredViewBreakdown } from "./view-outcome.js";
import { AD_COPY_LIMITS, PAYOUT_METHODS, PLATFORM_IDS, type PlatformId } from "./constants.js";

export type DisplayMode = "wait_time_only" | "persist_until_5s";
/**
 * The two supported ad slots. `thinking_indicator` renders a full-width row in
 * the conversation flow where the assistant's "thinking" bubble appears, just
 * after the user's prompt. `above_composer` floats immediately above the
 * prompt box. Both are chosen by the user in the popup.
 */
export type Placement = "thinking_indicator" | "above_composer";
export type ThemePreference = "auto" | "light" | "dark";
export type PayoutMethod = (typeof PAYOUT_METHODS)[number];
export type TaskPlatform = "x" | "linkedin" | "reddit" | "chrome_web_store" | "other";
export type TaskStatus = "pending" | "approved" | "rejected";
export type PayoutStatus = "requested" | "auditing" | "approved" | "paid" | "rejected" | "frozen";
export type FraudSeverity = "info" | "warning" | "critical";
export type CloseReason =
  | "stream_started"
  | "earned"
  | "dismissed"
  | "snoozed"
  | "navigated"
  | "superseded";

export interface FrequencyCapMeta {
  maxPerDay: number;
  cooldownSec: number;
}

/** One prefetched ad as delivered by POST /ads/prefetch and cached in the extension. */
export interface PrefetchedAd {
  adId: string;
  campaignId: string;
  /** Which creative variant this is; null/undefined = base copy. */
  variantId?: string | null;
  variantLabel?: string;
  leaseId: string;
  /** Base64url payload || "." || base64url HMAC-SHA256 signature. */
  leaseToken: string;
  issuedAt: number;
  expiresAt: number;
  /**
   * Advertiser bid per verified view, micro-dollars, as a decimal string.
   * Postgres stores it as a bigint; JSON has no bigint type, so the wire
   * format is a string and the client never loses precision on large bids.
   * Server-authoritative.
   */
  cpiMicro: string;
  /** Required view duration in seconds (2s - 15s). Defaults to 5s. */
  durationSec?: number;
  headline: string;
  bodyText: string;
  ctaText: string;
  targetUrl: string;
  /**
   * Campaign logo as a validated PNG/JPEG/WebP data URL, or null. Inline so
   * the host page's CSP cannot block it; the widget falls back to a monogram.
   */
  logoDataUrl?: string | null;
  /** Campaign platform targets; empty = all platforms. The extension filters locally. */
  targetPlatforms: string[];
  frequencyCap: FrequencyCapMeta;
}

export interface LeaseTokenPayload {
  v: 1;
  lid: string; // lease id (UUIDv4)
  uid: string; // user id
  did: string; // device id
  aid: string; // ad id
  cid: string; // campaign id
  iat: number; // issued at, unix seconds
  exp: number; // expires at, unix seconds
  dur?: number; // duration seconds (2-15)
  vid?: string; // creative variant id; absent = base creative A
}

/** What the content script knows at trigger time — never includes prompt text. */
export interface PohiSignals {
  inputInteractionScore: number;
  keystrokeCount: number;
  trustedPasteSeen: boolean;
  aiMutationVerified: boolean;
}

export interface ImpressionEvent {
  impressionId: string;
  leaseToken: string;
  /** Stable id for one prompt's waiting session; rotation shares it. */
  waitingSessionId?: string;
  /** 0 = first ad of the session, 1 = first rotation, … */
  rotationIndex?: number;
  platform: string;
  placement: Placement;
  displayMode: DisplayMode;
  submittedAt: number;
  /** Wall-clock ms from prompt submission to first visible AI output. */
  aiWaitDurationMs: number;
  /** Cumulative active-viewport ms, capped by teardown. */
  cumulativeVisibleMs: number;
  /** Total ms of intentional hover (each contiguous hover >= 500ms). */
  hoverMs: number;
  /** True when at least one intentional hover occurred. */
  hoverIntentional: boolean;
  closedReason: CloseReason;
  earned: boolean;
  /** Required view duration in seconds (2-15) for this ad/impression. */
  durationSec?: number;
  pohi: PohiSignals;
  /** How many prompts this user sent in the trailing hour (for pacing audits). */
  promptsLastHour: number;
}

export interface TelemetryBatch {
  batchId: string;
  deviceId: string;
  extensionVersion: string;
  sentAt: number;
  events: ImpressionEvent[];
}

export interface TelemetryEventResult {
  impressionId: string;
  status: "verified" | "rejected" | "flagged";
  earnedMicro: number;
  reasons: string[];
}

export interface TelemetryBatchResponse {
  accepted: number;
  results: TelemetryEventResult[];
}

export interface PrefetchRequest {
  deviceId: string;
  count: number;
  platforms: string[];
  maxDurationSec?: number;
}

export interface PrefetchResponse {
  ads: PrefetchedAd[];
  /** Server-evaluated pacing state so the extension can pre-empt injection. */
  pacing: PacingState;
  serverTime: number;
}

export interface ValidateLeasesResponse {
  validLeaseIds: string[];
  staleLeaseIds: string[];
}

export interface PacingState {
  tier: 1 | 2 | 3;
  /** Ads remaining this hour in the current tier. -1 when capped out. */
  remainingThisHour: number;
  promptDivisor: number;
}

export interface UserBalance {
  availableMicro: number;
  pendingMicro: number;
  lifetimeMicro: number;
  thresholdMicro: number;
  emailVerified?: boolean;
}

export interface VerifyEmailResponse {
  ok: boolean;
  message: string;
}

export interface TransparencyLogEntry {
  impressionId: string;
  viewedAt: number;
  platform: string;
  cumulativeVisibleMs: number;
  eligible: boolean;
  earnedMicro: number;
  campaignHeadline: string;
}

/** Lifetime totals behind `/me/impressions/summary`, over every impression, not the last 100. */
export interface ImpressionSummary {
  verifiedViews: number;
  /** Sum of the required view time of each verified view, in seconds. */
  verifiedSeconds: number;
}

export interface CampaignInput {
  name: string;
  headline: string;
  bodyText: string;
  ctaText: string;
  targetUrl: string;
  /** Optional logo data URL (see AD_LOGO); null clears it. */
  logoDataUrl?: string | null;
  dailyBudgetMicro: number;
  cpiMicro: number;
  durationSec?: number;
  targetPlatforms: string[];
  /** Geo clusters the campaign should serve in; empty = worldwide. */
  targetGeoClusters: string[];
  /** Interest category IDs; empty = no interest restriction. */
  targetInterestCategories?: string[];
  objective?: string;
  totalBudgetMicro?: number;
  startsAt?: number;
  endsAt?: number;
  maxPerDayPerUser?: number;
  cooldownSec?: number;
}

export type ModerationDecision = "auto_approved" | "auto_rejected" | "needs_review";

/**
 * Laya's advisory reading. The classifier can recommend approval or flag an
 * item, but it never makes the final call: every campaign, variant, task and
 * insight waits for an operator decision. The final decision is recorded on
 * the row after review (legacy "auto_*" values are the stored review outcome).
 */
export type ModerationRecommendation = "approve" | "flag";

export interface ModerationOutcome {
  score: number;
  decision: ModerationDecision;
  /** Advisory only — the operator always decides. */
  recommendation: ModerationRecommendation;
  reasons: string[];
  /** Which checks ran — "policy", "reputation", "llm". */
  layers: string[];
}

export interface GeoClusterBreakdown {
  geoCluster: string;
  uniqueUsers: number;
  views: number;
  verifiedViews: number;
  intentionalHovers: number;
  /** Intentional hovers ÷ views for this cluster. Same denominator as CTR. */
  hoverRate: number;
  totalHoverMs: number;
  clicks: number;
  avgRetentionMs: number;
}

export interface CampaignAnalytics {
  campaignId: string;
  totals: {
    views: number;
    verifiedViews: number;
    uniqueUsers: number;
    intentionalHovers: number;
    /** Intentional hovers ÷ views: the share of impressions that drew a deliberate hover. */
    hoverRate: number;
    /** Total milliseconds users deliberately hovered over the ad (intent-gated). */
    totalHoverMs: number;
    /** Mean intentional hover per impression, in milliseconds. */
    avgHoverMs: number;
    clicks: number;
    ctr: number;
    avgRetentionMs: number;
    completionRate: number;
    spendMicro: number;
  };
  /** Aggregated per geo cluster. IPs are never stored or returned. */
  geo: GeoClusterBreakdown[];
}

export interface CampaignStats {
  campaignId: string;
  impressions: number;
  verifiedViews: number;
  completionRate: number;
  clicks: number;
  ctr: number;
  spendMicro: number;
  avgVisibleMs: number;
  /** Views that were recorded but not charged, by public outcome. */
  filtered: FilteredViewBreakdown;
}

export interface TaskSubmission {
  taskType: TaskPlatform;
  postUrl: string;
  screenshotKey: string;
}

export interface TrustScoreBreakdown {
  total: number;
  accountAgeScore: number;
  networkScore: number;
  payoutUniquenessScore: number;
  interactionScore: number;
  cadenceScore: number;
}

export const COPY_LIMITS = AD_COPY_LIMITS;
export const KNOWN_PLATFORMS = PLATFORM_IDS;

/* ----------------------------- growth surfaces ---------------------------- */

export type InsightSource = "editorial" | "advertiser";
export type InsightStatus =
  | "draft"
  | "needs_review"
  | "approved"
  | "published"
  | "rejected"
  | "suspended"
  | "expired";

export interface Insight {
  id: string;
  title: string;
  introduction: string;
  content: string;
  categoryId: string;
  sourceType: InsightSource;
  advertiserId: string | null;
  advertiserName?: string | null;
  destinationUrl: string | null;
  ctaLabel: string | null;
  estimatedReadSeconds: number;
  sourceAttribution: string | null;
  authorAttribution: string | null;
  status: InsightStatus;
  publishedAt: number | null;
}

export interface InsightPreferences {
  enabled: boolean;
  topics: string[];
  includeSponsored: boolean;
  maxPerDay: number;
  discoveryEnabled: boolean;
}

export interface InsightDelivery {
  insightId: string;
  deliveredAt: string;
  clickedAt: string | null;
}

export interface UserInterest {
  categoryId: string;
  interestType: "declared" | "discovered";
  confidence: number;
  source: string | null;
  dismissedAt: string | null;
}

/**
 * Milestones unlock on lifetime verified ad earnings (the user's 55% share),
 * not view counts: per-view pay follows each campaign's bid, so only
 * earnings track what the platform can afford to give away.
 */
export interface RewardMilestoneView {
  id: string;
  name: string;
  requiredEarningsMicro: number;
  rewardType: "digital" | "physical";
  rewardDescription: string;
  status: "active" | "paused" | "retired";
  /** Lifetime verified ad earnings, micro-dollars. Excludes bonuses and task rewards. */
  earnedMicro: number;
  remainingMicro: number;
  progress: number;
  verifiedViews: number;
  claimStatus: string | null;
}

/**
 * A reward milestone as anyone may see it, signed in or not. Carries no user
 * data; retired milestones are never listed.
 */
export interface PublicRewardMilestone {
  id: string;
  name: string;
  requiredEarningsMicro: number;
  rewardType: "digital" | "physical";
  rewardDescription: string;
  status: "active" | "paused";
}

export interface PublicRewardsResponse {
  milestones: PublicRewardMilestone[];
}

export interface PublicInsightsResponse {
  insights: ExperienceInsight[];
}

export interface CampaignHourlyPoint {
  day: string;
  hour: number;
  views: number;
  verifiedViews: number;
  spendMicro: number;
}

export interface CampaignForecast {
  eligible: boolean;
  reason?: string;
  sampleViews: number;
  estimatedDailyViews: { low: number; expected: number; high: number } | null;
  estimatedDaysOfBudget: number | null;
}

export interface CreativeRecommendation {
  id: string;
  observation: string;
  recommendation: string;
  explanation: string;
  confidence: "low" | "medium" | "high";
  metric: string;
}

/* --------------------------- experience surfaces -------------------------- */

/**
 * Account-level extension preferences edited from the web app. The extension
 * keeps its own chrome.storage copy; these values are what the web preview and
 * the popup mirror show. Money stays in micro-dollars on the wire; the UI
 * converts for display only.
 */
export interface ExtensionPreferences {
  enabled: boolean;
  mode: "ads" | "insights";
  placement: Placement;
  displayMode: DisplayMode;
  platforms: PlatformId[];
}

export interface ExperienceReferral {
  id: string;
  name: string;
  /** Verified-view earnings of the referred user, micro-dollars. */
  verifiedMicro: number;
  claimed: boolean;
  joinedAt: number;
}

export interface ExperienceTransaction {
  id: string;
  kind: "referral" | "payout" | "task";
  amountMicro: number;
  date: number;
  method?: PayoutMethod;
  status?: string;
}

export interface ExperiencePayout {
  id: string;
  amountMicro: number;
  method: PayoutMethod;
  status: PayoutStatus;
  requestedAt: number;
}

export interface ExperiencePayoutDestination {
  label: string;
  holder?: string;
  bank?: string;
  last4?: string;
  address?: string;
}

export interface ExperienceInsight {
  id: string;
  title: string;
  introduction: string;
  body: string;
  topicId: string;
  /** Display label for the topic. */
  topic: string;
  author: string;
  source: string | null;
  ctaLabel: string | null;
  seconds: number;
  sourceType: InsightSource;
  likes: number;
  /** Stable art key used by the insight card. */
  visual: "ai" | "systems" | "hardware" | "math" | "startup" | "decode";
}

export interface ExperienceSubmission {
  id: string;
  title: string;
  topic: string;
  status: InsightStatus;
  submittedAt: number;
}

export interface ExperienceEvent {
  id: string;
  title: string;
  kind: "ad" | "insight";
  /**
   * For an ad, its public `ViewOutcome` (`credited`, `too_short`, ...); see
   * `view-outcome.ts`. Internal fraud rule names never appear here. For an
   * insight, `insight`.
   */
  status: string;
  watchedSeconds: number;
  requiredSeconds: number;
  amountMicro: number;
  platform: string;
  variant: string;
  country: string;
  slot: number;
  at: number;
}

export interface ExperienceCampaignVariant {
  id: string;
  label: string;
  headline: string;
  description: string;
  cta: string;
}

export interface ExperienceCampaign {
  id: string;
  name: string;
  status: string;
  variants: ExperienceCampaignVariant[];
  /** Campaign logo data URL shared by every variant, or null. */
  logo: string | null;
  topics: string[];
  /** Bid per verified view, micro-dollars. */
  bidMicro: number;
  /** Daily budget, micro-dollars. */
  budgetMicro: number;
  url: string;
  durationSeconds: number;
  countries: string[];
  createdAt: number;
}

export interface ExperienceProfile {
  email: string;
  displayName: string | null;
  emailVerified: boolean;
  /** Profile picture data URL, or null for the initials monogram. */
  avatar: string | null;
  /** Account creation time, epoch ms. */
  memberSince: number;
  availableMicro: number;
  pendingMicro: number;
  views: number;
  seconds: number;
  interests: string[];
  discovered: { categoryId: string; confidence: number }[];
  referralCode: string;
  referralEarnedMicro: number;
  referrals: ExperienceReferral[];
  extension: ExtensionPreferences;
  /**
   * Milestone claims keyed by milestone id. `step` is 1 claimed, 2 approved,
   * 3 fulfilled. The shipping address itself is sealed and never returned;
   * only its country and whether one is still held.
   */
  claims: Record<
    string,
    { status: string; step: number; shippingCountry: string | null; hasShippingAddress: boolean }
  >;
  reads: string[];
  bookmarks: string[];
  upvotes: string[];
  transactions: ExperienceTransaction[];
  payoutMethod: PayoutMethod;
  payoutDestinations: Partial<Record<PayoutMethod, ExperiencePayoutDestination>>;
  payouts: ExperiencePayout[];
  decisions: number;
  maxAdDurationSec: number;
}

/** One UTC day of the viewer's own verified views. */
export interface ExperienceActivityDay {
  /** `YYYY-MM-DD`, UTC. */
  day: string;
  views: number;
  earnedMicro: number;
}

/**
 * Aggregated from the viewer's impressions, so charts show real history
 * rather than the capped recent-event list.
 */
export interface ExperienceActivity {
  /** The last 30 UTC days, oldest first, gaps filled with zeros. */
  daily: ExperienceActivityDay[];
  /** Verified views by UTC weekday (Monday first) × hour: 168 cells. */
  hourly7: number[];
  hourly30: number[];
}

export interface ExperienceState {
  profile: ExperienceProfile;
  activity: ExperienceActivity;
  insights: ExperienceInsight[];
  submissions: ExperienceSubmission[];
  /** Viewer's own campaigns are empty; advertiser pages load their own list. */
  campaigns: ExperienceCampaign[];
  /** Approved creatives available for a preview in the simulator. */
  previewCampaigns: ExperienceCampaign[];
  events: ExperienceEvent[];
}

