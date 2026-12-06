import { sql } from "drizzle-orm";
import {
  pgTable,
  pgEnum,
  uuid,
  text,
  bigint,
  integer,
  boolean,
  timestamp,
  jsonb,
  primaryKey,
  uniqueIndex,
  index,
  check,
} from "drizzle-orm/pg-core";

/* ---------------------------------- enums --------------------------------- */

export const taskPlatformEnum = pgEnum("task_platform", [
  "x",
  "linkedin",
  "reddit",
  "chrome_web_store",
  "other",
]);
export const taskStatusEnum = pgEnum("task_status", ["pending", "approved", "rejected"]);
export const payoutMethodEnum = pgEnum("payout_method", [
  "paypal",
  "stripe_connect",
  "wise",
  "usdc",
  "usdt",
  "esewa",
  "khalti",
]);
export const payoutStatusEnum = pgEnum("payout_status", [
  "requested",
  "auditing",
  "approved",
  "paid",
  "rejected",
  "frozen",
]);
export const campaignStatusEnum = pgEnum("campaign_status", [
  "draft",
  "active",
  "paused",
  "exhausted",
  "rejected",
]);
export const moderationDecisionEnum = pgEnum("moderation_decision", [
  "auto_approved",
  "auto_rejected",
  "needs_review",
]);
export const ledgerEntryTypeEnum = pgEnum("ledger_entry_type", [
  "welcome_bonus",
  "ad_revenue_share",
  "social_task_reward",
  "referral_bonus",
  "advertiser_deposit",
  "advertiser_spend",
  "payout_debit",
  "adjustment",
]);
export const referralStatusEnum = pgEnum("referral_status", [
  "pending",
  "qualified",
  "paid",
  "void",
]);
export const fraudSeverityEnum = pgEnum("fraud_severity", ["info", "warning", "critical"]);
export const insightSourceEnum = pgEnum("insight_source", ["editorial", "advertiser"]);
export const insightStatusEnum = pgEnum("insight_status", [
  "draft",
  "needs_review",
  "approved",
  "published",
  "rejected",
  "suspended",
  "expired",
]);
export const insightReviewTypeEnum = pgEnum("insight_review_type", ["automated", "human"]);
export const interestTypeEnum = pgEnum("interest_type", ["declared", "discovered"]);
export const rewardTypeEnum = pgEnum("reward_type", ["digital", "physical"]);
export const rewardMilestoneStatusEnum = pgEnum("reward_milestone_status", [
  "active",
  "paused",
  "retired",
]);
export const rewardClaimStatusEnum = pgEnum("reward_claim_status", [
  "eligible",
  "requested",
  "approved",
  "fulfilled",
  "rejected",
  "cancelled",
]);
// `card` is kept for rows recorded before Stripe Checkout existed; new card
// top-ups use `stripe`.
export const fundMethodEnum = pgEnum("fund_method", [
  "bank_transfer",
  "wire",
  "card",
  "other",
  "stripe",
  "nepal_qr",
]);
export const fundRequestStatusEnum = pgEnum("fund_request_status", [
  "pending",
  "approved",
  "rejected",
  "cancelled",
]);
export const impressionStatusEnum = pgEnum("impression_status", [
  "verified",
  "rejected",
  "flagged",
]);

/* --------------------------------- tables --------------------------------- */

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: text("display_name"),
    /**
     * Profile picture as a small raster data URL (same rules as an ad logo,
     * `avatarSchema`). Shown only to its owner, so it needs no review.
     */
    avatar: text("avatar"),
    country: text("country"),
    emailVerified: boolean("email_verified").notNull().default(false),
    /** Salted SHA-256 of the signup IP for equality checks; raw IPs are never stored. */
    signupIpHash: text("signup_ip_hash"),
    signupAsn: integer("signup_asn"),
    welcomeBonusCredited: boolean("welcome_bonus_credited").notNull().default(false),
    trustScore: integer("trust_score"),
    maxAdDurationSec: integer("max_ad_duration_sec").notNull().default(15),
    isFrozen: boolean("is_frozen").notNull().default(false),
    /** Preferred payout rail, chosen in the web app. Real enum value, not a demo label. */
    preferredPayoutMethod: payoutMethodEnum("preferred_payout_method").notNull().default("paypal"),
    /**
     * Extension preferences edited from the web app. The extension itself
     * keeps local chrome.storage settings; these are the account-level
     * defaults surfaced in the web view of the popup.
     */
    extensionEnabled: boolean("extension_enabled").notNull().default(true),
    extensionMode: text("extension_mode").notNull().default("ads"),
    extensionPlacement: text("extension_placement").notNull().default("thinking_indicator"),
    extensionDisplayMode: text("extension_display_mode").notNull().default("persist_until_5s"),
    extensionPlatforms: jsonb("extension_platforms").$type<string[]>().notNull().default(["openai", "gemini", "grok", "claude", "deepseek"]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("users_email_uidx").on(t.email)],
);

export const devices = pgTable(
  "devices",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fingerprintHash: text("fingerprint_hash").notNull(),
    userAgent: text("user_agent"),
    extensionVersion: text("extension_version"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("devices_user_fp_uidx").on(t.userId, t.fingerprintHash)],
);

/** Refresh-token sessions for the extension and web. */
export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "set null" }),
    refreshTokenHash: text("refresh_token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /**
     * Set when this session was revoked by rotation (not logout). Presenting
     * a rotated token again after the grace window signals token theft.
     */
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("auth_sessions_user_idx").on(t.userId),
    index("auth_sessions_token_idx").on(t.refreshTokenHash),
  ],
);

/** Pending email verification tokens for newly registered users. */
export const emailVerifications = pgTable(
  "email_verifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("email_verifications_token_hash_uidx").on(t.tokenHash),
    index("email_verifications_user_idx").on(t.userId),
  ],
);

/**
 * Geo-diversity signal for fraud scoring. Each row records a distinct
 * (geo cluster, ASN, day) a user authenticated from — the raw IP is hashed
 * for equality checks and never stored in plaintext.
 */
export const userNetworkEvents = pgTable(
  "user_network_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    ipHash: text("ip_hash").notNull(),
    geoCluster: text("geo_cluster").notNull(),
    asn: integer("asn"),
    seenOn: text("seen_on").notNull(), // YYYY-MM-DD
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("user_network_events_dedup").on(t.userId, t.ipHash, t.seenOn),
    index("user_network_events_user_idx").on(t.userId, t.createdAt),
  ],
);

export const advertisers = pgTable(
  "advertisers",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    companyName: text("company_name").notNull(),
    website: text("website"),
    balanceMicro: bigint("balance_micro", { mode: "bigint" }).notNull().default(sql`0`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("advertisers_email_uidx").on(t.email)],
);

/**
 * Refresh-token sessions for the advertiser portal. Advertiser tokens are
 * short-lived and rotatable so a lost portal session can actually be revoked;
 * only the hash of the refresh token is stored.
 */
export const advertiserSessions = pgTable(
  "advertiser_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    advertiserId: uuid("advertiser_id")
      .notNull()
      .references(() => advertisers.id, { onDelete: "cascade" }),
    refreshTokenHash: text("refresh_token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("advertiser_sessions_advertiser_idx").on(t.advertiserId)],
);

/**
 * Authenticator-app (TOTP) factors. One per subject: a user, an advertiser,
 * or an operator key (subject id = the key's fingerprint, so rotating a key
 * needs a fresh enrolment). The secret is sealed with MFA_ENCRYPTION_KEY;
 * recovery codes are stored as sha256 hashes and removed when used.
 * `confirmedAt` null is a started, unfinished enrolment that guards nothing.
 */
export const mfaFactors = pgTable(
  "mfa_factors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    subjectKind: text("subject_kind").notNull(),
    subjectId: text("subject_id").notNull(),
    secretSealed: text("secret_sealed").notNull(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    /** Last accepted TOTP step: a code at or below it is a replay. */
    lastUsedStep: bigint("last_used_step", { mode: "number" }),
    recoveryCodeHashes: text("recovery_code_hashes")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mfa_factors_subject_uidx").on(t.subjectKind, t.subjectId),
    check("mfa_factors_kind", sql`${t.subjectKind} in ('user', 'advertiser', 'operator')`),
  ],
);

/**
 * Admin console sessions, opened with an operator key plus a TOTP code.
 * Only the token's sha256 is stored. The role is re-read from the key
 * configuration on every request, so removing a key ends its sessions.
 */
export const operatorSessions = pgTable(
  "operator_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tokenHash: text("token_hash").notNull(),
    keyId: text("key_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("operator_sessions_token_uidx").on(t.tokenHash),
    index("operator_sessions_key_idx").on(t.keyId),
  ],
);

export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    advertiserId: uuid("advertiser_id")
      .notNull()
      .references(() => advertisers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    status: campaignStatusEnum("status").notNull().default("draft"),
    headline: text("headline").notNull(),
    bodyText: text("body_text").notNull(),
    ctaText: text("cta_text").notNull(),
    targetUrl: text("target_url").notNull(),
    /** Validated PNG/JPEG/WebP data URL (≤24 KB, see AD_LOGO); null = monogram. */
    logoDataUrl: text("logo_data_url"),
    dailyBudgetMicro: bigint("daily_budget_micro", { mode: "bigint" }).notNull(),
    /** Bid per verified view, micro-dollars. */
    cpiMicro: bigint("cpi_micro", { mode: "bigint" }).notNull(),
    /** Required view duration in seconds (2s - 15s, default 5s). */
    durationSec: integer("duration_sec").notNull().default(5),
    targetPlatforms: jsonb("target_platforms").$type<string[]>().notNull().default([]),
    /** Geo clusters to serve in (e.g. ["NA-EAST","EU-WEST"]); empty = worldwide. */
    targetGeoClusters: jsonb("target_geo_clusters").$type<string[]>().notNull().default([]),
    /** Interest category IDs; empty = no interest restriction. */
    targetInterestCategories: jsonb("target_interest_categories").$type<string[]>().notNull().default([]),
    objective: text("objective"),
    totalBudgetMicro: bigint("total_budget_micro", { mode: "bigint" }),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    /** Laya auto-moderation outcome, recorded at creation. */
    moderationDecision: moderationDecisionEnum("moderation_decision"),
    moderationScore: integer("moderation_score"),
    moderationReasons: jsonb("moderation_reasons").$type<string[]>().notNull().default([]),
    moderatedAt: timestamp("moderated_at", { withTimezone: true }),
    maxPerDayPerUser: integer("max_per_day_per_user").notNull().default(3),
    cooldownSec: integer("cooldown_sec").notNull().default(1800),
    spentTodayMicro: bigint("spent_today_micro", { mode: "bigint" }).notNull().default(sql`0`),
    spentTotalMicro: bigint("spent_total_micro", { mode: "bigint" }).notNull().default(sql`0`),
    spendDate: text("spend_date").notNull().default(""), // YYYY-MM-DD of spentTodayMicro
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("campaigns_status_idx").on(t.status)],
);

/**
 * A/B creative variants. A campaign's own copy is variant "A"; additional
 * variants (B, C…) are rows here. Each is moderated by Laya independently and
 * rotates in only once approved. Budgets and bids stay at the campaign level
 * so variants share one budget — the experiment never overspends.
 */
export const campaignVariants = pgTable(
  "campaign_variants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    label: text("label").notNull(), // "B", "C", …
    headline: text("headline").notNull(),
    bodyText: text("body_text").notNull(),
    ctaText: text("cta_text").notNull(),
    moderationDecision: moderationDecisionEnum("moderation_decision"),
    moderationScore: integer("moderation_score"),
    moderationReasons: jsonb("moderation_reasons").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("campaign_variants_campaign_idx").on(t.campaignId),
    // Labels are assigned under a campaign row lock; the index is the backstop
    // that keeps two concurrent creates from both becoming "B".
    uniqueIndex("campaign_variants_campaign_label_uidx").on(t.campaignId, t.label),
  ],
);

/**
 * Referral attribution. One row per referred user. The bonus vests only when
 * the referred user crosses STARTER_VEST_EARNINGS_MICRO in verified views,
 * which makes fake-account farming unprofitable.
 */
export const referrals = pgTable(
  "referrals",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    referrerId: uuid("referrer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    referredUserId: uuid("referred_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Hashed IP + fingerprint hashes recorded at signup for self-referral checks. */
    referredIpHash: text("referred_ip_hash"),
    referredFingerprintHash: text("referred_fingerprint_hash"),
    status: referralStatusEnum("status").notNull().default("pending"),
    /** Verified-view earnings the referred user had when last evaluated. */
    qualifiedEarningsMicro: bigint("qualified_earnings_micro", { mode: "bigint" })
      .notNull()
      .default(sql`0`),
    bonusMicro: bigint("bonus_micro", { mode: "bigint" }).notNull().default(sql`500000`),
    /** unfunded | reserved | released — explicit funding lifecycle. */
    fundingStatus: text("funding_status").notNull().default("unfunded"),
    fundedAt: timestamp("funded_at", { withTimezone: true }),
    payableAt: timestamp("payable_at", { withTimezone: true }),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("referrals_referred_uidx").on(t.referredUserId),
    index("referrals_referrer_idx").on(t.referrerId),
  ],
);

/**
 * One lease per (user, campaign, issue) — single-use, consumed when a
 * telemetry event bearing its token is accepted.
 */
export const adLeases = pgTable(
  "ad_leases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "set null" }),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    consumedImpressionId: uuid("consumed_impression_id"),
    /**
     * What was served, frozen at issue time: the creative (null = base A),
     * the price per view and the required duration. Settlement charges and
     * attributes from these, never from the campaign's current values, and a
     * lease issued before these columns existed falls back to the campaign.
     * No FK on variantId: a deleted variant must not rewrite history.
     */
    variantId: uuid("variant_id"),
    cpiMicro: bigint("cpi_micro", { mode: "bigint" }),
    durationSec: integer("duration_sec"),
  },
  (t) => [
    index("ad_leases_user_idx").on(t.userId),
    // Open leases per campaign: the reservation sums prefetch checks budgets against.
    index("ad_leases_open_campaign_idx").on(t.campaignId, t.consumedAt, t.expiresAt),
    index("ad_leases_expiry_idx").on(t.expiresAt),
  ],
);

export const telemetryBatches = pgTable(
  "telemetry_batches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "set null" }),
    extensionVersion: text("extension_version"),
    eventCount: integer("event_count").notNull(),
    acceptedCount: integer("accepted_count").notNull(),
    flaggedCount: integer("flagged_count").notNull().default(0),
    /** Serialized cadence-analysis findings for audit. */
    cadenceFindings: jsonb("cadence_findings").$type<string[]>().notNull().default([]),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("telemetry_batches_user_idx").on(t.userId, t.receivedAt)],
);

export const impressions = pgTable(
  "impressions",
  {
    id: uuid("id").primaryKey(), // client-generated UUIDv4, idempotency key
    batchId: uuid("batch_id")
      .notNull()
      .references(() => telemetryBatches.id, { onDelete: "cascade" }),
    leaseId: uuid("lease_id")
      .notNull()
      .references(() => adLeases.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    /** Which creative variant was served; null = the base (variant A). */
    variantId: uuid("variant_id").references(() => campaignVariants.id, { onDelete: "set null" }),
    /** Groups every ad served during one prompt's generation. */
    waitingSessionId: uuid("waiting_session_id"),
    /** 0 = first ad, 1..3 = rotations within the same waiting session. */
    rotationIndex: integer("rotation_index").notNull().default(0),
    platform: text("platform").notNull(),
    placement: text("placement").notNull(),
    displayMode: text("display_mode").notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull(),
    aiWaitDurationMs: integer("ai_wait_duration_ms").notNull(),
    cumulativeVisibleMs: integer("cumulative_visible_ms").notNull(),
    hoverMs: integer("hover_ms").notNull().default(0),
    hoverIntentional: boolean("hover_intentional").notNull().default(false),
    /** Required view duration in seconds for this impression. */
    durationSec: integer("duration_sec").notNull().default(5),
    /** Coarse geo cluster resolved server-side from the client IP. Never a raw IP. */
    geoCluster: text("geo_cluster"),
    earned: boolean("earned").notNull(),
    earnedMicro: bigint("earned_micro", { mode: "bigint" }).notNull().default(sql`0`),
    status: impressionStatusEnum("status").notNull(),
    rejectionReasons: jsonb("rejection_reasons").$type<string[]>().notNull().default([]),
    pohi: jsonb("pohi").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("impressions_user_idx").on(t.userId, t.createdAt),
    index("impressions_campaign_idx").on(t.campaignId, t.createdAt),
    // Click counts join on the lease to keep only clicks on earned views.
    index("impressions_lease_idx").on(t.leaseId),
  ],
);

/**
 * Double-entry ledger. Every credit has a matching debit. Amounts in
 * micro-dollars; positive = credit to `account`, negative = debit.
 * Account naming: "user:{id}", "advertiser:{id}", "platform:revenue",
 * "platform:promo_liability".
 */
export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    entryType: ledgerEntryTypeEnum("entry_type").notNull(),
    account: text("account").notNull(),
    amountMicro: bigint("amount_micro", { mode: "bigint" }).notNull(),
    referenceType: text("reference_type"), // "impression" | "payout" | "social_task" | ...
    referenceId: uuid("reference_id"),
    memo: text("memo"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ledger_account_idx").on(t.account, t.createdAt),
    index("ledger_reference_idx").on(t.referenceType, t.referenceId),
  ],
);

export const socialTasks = pgTable(
  "social_tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    taskType: taskPlatformEnum("task_type").notNull(),
    postUrl: text("post_url").notNull(),
    screenshotKey: text("screenshot_key").notNull(),
    status: taskStatusEnum("status").notNull().default("pending"),
    rewardMicro: bigint("reward_micro", { mode: "bigint" }).notNull().default(sql`100000`),
    /** Laya auto-moderation outcome for the submitted proof. */
    moderationDecision: moderationDecisionEnum("moderation_decision"),
    moderationScore: integer("moderation_score"),
    moderationReasons: jsonb("moderation_reasons").$type<string[]>().notNull().default([]),
    reviewerNotes: text("reviewer_notes"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("social_tasks_user_idx").on(t.userId, t.createdAt),
    // One live reward per post per user; a rejected proof may be retried.
    uniqueIndex("social_tasks_user_post_uidx")
      .on(t.userId, t.postUrl)
      .where(sql`status <> 'rejected'`),
  ],
);

export const payoutDestinations = pgTable(
  "payout_destinations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    method: payoutMethodEnum("method").notNull(),
    /** Normalized (lowercased / canonical) destination address or email. */
    addressNormalized: text("address_normalized").notNull(),
    addressDisplay: text("address_display").notNull(),
    /** Friendly name chosen in payout destination settings. */
    label: text("label"),
    /** Bank-rail display fields. Never a full account number. */
    holder: text("holder"),
    bank: text("bank"),
    last4: text("last4"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("payout_dest_user_uidx").on(t.userId, t.method, t.addressNormalized),
    // One destination (per method) belongs to one account, enforced in the DB
    // so two concurrent requests cannot claim it for different users.
    uniqueIndex("payout_dest_method_address_uidx").on(t.method, t.addressNormalized),
    index("payout_dest_address_idx").on(t.addressNormalized),
  ],
);

export const payoutRequests = pgTable(
  "payout_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    destinationId: uuid("destination_id")
      .notNull()
      .references(() => payoutDestinations.id, { onDelete: "restrict" }),
    amountMicro: bigint("amount_micro", { mode: "bigint" }).notNull(),
    status: payoutStatusEnum("status").notNull().default("requested"),
    trustScoreAtRequest: integer("trust_score_at_request"),
    trustBreakdown: jsonb("trust_breakdown"),
    processorReference: text("processor_reference"),
    failureReason: text("failure_reason"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [index("payout_requests_user_idx").on(t.userId, t.requestedAt)],
);

/**
 * Advertiser prepaid top-ups. A manual top-up (bank, wire, Nepal QR) is sent
 * by the instructions shown in the portal, quoting `reference`, and an admin
 * who sees it arrive approves the request. A `stripe` top-up is approved by
 * the signed Stripe webhook instead. Either way approval posts an
 * `advertiser_deposit` from `platform:cash` into `advertiser:{id}` in the same
 * transaction, so the prepaid balance is always a ledger sum.
 */
export const advertiserFundRequests = pgTable(
  "advertiser_fund_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    advertiserId: uuid("advertiser_id")
      .notNull()
      .references(() => advertisers.id, { onDelete: "cascade" }),
    amountMicro: bigint("amount_micro", { mode: "bigint" }).notNull(),
    method: fundMethodEnum("method").notNull(),
    /** Platform-issued code the advertiser quotes on the transfer. */
    reference: text("reference").notNull(),
    /** What the advertiser says they sent (bank ref, last digits). Never a full account number. */
    payerReference: text("payer_reference"),
    /**
     * The campaign this top-up pays for, when the advertiser paid from an
     * approved campaign's "pay to go live" prompt. Informational: the credit
     * still lands on the advertiser's balance, which every campaign draws on.
     */
    campaignId: uuid("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
    status: fundRequestStatusEnum("status").notNull().default("pending"),
    /** The admin's record of the receipt (bank statement line, processor id). */
    receiptReference: text("receipt_reference"),
    reviewerNotes: text("reviewer_notes"),
    /** Stripe Checkout Session id (`cs_...`) for a `stripe` top-up. */
    processorSessionId: text("processor_session_id"),
    /**
     * Card fee passed on to the advertiser at checkout, on top of
     * `amountMicro`. It is never credited: the balance gets `amountMicro`.
     */
    surchargeMicro: bigint("surcharge_micro", { mode: "bigint" }).notNull().default(sql`0`),
    /** Amount due in the local currency's minor unit (NPR paisa), for `nepal_qr`. */
    localAmountMinor: bigint("local_amount_minor", { mode: "bigint" }),
    localCurrency: text("local_currency"),
    /** When the advertiser said they had paid (Nepal QR). Not proof: an admin checks. */
    paidReportedAt: timestamp("paid_reported_at", { withTimezone: true }),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    index("advertiser_fund_requests_advertiser_idx").on(t.advertiserId, t.requestedAt),
    index("advertiser_fund_requests_status_idx").on(t.status, t.requestedAt),
    uniqueIndex("advertiser_fund_requests_reference_uidx").on(t.reference),
    uniqueIndex("advertiser_fund_requests_processor_session_uidx").on(t.processorSessionId),
  ],
);

export const fraudLogs = pgTable(
  "fraud_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    severity: fraudSeverityEnum("severity").notNull(),
    rule: text("rule").notNull(), // e.g. "cv_collapse", "lease_replay", "sybil_payout"
    detail: jsonb("detail").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("fraud_logs_user_idx").on(t.userId, t.createdAt)],
);

export const clickEvents = pgTable(
  "click_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    impressionId: uuid("impression_id").references(() => impressions.id, {
      onDelete: "set null",
    }),
    /** The signed lease that authorized the click; one click per lease. */
    leaseId: uuid("lease_id").references(() => adLeases.id, { onDelete: "set null" }),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    /** Coarse geo cluster from the click request's IP; raw IP never stored. */
    geoCluster: text("geo_cluster"),
    clickedAt: timestamp("clicked_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("click_events_campaign_idx").on(t.campaignId, t.clickedAt),
    // At most one click per impression and per lease; retries are idempotent.
    uniqueIndex("click_events_impression_uidx").on(t.impressionId),
    uniqueIndex("click_events_lease_uidx").on(t.leaseId),
  ],
);

/** Editorial or advertiser-contributed educational content. Never an ad. */
export const insights = pgTable(
  "insights",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    title: text("title").notNull(),
    introduction: text("introduction").notNull(),
    content: text("content").notNull(),
    categoryId: text("category_id").notNull(),
    sourceType: insightSourceEnum("source_type").notNull().default("editorial"),
    advertiserId: uuid("advertiser_id").references(() => advertisers.id, { onDelete: "set null" }),
    destinationUrl: text("destination_url"),
    ctaLabel: text("cta_label"),
    estimatedReadSeconds: integer("estimated_read_seconds").notNull().default(60),
    sourceAttribution: text("source_attribution"),
    authorAttribution: text("author_attribution"),
    /** Set when a reader submits an insight from the web app (never advertiser). */
    submittedByUserId: uuid("submitted_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    editorialStatus: insightStatusEnum("editorial_status").notNull().default("draft"),
    moderationDecision: moderationDecisionEnum("moderation_decision"),
    moderationScore: integer("moderation_score"),
    moderationReasons: jsonb("moderation_reasons").$type<string[]>().notNull().default([]),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    lastReviewedAt: timestamp("last_reviewed_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("insights_status_idx").on(t.editorialStatus, t.publishedAt),
    index("insights_category_idx").on(t.categoryId),
    index("insights_advertiser_idx").on(t.advertiserId),
  ],
);

export const insightPreferences = pgTable("insight_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(true),
  topics: jsonb("topics").$type<string[]>().notNull().default([]),
  includeSponsored: boolean("include_sponsored").notNull().default(true),
  maxPerDay: integer("max_per_day").notNull().default(5),
  discoveryEnabled: boolean("discovery_enabled").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insightDeliveries = pgTable(
  "insight_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    insightId: uuid("insight_id")
      .notNull()
      .references(() => insights.id, { onDelete: "cascade" }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }).notNull().defaultNow(),
    clickedAt: timestamp("clicked_at", { withTimezone: true }),
  },
  (t) => [
    index("insight_deliveries_user_idx").on(t.userId, t.deliveredAt),
    uniqueIndex("insight_deliveries_user_insight_uidx").on(t.userId, t.insightId),
  ],
);

export const insightReviews = pgTable(
  "insight_reviews",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    insightId: uuid("insight_id")
      .notNull()
      .references(() => insights.id, { onDelete: "cascade" }),
    reviewType: insightReviewTypeEnum("review_type").notNull(),
    reviewerId: text("reviewer_id"),
    decision: text("decision").notNull(),
    reason: text("reason"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("insight_reviews_insight_idx").on(t.insightId, t.createdAt)],
);

/**
 * Reader reactions on an insight. Distinct from deliveries (which are about
 * serving) so an upvote never looks like a read, and one user cannot vote
 * twice on the same insight.
 */
export const insightReactions = pgTable(
  "insight_reactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    insightId: uuid("insight_id")
      .notNull()
      .references(() => insights.id, { onDelete: "cascade" }),
    /** "upvote" | "bookmark" */
    kind: text("kind").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("insight_reactions_unique").on(t.userId, t.insightId, t.kind),
    index("insight_reactions_insight_idx").on(t.insightId, t.kind),
  ],
);

/** Declared and discovered interests stay separate rows; one is never silently
 * converted into the other. */
export const userInterests = pgTable(
  "user_interests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    categoryId: text("category_id").notNull(),
    interestType: interestTypeEnum("interest_type").notNull(),
    confidence: integer("confidence").notNull().default(0),
    source: text("source"),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("user_interests_unique").on(t.userId, t.categoryId, t.interestType),
    index("user_interests_user_idx").on(t.userId, t.interestType),
  ],
);

export const interestInteractions = pgTable(
  "interest_interactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    categoryId: text("category_id").notNull(),
    interactionType: text("interaction_type").notNull(),
    sourceEntityId: text("source_entity_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("interest_interactions_user_idx").on(t.userId, t.occurredAt)],
);

export const rewardMilestones = pgTable(
  "reward_milestones",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: text("name").notNull(),
    /**
     * Lifetime verified ad earnings (the user's 55%) that unlock the reward.
     * Earnings, not views: per-view pay varies with each campaign's bid, so a
     * view count says nothing about what the platform earned. Zero or less is
     * never claimable.
     */
    requiredEarningsMicro: bigint("required_earnings_micro", { mode: "bigint" }).notNull().default(sql`0`),
    /** Legacy view-count threshold; no longer read. */
    requiredVerifiedViews: integer("required_verified_views").notNull().default(0),
    rewardType: rewardTypeEnum("reward_type").notNull(),
    rewardDescription: text("reward_description").notNull(),
    estimatedCostMicro: bigint("estimated_cost_micro", { mode: "bigint" }).notNull().default(sql`0`),
    bonusMicro: bigint("bonus_micro", { mode: "bigint" }).notNull().default(sql`0`),
    status: rewardMilestoneStatusEnum("status").notNull().default("paused"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("reward_milestones_name_uidx").on(t.name)],
);

export const userRewards = pgTable(
  "user_rewards",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    milestoneId: uuid("milestone_id")
      .notNull()
      .references(() => rewardMilestones.id, { onDelete: "cascade" }),
    claimStatus: rewardClaimStatusEnum("claim_status").notNull().default("eligible"),
    /**
     * AES-256-GCM sealed shipping address (name, street, city, postcode,
     * phone). Only the admin reveal endpoint opens it, and it is purged once
     * the claim is fulfilled or rejected. See apps/api/src/shipping.ts.
     */
    shippingSealed: text("shipping_sealed"),
    /** Coarse and plaintext on purpose: the queue shows it without a reveal. */
    shippingCountry: text("shipping_country"),
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    fulfilledAt: timestamp("fulfilled_at", { withTimezone: true }),
    reviewerNotes: text("reviewer_notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("user_rewards_user_milestone_uidx").on(t.userId, t.milestoneId)],
);

/**
 * In-app status updates (funds credited, campaign approved, payout paid…).
 * They replace status emails; email is kept for verification and password
 * reset only. Exactly one recipient: a member or an advertiser. Bodies are
 * written by the API from fixed templates and never carry addresses, payout
 * destinations or other sealed data.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    advertiserId: uuid("advertiser_id").references(() => advertisers.id, { onDelete: "cascade" }),
    /** A NOTIFICATION_KINDS value; text so a new kind needs no enum migration. */
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    /** In-app path to act on it, e.g. /advertiser?pay=<campaignId>. */
    link: text("link"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("notifications_user_idx").on(t.userId, t.createdAt),
    index("notifications_advertiser_idx").on(t.advertiserId, t.createdAt),
    check(
      "notifications_one_recipient",
      sql`(${t.userId} is null) <> (${t.advertiserId} is null)`,
    ),
  ],
);

export type User = typeof users.$inferSelect;
export type Campaign = typeof campaigns.$inferSelect;
export type AdLease = typeof adLeases.$inferSelect;
export type Impression = typeof impressions.$inferSelect;
export type LedgerEntry = typeof ledgerEntries.$inferSelect;
export type SocialTask = typeof socialTasks.$inferSelect;
export type PayoutRequest = typeof payoutRequests.$inferSelect;
export type AdvertiserFundRequest = typeof advertiserFundRequests.$inferSelect;
export type FraudLog = typeof fraudLogs.$inferSelect;
export type InsightReaction = typeof insightReactions.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
