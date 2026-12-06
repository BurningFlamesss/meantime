import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { and, desc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { createHash, timingSafeEqual } from "node:crypto";
import {
  adLeases,
  advertiserFundRequests,
  advertisers,
  campaigns,
  campaignVariants,
  impressions,
  insights,
  insightReviews,
  ledgerEntries,
  operatorSessions,
  payoutDestinations,
  payoutRequests,
  referrals,
  rewardMilestones,
  socialTasks,
  userRewards,
  users,
} from "@meantime/shared/db";
import {
  evaluateMilestonePlan,
  FUNDING,
  fundReviewSchema,
  isNepalWalletMethod,
  nprMinorForUsdMicro,
  insightReviewSchema,
  rewardReviewSchema,
  type MilestoneCheck,
  type MilestoneCost,
} from "@meantime/shared";
import { randomToken, type AppContext } from "../context.js";
import { sendOpsAlertEmail, sendSecurityNoticeEmail } from "../email.js";
import {
  checkSecondFactor,
  confirmEnrollment,
  isMfaEnabled,
  removeFactor,
  startEnrollment,
} from "../mfa-store.js";
import { ACCOUNTS, balanceOf, balancesOf, postTransfer } from "../ledger.js";
import { lastLedgerCheck, reconcileLedger, recordLedgerCheck } from "../ledger-check.js";
import { moderationServiceStatus } from "../moderation/outage.js";
import { geoIpLoaded } from "../geo.js";
import { logFraud } from "../fraud/trust.js";
import { rateLimit } from "../rate-limit.js";
import { openShipping } from "../shipping.js";
import { dollars, notify } from "../notifications.js";
import { approveFundRequest } from "../funding.js";
import { maybeClawBackReferral, maybeRelockStarterBonuses } from "../referrals.js";
import { closeCheckoutSession } from "../stripe.js";

const reviewSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  notes: z.string().max(500).optional(),
});
const settlePayoutSchema = z.object({
  processorReference: z.string().min(1).max(255),
  notes: z.string().max(500).optional(),
});
const failPayoutSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
const milestoneStatusSchema = z.object({
  status: z.enum(["active", "paused", "retired"]),
});
const MAX_MILESTONE_MICRO = 1_000_000_000; // $1,000: far above any merch threshold
const milestonePricingSchema = z
  .object({
    requiredEarningsMicro: z.number().int().positive().max(MAX_MILESTONE_MICRO).optional(),
    estimatedCostMicro: z.number().int().nonnegative().max(MAX_MILESTONE_MICRO).optional(),
    bonusMicro: z.number().int().nonnegative().max(MAX_MILESTONE_MICRO).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "nothing to change" });

type MilestoneRow = typeof rewardMilestones.$inferSelect;

function milestoneCost(row: MilestoneRow): MilestoneCost {
  return {
    id: row.id,
    name: row.name,
    requiredEarningsMicro: Number(row.requiredEarningsMicro),
    estimatedCostMicro: Number(row.estimatedCostMicro),
    bonusMicro: Number(row.bonusMicro),
  };
}

/**
 * The live plan with `candidate` in it (activated or re-priced), checked at
 * every threshold. Paused and retired milestones are left out: nobody can
 * claim them, so they cost nothing.
 */
function checkLivePlan(rows: readonly MilestoneRow[], candidate: MilestoneRow): MilestoneCheck[] {
  const plan = rows
    .filter((r) => r.id !== candidate.id && r.status === "active")
    .map(milestoneCost);
  plan.push(milestoneCost(candidate));
  return evaluateMilestonePlan(plan);
}

type Recommendation = "approve" | "flag";

/** Prepaid ledger balance per advertiser, keyed by advertiser id. */
async function advertiserBalances(ctx: AppContext, ids: string[]): Promise<Map<string, bigint>> {
  const byAccount = await balancesOf(ctx.db, ids.map((id) => ACCOUNTS.advertiser(id)));
  return new Map(ids.map((id) => [id, byAccount.get(ACCOUNTS.advertiser(id)) ?? 0n]));
}

/** Sum of every account whose name starts with `prefix` (e.g. `user:`). */
async function prefixTotal(ctx: AppContext, prefix: string): Promise<bigint> {
  const [row] = await ctx.db
    .select({ total: sql<string>`coalesce(sum(${ledgerEntries.amountMicro}), 0)` })
    .from(ledgerEntries)
    .where(sql`${ledgerEntries.account} like ${prefix + "%"}`);
  return BigInt(row?.total ?? "0");
}

/**
 * Advertiser accounts split by sign. Summing them all would let an account
 * that was overdrawn before prepaid enforcement existed cancel out real
 * unspent prepayments, so positive and negative balances are reported apart.
 */
async function advertiserFundsSplit(
  ctx: AppContext,
): Promise<{ prepaid: bigint; overdrawn: bigint; overdrawnCount: number }> {
  const result = await ctx.db.execute<{ prepaid: string; overdrawn: string; overdrawn_count: number }>(
    sql`select coalesce(sum(b) filter (where b > 0), 0)::text as prepaid,
               coalesce(-sum(b) filter (where b < 0), 0)::text as overdrawn,
               (count(*) filter (where b < 0))::int as overdrawn_count
          from (select sum(${ledgerEntries.amountMicro}) as b from ${ledgerEntries}
                 where ${ledgerEntries.account} like 'advertiser:%'
                 group by ${ledgerEntries.account}) as balances`,
  );
  const row = result.rows[0];
  return {
    prepaid: BigInt(row?.prepaid ?? "0"),
    overdrawn: BigInt(row?.overdrawn ?? "0"),
    overdrawnCount: Number(row?.overdrawn_count ?? 0),
  };
}

/** Read Laya's advisory marker from the stored reasons; absent means flag. */
function recommendationOf(reasons: string[] | null | undefined): Recommendation {
  return reasons?.includes("recommendation:approve") ? "approve" : "flag";
}

function withRecommendation<T extends { moderationReasons: string[] | null | undefined }>(
  row: T,
): T & { recommendation: Recommendation } {
  return { ...row, recommendation: recommendationOf(row.moderationReasons) };
}

/**
 * `admin` reaches every route. `review` is moderation only: creative, task
 * and insight decisions, never money, merch, milestones or the ledger.
 */
export type OperatorRole = "admin" | "review";

export interface Operator {
  role: OperatorRole;
  /** Short sha256 fingerprint of the key, for the audit log. Never the key. */
  keyId: string;
  /** When the console session ends; absent before a session exists. */
  sessionExpiresAt?: string;
}

/** A console session lasts one working shift, then asks for a code again. */
const OPERATOR_SESSION_TTL_MS = 8 * 60 * 60_000;

function hashSessionToken(token: string): string {
  return createHash("sha256").update(`operator_session|${token}`).digest("hex");
}

const mfaCodeSchema = z.object({ code: z.string().trim().min(6).max(32) });
const optionalMfaCodeSchema = z.object({ code: z.string().trim().min(6).max(32).optional() });
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const mfaResetSchema = z.object({
  kind: z.enum(["operator", "user", "advertiser"]),
  // An operator keyId, or a member's / advertiser's id or sign-in email.
  id: z.string().trim().min(1).max(254),
  notes: z.string().max(500).optional(),
});

interface OperatorKey extends Operator {
  digest: Buffer;
}

function operatorKeys(ctx: AppContext): OperatorKey[] {
  const entry = (key: string, role: OperatorRole): OperatorKey => {
    const digest = createHash("sha256").update(key).digest();
    return { role, digest, keyId: digest.toString("hex").slice(0, 10) };
  };
  return [
    ...ctx.env.ADMIN_API_KEY.map((key) => entry(key, "admin")),
    ...ctx.env.REVIEW_API_KEY.map((key) => entry(key, "review")),
  ];
}

/**
 * Match the presented key against every configured key. Both sides are
 * hashed to a fixed length first, and the loop never stops early, so the
 * response time reveals neither the key's length nor its position.
 */
function matchOperator(header: unknown, keys: OperatorKey[]): Operator | null {
  if (typeof header !== "string" || header.length === 0) return null;
  const presented = createHash("sha256").update(header).digest();
  let match: Operator | null = null;
  for (const key of keys) {
    if (timingSafeEqual(presented, key.digest) && match === null) {
      match = { role: key.role, keyId: key.keyId };
    }
  }
  return match;
}

/**
 * Reviewer surface. Deliberately separate from user/advertiser auth: it is
 * gated by operator keys, and every decision is written to fraud_logs with
 * the reviewer note and the fingerprint of the key that made it, so manual
 * actions are auditable per person.
 */
export async function adminRoutes(app: FastifyInstance, ctx: AppContext) {
  // eSewa and Khalti are paid in rupees: show the operator what the dollar
  // amount comes to at the configured rate. Advisory only; the ledger debit
  // stays in dollars.
  const withLocalAmount = <T extends { method: string | null; amountMicro: bigint }>(row: T) =>
    row.method && isNepalWalletMethod(row.method) && ctx.env.NPR_PER_USD
      ? {
          ...row,
          localAmountMinor: nprMinorForUsdMicro(row.amountMicro, ctx.env.NPR_PER_USD).toString(),
          localCurrency: FUNDING.NEPAL_CURRENCY,
        }
      : row;

  const keys = operatorKeys(ctx);
  const keyById = new Map(keys.map((key) => [key.keyId, key]));
  const operators = new WeakMap<FastifyRequest, Operator>();

  /** 503 when no operator key is configured: the console fails closed. */
  const refuseWithoutKeys = (reply: FastifyReply): boolean => {
    if (keys.length > 0) return false;
    void reply
      .code(503)
      .send({ error: "admin_disabled", hint: "Set ADMIN_API_KEY or REVIEW_API_KEY on the API." });
    return true;
  };

  /**
   * The key alone, for the steps before a session exists (enrol, sign in).
   * Limited per address: a wrong key costs an attempt.
   */
  const keyOperator = async (req: FastifyRequest, reply: FastifyReply): Promise<Operator | null> => {
    if (!(await rateLimit(req, reply, "admin_key", 20, 10 * 60_000))) return null;
    if (refuseWithoutKeys(reply)) return null;
    const operator = matchOperator(req.headers["x-admin-key"], keys);
    if (!operator) {
      void reply.code(401).send({ error: "invalid_admin_key" });
      return null;
    }
    return operator;
  };

  /**
   * Admit the request when its operator session holds `role` (admin
   * satisfies review). Defaults to admin, so a new route is money-safe unless
   * it opts in. A session comes only from key + authenticator code
   * (`POST /admin/session`); the key alone opens nothing. The role is read
   * from the current key configuration, so removing a key ends its sessions.
   */
  const guard = async (
    req: FastifyRequest,
    reply: FastifyReply,
    role: OperatorRole = "admin",
  ): Promise<Operator | null> => {
    if (!(await rateLimit(req, reply, "admin", 120, 60_000))) return null;
    if (refuseWithoutKeys(reply)) return null;
    const token = req.headers["x-admin-session"];
    if (typeof token !== "string" || token.length === 0 || token.length > 200) {
      void reply.code(401).send({ error: "operator_session_required" });
      return null;
    }
    const [session] = await ctx.db
      .select({ keyId: operatorSessions.keyId, expiresAt: operatorSessions.expiresAt })
      .from(operatorSessions)
      .where(
        and(
          eq(operatorSessions.tokenHash, hashSessionToken(token)),
          isNull(operatorSessions.revokedAt),
          gt(operatorSessions.expiresAt, new Date()),
        ),
      )
      .limit(1);
    const key = session ? keyById.get(session.keyId) : undefined;
    if (!session || !key) {
      void reply.code(401).send({ error: "operator_session_expired" });
      return null;
    }
    const operator: Operator = {
      role: key.role,
      keyId: key.keyId,
      sessionExpiresAt: session.expiresAt.toISOString(),
    };
    if (role === "admin" && operator.role !== "admin") {
      void reply.code(403).send({ error: "admin_role_required" });
      return null;
    }
    operators.set(req, operator);
    return operator;
  };

  /** logFraud with the acting key's fingerprint and role in the detail. */
  const audit = (req: FastifyRequest, entry: Parameters<typeof logFraud>[1]): Promise<void> => {
    const operator = operators.get(req);
    return logFraud(ctx.db, {
      ...entry,
      detail: { ...entry.detail, actorKeyId: operator?.keyId ?? null, actorRole: operator?.role ?? null },
    });
  };

  /** Tell the ops inbox about a change to operator sign-in. Never the key. */
  const alertOps = async (heading: string, paragraphs: string[]): Promise<void> => {
    if (!ctx.env.OPS_ALERT_EMAIL) return;
    try {
      await sendOpsAlertEmail(ctx.env, ctx.env.OPS_ALERT_EMAIL, {
        subject: `MeanTime operator security: ${heading.toLowerCase()}`,
        heading,
        paragraphs,
      });
    } catch (error) {
      // The change is saved and audited; a mail outage must not fail it.
      app.log.warn({ err: error }, "operator security alert email failed");
    }
  };

  const openSession = async (operator: Operator): Promise<{ token: string; expiresAt: string }> => {
    const token = randomToken();
    const expiresAt = new Date(Date.now() + OPERATOR_SESSION_TTL_MS);
    await ctx.db
      .insert(operatorSessions)
      .values({ tokenHash: hashSessionToken(token), keyId: operator.keyId, expiresAt });
    return { token, expiresAt: expiresAt.toISOString() };
  };

  /**
   * Which step a key needs: enrol an authenticator, or enter a code. The
   * first person to hold a key enrols it; see ARCHITECTURE.md "Operator
   * sign-in" for why that is acceptable and how it is watched.
   */
  app.post("/admin/mfa/status", async (req, reply) => {
    const operator = await keyOperator(req, reply);
    if (!operator) return;
    return {
      role: operator.role,
      keyId: operator.keyId,
      enrolled: await isMfaEnabled(ctx, "operator", operator.keyId),
    };
  });

  app.post("/admin/mfa/enroll", async (req, reply) => {
    const operator = await keyOperator(req, reply);
    if (!operator) return;
    const enrollment = await startEnrollment(
      ctx,
      "operator",
      operator.keyId,
      `operator-${operator.keyId}`,
    );
    if (enrollment === "already_enrolled") {
      return reply.code(409).send({ error: "mfa_already_enrolled" });
    }
    return enrollment;
  });

  app.post("/admin/mfa/confirm", async (req, reply) => {
    const operator = await keyOperator(req, reply);
    if (!operator) return;
    if (!(await rateLimit(req, reply, "admin_mfa_code", 10, 10 * 60_000, operator.keyId))) return;
    const body = mfaCodeSchema.parse(req.body);
    const result = await confirmEnrollment(ctx, "operator", operator.keyId, body.code);
    if (result === "no_pending_enrollment") {
      return reply.code(409).send({ error: "no_pending_enrollment" });
    }
    if (result === "invalid_code") return reply.code(401).send({ error: "invalid_mfa_code" });
    operators.set(req, operator);
    await audit(req, {
      severity: "warning",
      rule: "operator_mfa_enrolled",
      detail: { keyId: operator.keyId },
    });
    await alertOps("Authenticator enrolled", [
      `Operator key ${operator.keyId} (${operator.role}) now has an authenticator app and can open the console.`,
      "If nobody on the team just did this, remove that key from ADMIN_API_KEY / REVIEW_API_KEY and restart the API.",
    ]);
    const session = await openSession(operator);
    return {
      recoveryCodes: result.recoveryCodes,
      ...session,
      role: operator.role,
      keyId: operator.keyId,
    };
  });

  /** Open an 8-hour console session with the key plus a code. */
  app.post("/admin/session", async (req, reply) => {
    const operator = await keyOperator(req, reply);
    if (!operator) return;
    if (!(await rateLimit(req, reply, "admin_mfa_code", 10, 10 * 60_000, operator.keyId))) return;
    const body = optionalMfaCodeSchema.parse(req.body ?? {});
    if (!(await isMfaEnabled(ctx, "operator", operator.keyId))) {
      return reply.code(403).send({ error: "mfa_enrollment_required" });
    }
    if (!body.code) return reply.code(401).send({ error: "mfa_required" });
    const check = await checkSecondFactor(ctx, "operator", operator.keyId, body.code);
    if (!check.ok) return reply.code(401).send({ error: "invalid_mfa_code" });
    operators.set(req, operator);
    if (check.method === "recovery") {
      await audit(req, {
        severity: "warning",
        rule: "operator_recovery_code_used",
        detail: { keyId: operator.keyId, recoveryCodesLeft: check.recoveryCodesLeft },
      });
      await alertOps("Recovery code used", [
        `Operator key ${operator.keyId} signed in with a recovery code; ${check.recoveryCodesLeft} left.`,
        "If the authenticator was lost, another admin can reset it in the console (Authenticator reset) or with `pnpm --filter @meantime/api mfa:reset`.",
      ]);
    }
    const session = await openSession(operator);
    return {
      ...session,
      role: operator.role,
      keyId: operator.keyId,
      recoveryCodesLeft: check.recoveryCodesLeft,
    };
  });

  app.post("/admin/session/end", async (req) => {
    const token = req.headers["x-admin-session"];
    if (typeof token === "string" && token.length > 0 && token.length <= 200) {
      await ctx.db
        .update(operatorSessions)
        .set({ revokedAt: new Date() })
        .where(
          and(eq(operatorSessions.tokenHash, hashSessionToken(token)), isNull(operatorSessions.revokedAt)),
        );
    }
    return { ok: true };
  });

  /**
   * Remove an authenticator so its owner can enrol again: an operator key
   * (lost phone), or a member's (support case, after checking who they
   * are). Admin only, audited, and the owner is told.
   */
  app.post("/admin/mfa/reset", async (req, reply) => {
    const operator = await guard(req, reply);
    if (!operator) return;
    const body = mfaResetSchema.parse(req.body);
    if (body.kind === "operator" && body.id === operator.keyId) {
      return reply.code(400).send({ error: "cannot_reset_own_factor" });
    }
    // Support works from the email the member writes from; the id works too.
    // Ids are UUIDs, so anything else is looked up by email, never cast.
    let subjectId = body.id;
    let email: string | undefined;
    if (body.kind !== "operator") {
      const table = body.kind === "user" ? users : advertisers;
      const byEmail = body.id.includes("@");
      if (!byEmail && !UUID_PATTERN.test(body.id)) return reply.code(404).send({ error: "no_factor" });
      const rows = await ctx.db
        .select({ id: table.id, email: table.email })
        .from(table)
        .where(byEmail ? sql`lower(${table.email}) = ${body.id.toLowerCase()}` : eq(table.id, body.id))
        .limit(2);
      const [row] = rows;
      if (!row) return reply.code(404).send({ error: "no_factor" });
      // Emails are stored as typed; two that differ only in case need the id.
      if (rows.length > 1) return reply.code(409).send({ error: "email_ambiguous" });
      subjectId = row.id;
      email = row.email;
    }
    const removed = await removeFactor(ctx, body.kind, subjectId);
    if (!removed) return reply.code(404).send({ error: "no_factor" });
    if (body.kind === "operator") {
      await ctx.db
        .update(operatorSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(operatorSessions.keyId, subjectId), isNull(operatorSessions.revokedAt)));
      await alertOps("Authenticator reset", [
        `Operator key ${subjectId} no longer has an authenticator; its sessions ended. The next person to use that key enrols a new one.`,
      ]);
    } else {
      if (email) {
        try {
          await sendSecurityNoticeEmail(ctx.env, email, {
            subject: "Two-step sign-in was turned off — MeanTime",
            heading: "Two-step sign-in was turned off",
            paragraphs: [
              "MeanTime support removed the authenticator app from your account, as you asked. Your password now signs you in on its own.",
              "Turn two-step sign-in back on from your security settings.",
            ],
            path: body.kind === "user" ? "/profile" : "/advertiser?panel=security",
          });
        } catch (error) {
          app.log.warn({ err: error }, "mfa reset notice email failed");
        }
      }
    }
    await audit(req, {
      severity: "warning",
      rule: "mfa_reset",
      detail: { kind: body.kind, subjectId, notes: body.notes ?? null },
    });
    return { ok: true };
  });

  app.get("/admin/whoami", async (req, reply) => {
    const operator = await guard(req, reply, "review");
    if (!operator) return;
    return operator;
  });

  app.get("/admin/queue", async (req, reply) => {
    const operator = await guard(req, reply, "review");
    if (!operator) return;
    const money = operator.role === "admin";

    const query = (req.query ?? {}) as { filter?: string };
    const campaignWhere =
      query.filter === "active"
        ? eq(campaigns.status, "active")
        : query.filter === "rejected"
          ? eq(campaigns.status, "rejected")
          : query.filter === "all"
            ? undefined
            : or(
                eq(campaigns.status, "draft"),
                eq(campaigns.moderationDecision, "needs_review"),
                eq(campaigns.moderationDecision, "auto_rejected"),
              );

    const [campaignRows, variantRows, taskRows, payoutRows, fundRows] = await Promise.all([
      ctx.db
        .select({
          id: campaigns.id,
          name: campaigns.name,
          headline: campaigns.headline,
          bodyText: campaigns.bodyText,
          ctaText: campaigns.ctaText,
          targetUrl: campaigns.targetUrl,
          // Laya is text-only: the reviewer judges the logo by eye.
          logoDataUrl: campaigns.logoDataUrl,
          status: campaigns.status,
          moderationDecision: campaigns.moderationDecision,
          moderationScore: campaigns.moderationScore,
          moderationReasons: campaigns.moderationReasons,
          createdAt: campaigns.createdAt,
        })
        .from(campaigns)
        // By default, everything that is not approved is visible to a reviewer,
        // including previously rejected copy. `filter=active|rejected|all` lets
        // admins inspect and overturn any decision in either direction.
        .where(campaignWhere)
        .limit(50),
      ctx.db
        .select({
          id: campaignVariants.id,
          campaignId: campaignVariants.campaignId,
          label: campaignVariants.label,
          headline: campaignVariants.headline,
          bodyText: campaignVariants.bodyText,
          ctaText: campaignVariants.ctaText,
          // Variants inherit the campaign's link and logo; the reviewer sees
          // the pill exactly as it would render, even when the parent
          // campaign is already approved and absent from this queue.
          targetUrl: campaigns.targetUrl,
          logoDataUrl: campaigns.logoDataUrl,
          moderationDecision: campaignVariants.moderationDecision,
          moderationScore: campaignVariants.moderationScore,
          moderationReasons: campaignVariants.moderationReasons,
        })
        .from(campaignVariants)
        .innerJoin(campaigns, eq(campaignVariants.campaignId, campaigns.id))
        .where(eq(campaignVariants.moderationDecision, "needs_review"))
        .limit(50),
      ctx.db
        .select({
          id: socialTasks.id,
          userId: socialTasks.userId,
          email: users.email,
          taskType: socialTasks.taskType,
          postUrl: socialTasks.postUrl,
          screenshotKey: socialTasks.screenshotKey,
          rewardMicro: socialTasks.rewardMicro,
          moderationScore: socialTasks.moderationScore,
          moderationReasons: socialTasks.moderationReasons,
          createdAt: socialTasks.createdAt,
        })
        .from(socialTasks)
        .leftJoin(users, eq(socialTasks.userId, users.id))
        .where(eq(socialTasks.status, "pending"))
        .limit(50),
      // Reviewers moderate content only: payouts and top-ups are left out
      // of their queue (the lists stay present, empty, so the shape is fixed).
      !money
        ? []
        : ctx.db
        .select({
          id: payoutRequests.id,
          userId: payoutRequests.userId,
          email: users.email,
          amountMicro: payoutRequests.amountMicro,
          status: payoutRequests.status,
          trustScoreAtRequest: payoutRequests.trustScoreAtRequest,
          trustBreakdown: payoutRequests.trustBreakdown,
          requestedAt: payoutRequests.requestedAt,
          method: payoutDestinations.method,
          address: payoutDestinations.addressDisplay,
        })
        .from(payoutRequests)
        .leftJoin(users, eq(payoutRequests.userId, users.id))
        .leftJoin(payoutDestinations, eq(payoutRequests.destinationId, payoutDestinations.id))
        .where(inArray(payoutRequests.status, ["auditing", "frozen"]))
        .limit(50),
      !money
        ? []
        : ctx.db
        .select({
          id: advertiserFundRequests.id,
          advertiserId: advertiserFundRequests.advertiserId,
          companyName: advertisers.companyName,
          email: advertisers.email,
          amountMicro: advertiserFundRequests.amountMicro,
          method: advertiserFundRequests.method,
          reference: advertiserFundRequests.reference,
          payerReference: advertiserFundRequests.payerReference,
          localAmountMinor: advertiserFundRequests.localAmountMinor,
          localCurrency: advertiserFundRequests.localCurrency,
          paidReportedAt: advertiserFundRequests.paidReportedAt,
          campaignName: campaigns.name,
          status: advertiserFundRequests.status,
          requestedAt: advertiserFundRequests.requestedAt,
        })
        .from(advertiserFundRequests)
        .innerJoin(advertisers, eq(advertiserFundRequests.advertiserId, advertisers.id))
        .leftJoin(campaigns, eq(advertiserFundRequests.campaignId, campaigns.id))
        // An open card checkout is settled by Stripe's signed webhook, not by
        // a person: showing it here invites a second, manual credit.
        .where(and(eq(advertiserFundRequests.status, "pending"), ne(advertiserFundRequests.method, "stripe")))
        .orderBy(advertiserFundRequests.requestedAt)
        .limit(50),
    ]);

    const balances = await advertiserBalances(
      ctx,
      fundRows.map((row) => row.advertiserId),
    );

    return {
      campaigns: campaignRows.map((row) => withRecommendation(row)),
      variants: variantRows.map((row) => withRecommendation(row)),
      tasks: taskRows.map((row) => withRecommendation(row)),
      payouts: payoutRows.map(withLocalAmount),
      funds: fundRows.map((row) => ({
        ...row,
        balanceMicro: (balances.get(row.advertiserId) ?? 0n).toString(),
      })),
    };
  });

  app.get("/admin/campaigns", async (req, reply) => {
    if (!(await guard(req, reply, "review"))) return;
    const query = (req.query ?? {}) as { status?: string; decision?: string; limit?: string };
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));

    const conditions = [];
    if (query.status) conditions.push(eq(campaigns.status, query.status as any));
    if (query.decision) conditions.push(eq(campaigns.moderationDecision, query.decision as any));
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await ctx.db
      .select({
        id: campaigns.id,
        name: campaigns.name,
        headline: campaigns.headline,
        bodyText: campaigns.bodyText,
        ctaText: campaigns.ctaText,
        targetUrl: campaigns.targetUrl,
        logoDataUrl: campaigns.logoDataUrl,
        status: campaigns.status,
        moderationDecision: campaigns.moderationDecision,
        moderationScore: campaigns.moderationScore,
        moderationReasons: campaigns.moderationReasons,
        createdAt: campaigns.createdAt,
      })
      .from(campaigns)
      .where(whereClause)
      .orderBy(desc(campaigns.createdAt))
      .limit(limit);

    return { campaigns: rows.map((row) => withRecommendation(row)) };
  });

  app.post("/admin/campaigns/:id/review", async (req, reply) => {
    if (!(await guard(req, reply, "review"))) return;
    const { id } = req.params as { id: string };
    const body = reviewSchema.parse(req.body);

    const [existing] = await ctx.db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });

    const approve = body.decision === "approve";
    const note = body.notes?.trim();
    const updated = await ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .update(campaigns)
        .set({
          status: approve ? "active" : "rejected",
          moderationDecision: approve ? "auto_approved" : "auto_rejected",
          moderationReasons: [
            ...existing.moderationReasons,
            `reviewer:${approve ? "approved" : "rejected"}${note ? `:${note}` : ""}`,
          ],
          moderatedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, id))
        .returning();
      if (!row) return null;

      // Approval no longer requires prepaid funds: tell the advertiser whether
      // the campaign is already serving or waits on a top-up. Re-approving a
      // live campaign (an edit) is silent.
      if (approve && existing.status !== "active") {
        const balance = await balanceOf(tx, ACCOUNTS.advertiser(row.advertiserId));
        const funded = balance >= row.cpiMicro;
        await notify(tx, { advertiserId: row.advertiserId }, funded
          ? {
              kind: "campaign_live",
              title: `${row.name} is live`,
              body: "Approved by review. It is now eligible to show to MeanTime members while your balance lasts.",
              link: "/advertiser",
            }
          : {
              kind: "campaign_approved",
              title: `${row.name} is approved`,
              body: "Add funds to put it live. Ads only show while your balance covers a verified view.",
              link: `/advertiser?pay=${row.id}`,
            });
      } else if (!approve && existing.status !== "rejected") {
        await notify(tx, { advertiserId: row.advertiserId }, {
          kind: "campaign_rejected",
          title: `${row.name} was not approved`,
          body: "It did not pass review and will not show. Edit the copy and save to send it back for review.",
          link: "/advertiser",
        });
      }
      return row;
    });
    if (!updated) return reply.code(404).send({ error: "not_found" });

    // If an active campaign was overturned to rejected, immediately expire all in-flight unconsumed leases!
    if (!approve) {
      await ctx.db
        .update(adLeases)
        .set({ expiresAt: new Date() })
        .where(and(eq(adLeases.campaignId, id), sql`${adLeases.consumedAt} IS NULL`));
    }

    await audit(req, {
      severity: "info",
      rule: approve ? "admin_campaign_approved" : "admin_campaign_rejected",
      detail: { campaignId: id, notes: note ?? null, previousStatus: existing.status, previousDecision: existing.moderationDecision },
    });
    return updated;
  });

  app.post("/admin/variants/:id/review", async (req, reply) => {
    if (!(await guard(req, reply, "review"))) return;
    const { id } = req.params as { id: string };
    const body = reviewSchema.parse(req.body);

    const [existing] = await ctx.db
      .select()
      .from(campaignVariants)
      .where(eq(campaignVariants.id, id))
      .limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });

    const approve = body.decision === "approve";
    const note = body.notes?.trim();
    const [updated] = await ctx.db
      .update(campaignVariants)
      .set({
        moderationDecision: approve ? "auto_approved" : "auto_rejected",
        moderationReasons: [
          ...existing.moderationReasons,
          `reviewer:${approve ? "approved" : "rejected"}${note ? `:${note}` : ""}`,
        ],
      })
      .where(eq(campaignVariants.id, id))
      .returning();

    await audit(req, {
      severity: "info",
      rule: approve ? "admin_variant_approved" : "admin_variant_rejected",
      detail: { variantId: id, campaignId: existing.campaignId, notes: note ?? null, previousDecision: existing.moderationDecision },
    });
    return updated;
  });

  app.post("/admin/tasks/:id/review", async (req, reply) => {
    const operator = await guard(req, reply, "review");
    if (!operator) return;
    const { id } = req.params as { id: string };
    const body = reviewSchema.parse(req.body);
    const approve = body.decision === "approve";
    const note = body.notes?.trim();

    // Approving pays money out of the promo budget, so it is an admin
    // decision; a reviewer can only turn proof down.
    if (approve && operator.role !== "admin") {
      return reply.code(403).send({ error: "admin_role_required" });
    }

    type TaskRow = typeof socialTasks.$inferSelect;
    const outcome = await ctx.db.transaction(async (tx): Promise<
      { error: "not_found" | "already_resolved" | "admin_role_required" } | { task: TaskRow; existing: TaskRow }
    > => {
      // Lock the row so two reviewers (or a double click) cannot both read the
      // old status and post the reward or the reversal twice.
      const [existing] = await tx
        .select()
        .from(socialTasks)
        .where(eq(socialTasks.id, id))
        .for("update")
        .limit(1);
      if (!existing) return { error: "not_found" };
      // Taking an approved reward back moves money too.
      if (existing.status === "approved" && operator.role !== "admin") {
        return { error: "admin_role_required" };
      }
      const [task] = await tx
        .update(socialTasks)
        .set({
          status: approve ? "approved" : "rejected",
          reviewerNotes: note ?? null,
          reviewedAt: new Date(),
        })
        .where(and(eq(socialTasks.id, id), eq(socialTasks.status, existing.status)))
        .returning();
      if (!task) return { error: "already_resolved" };

      if (approve && existing.status !== "approved") {
        await notify(tx, { userId: task.userId }, {
          kind: "task_approved",
          title: "Task approved",
          body: `${dollars(task.rewardMicro)} was added to your balance.`,
          link: "/tasks",
        });
      } else if (!approve && existing.status !== "rejected") {
        await notify(tx, { userId: task.userId }, {
          kind: "task_rejected",
          title: "Task not approved",
          body: existing.status === "approved"
            ? `The proof did not hold up on a second look, so ${dollars(task.rewardMicro)} was taken back.`
            : "The proof did not match the task. You can submit it again.",
          link: "/tasks",
        });
      }

      // Transition from unapproved/pending/rejected to approved: post reward credit
      if (approve && existing.status !== "approved") {
        await postTransfer(tx, {
          entryType: "social_task_reward",
          from: ACCOUNTS.platformPromoLiability,
          to: ACCOUNTS.user(task.userId),
          amountMicro: task.rewardMicro,
          referenceType: "social_task",
          referenceId: task.id,
          memo: "Social task approved by reviewer",
        });
      }
      // Transition from approved to rejected: reverse reward debit
      else if (!approve && existing.status === "approved") {
        await postTransfer(tx, {
          entryType: "social_task_reward",
          from: ACCOUNTS.user(task.userId),
          to: ACCOUNTS.platformPromoLiability,
          amountMicro: task.rewardMicro,
          referenceType: "social_task",
          referenceId: task.id,
          memo: "Social task reversed/rejected by reviewer",
        });
      }
      return { task, existing };
    });

    if ("error" in outcome) {
      const code = outcome.error === "not_found" ? 404 : outcome.error === "admin_role_required" ? 403 : 409;
      return reply.code(code).send({ error: outcome.error });
    }
    const { task: updated, existing } = outcome;

    await audit(req, {
      userId: existing.userId,
      severity: "info",
      rule: approve ? "admin_task_approved" : "admin_task_rejected",
      detail: { taskId: id, notes: note ?? null, previousStatus: existing.status },
    });
    return updated;
  });

  app.post("/admin/payouts/:id/review", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const { id } = req.params as { id: string };
    const body = reviewSchema.parse(req.body);

    const [existing] = await ctx.db
      .select()
      .from(payoutRequests)
      .where(eq(payoutRequests.id, id))
      .limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });
    if (existing.status !== "auditing" && existing.status !== "frozen") {
      return reply.code(409).send({ error: "already_resolved" });
    }

    const approve = body.decision === "approve";
    const note = body.notes?.trim();

    const outcome = await ctx.db.transaction(async (tx) => {
      // Lock the request first: the debit or refund below depends on the
      // status it is leaving, so that status must not change under us.
      const [locked] = await tx
        .select()
        .from(payoutRequests)
        .where(eq(payoutRequests.id, id))
        .for("update")
        .limit(1);
      if (!locked || (locked.status !== "auditing" && locked.status !== "frozen")) {
        return { error: "already_resolved" } as const;
      }
      if (approve) {
        // A frozen request was never debited; a reviewed approval performs the
        // debit now. An auditing request already moved the money at request
        // time, so only its status changes.
        if (locked.status === "frozen") {
          const [user] = await tx
            .select()
            .from(users)
            .where(eq(users.id, existing.userId))
            .for("update")
            .limit(1);
          if (!user) return { error: "user_missing" } as const;
          const available = await balanceOf(tx, ACCOUNTS.user(existing.userId));
          if (available < existing.amountMicro) return { error: "insufficient_balance" } as const;
        }
        const [request] = await tx
          .update(payoutRequests)
          .set({ status: "approved", resolvedAt: new Date(), failureReason: null })
          .where(
            and(
              eq(payoutRequests.id, id),
              inArray(payoutRequests.status, ["auditing", "frozen"]),
            ),
          )
          .returning();
        if (!request) return { error: "already_resolved" } as const;

        if (locked.status === "frozen") {
          await postTransfer(tx, {
            entryType: "payout_debit",
            from: ACCOUNTS.user(existing.userId),
            to: ACCOUNTS.platformFloat,
            amountMicro: existing.amountMicro,
            referenceType: "payout",
            referenceId: existing.id,
            memo: "Frozen payout approved and debited by reviewer",
          });
        }
        await notify(tx, { userId: existing.userId }, {
          kind: "payout_approved",
          title: "Payout approved",
          body: `Your ${dollars(existing.amountMicro)} payout passed review and is queued to send.`,
          link: "/payouts",
        });
        return { request } as const;
      }

      const [request] = await tx
        .update(payoutRequests)
        .set({ status: "rejected", resolvedAt: new Date(), failureReason: note ?? "reviewer_rejected" })
        .where(
          and(eq(payoutRequests.id, id), inArray(payoutRequests.status, ["auditing", "frozen"])),
        )
        .returning();
      if (!request) return { error: "already_resolved" } as const;

      // Auditing requests already debited the user; rejection refunds them.
      if (locked.status === "auditing") {
        await postTransfer(tx, {
          entryType: "adjustment",
          from: ACCOUNTS.platformFloat,
          to: ACCOUNTS.user(existing.userId),
          amountMicro: existing.amountMicro,
          referenceType: "payout",
          referenceId: existing.id,
          memo: "Payout rejected by reviewer — refund",
        });
      }
      await notify(tx, { userId: existing.userId }, {
        kind: "payout_rejected",
        title: "Payout not approved",
        body: locked.status === "auditing"
          ? `Your ${dollars(existing.amountMicro)} payout did not pass review and was returned to your balance.`
          : `Your ${dollars(existing.amountMicro)} payout did not pass review.`,
        link: "/payouts",
      });
      return { request } as const;
    });

    if ("error" in outcome) {
      if (outcome.error === "insufficient_balance") return reply.code(400).send({ error: outcome.error });
      return reply.code(409).send({ error: outcome.error });
    }

    await audit(req, {
      userId: existing.userId,
      severity: approve ? "info" : "warning",
      rule: approve ? "admin_payout_approved" : "admin_payout_rejected",
      detail: { payoutId: id, amountMicro: existing.amountMicro.toString(), notes: note ?? null },
    });
    return outcome.request;
  });

  app.get("/admin/payouts", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const query = (req.query ?? {}) as { status?: string; limit?: string };
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));

    const whereClause =
      query.status && query.status !== "all"
        ? eq(payoutRequests.status, query.status as any)
        : undefined;

    const rows = await ctx.db
      .select({
        id: payoutRequests.id,
        userId: payoutRequests.userId,
        userEmail: users.email,
        amountMicro: payoutRequests.amountMicro,
        status: payoutRequests.status,
        method: payoutDestinations.method,
        addressDisplay: payoutDestinations.addressDisplay,
        processorReference: payoutRequests.processorReference,
        trustScoreAtRequest: payoutRequests.trustScoreAtRequest,
        failureReason: payoutRequests.failureReason,
        requestedAt: payoutRequests.requestedAt,
        resolvedAt: payoutRequests.resolvedAt,
      })
      .from(payoutRequests)
      .leftJoin(users, eq(payoutRequests.userId, users.id))
      .leftJoin(payoutDestinations, eq(payoutRequests.destinationId, payoutDestinations.id))
      .where(whereClause)
      .orderBy(desc(payoutRequests.requestedAt))
      .limit(limit);

    return { payouts: rows.map(withLocalAmount) };
  });

  app.post("/admin/payouts/:id/settle", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const { id } = req.params as { id: string };
    const body = settlePayoutSchema.parse(req.body);

    const [existing] = await ctx.db
      .select()
      .from(payoutRequests)
      .where(eq(payoutRequests.id, id))
      .limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });
    // Only an approved request is sent: an auditing one has not passed review.
    if (existing.status !== "approved") {
      return reply.code(409).send({ error: "payout_not_in_settleable_state", status: existing.status });
    }

    const updated = await ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .update(payoutRequests)
        .set({
          status: "paid",
          processorReference: body.processorReference.trim(),
          resolvedAt: new Date(),
          failureReason: null,
        })
        .where(and(eq(payoutRequests.id, id), eq(payoutRequests.status, "approved")))
        .returning();
      if (!row) return null;
      await notify(tx, { userId: existing.userId }, {
        kind: "payout_paid",
        title: "Payout sent",
        body: `${dollars(existing.amountMicro)} is on its way. Allow your provider's usual time for it to arrive.`,
        link: "/payouts",
      });
      return row;
    });
    if (!updated) return reply.code(409).send({ error: "payout_not_in_settleable_state" });

    await audit(req, {
      userId: existing.userId,
      severity: "info",
      rule: "admin_payout_settled",
      detail: {
        payoutId: id,
        amountMicro: existing.amountMicro.toString(),
        processorReference: body.processorReference.trim(),
        notes: body.notes?.trim() ?? null,
      },
    });

    return updated;
  });

  /**
   * An approved payout that could not be sent (wrong wallet, provider
   * refusal). The user was debited at request or approval time, so closing it
   * refunds `platform:float` → `user:{id}` in the same transaction.
   */
  app.post("/admin/payouts/:id/fail", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const { id } = req.params as { id: string };
    const body = failPayoutSchema.parse(req.body);
    const reason = body.reason.trim();

    const updated = await ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .update(payoutRequests)
        .set({ status: "rejected", resolvedAt: new Date(), failureReason: reason })
        .where(and(eq(payoutRequests.id, id), eq(payoutRequests.status, "approved")))
        .returning();
      if (!row) return null;
      await postTransfer(tx, {
        entryType: "adjustment",
        from: ACCOUNTS.platformFloat,
        to: ACCOUNTS.user(row.userId),
        amountMicro: row.amountMicro,
        referenceType: "payout",
        referenceId: row.id,
        memo: "Payout could not be sent — refund",
      });
      await notify(tx, { userId: row.userId }, {
        kind: "payout_rejected",
        title: "Payout could not be sent",
        body: `We could not send your ${dollars(row.amountMicro)} payout, so it was returned to your balance. Check your payout details and request it again.`,
        link: "/payouts",
      });
      return row;
    });
    if (!updated) {
      const [exists] = await ctx.db
        .select({ id: payoutRequests.id })
        .from(payoutRequests)
        .where(eq(payoutRequests.id, id))
        .limit(1);
      return reply.code(exists ? 409 : 404).send({ error: exists ? "payout_not_failable" : "not_found" });
    }

    await audit(req, {
      userId: updated.userId,
      severity: "warning",
      rule: "admin_payout_failed",
      detail: { payoutId: id, amountMicro: updated.amountMicro.toString(), reason },
    });
    return updated;
  });

  /* ------------------------- advertiser top-ups -------------------------- */

  app.get("/admin/funds", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const query = (req.query ?? {}) as { status?: string; limit?: string };
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 50));
    const status = z
      .enum(["pending", "approved", "rejected", "cancelled"])
      .optional()
      .safeParse(query.status === "all" ? undefined : query.status);
    if (!status.success) return reply.code(400).send({ error: "validation_failed" });

    const rows = await ctx.db
      .select({
        id: advertiserFundRequests.id,
        advertiserId: advertiserFundRequests.advertiserId,
        companyName: advertisers.companyName,
        email: advertisers.email,
        amountMicro: advertiserFundRequests.amountMicro,
        method: advertiserFundRequests.method,
        reference: advertiserFundRequests.reference,
        payerReference: advertiserFundRequests.payerReference,
        surchargeMicro: advertiserFundRequests.surchargeMicro,
        localAmountMinor: advertiserFundRequests.localAmountMinor,
        localCurrency: advertiserFundRequests.localCurrency,
        paidReportedAt: advertiserFundRequests.paidReportedAt,
        processorSessionId: advertiserFundRequests.processorSessionId,
        campaignName: campaigns.name,
        status: advertiserFundRequests.status,
        receiptReference: advertiserFundRequests.receiptReference,
        reviewerNotes: advertiserFundRequests.reviewerNotes,
        requestedAt: advertiserFundRequests.requestedAt,
        resolvedAt: advertiserFundRequests.resolvedAt,
      })
      .from(advertiserFundRequests)
      .innerJoin(advertisers, eq(advertiserFundRequests.advertiserId, advertisers.id))
      .leftJoin(campaigns, eq(advertiserFundRequests.campaignId, campaigns.id))
      .where(status.data ? eq(advertiserFundRequests.status, status.data) : undefined)
      .orderBy(desc(advertiserFundRequests.requestedAt))
      .limit(limit);
    const balances = await advertiserBalances(
      ctx,
      rows.map((row) => row.advertiserId),
    );
    return {
      funds: rows.map((row) => ({
        ...row,
        balanceMicro: (balances.get(row.advertiserId) ?? 0n).toString(),
      })),
    };
  });

  /**
   * Record that an advertiser's transfer arrived (or did not). With the
   * signed Stripe webhook, approval is the only way prepaid balance enters
   * the ledger: `platform:cash` → `advertiser:{id}` (`approveFundRequest`),
   * in the same transaction that closes the request, and only from `pending`
   * so a double click cannot credit twice.
   */
  app.post("/admin/funds/:id/review", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const { id } = req.params as { id: string };
    const body = fundReviewSchema.parse(req.body);
    const approve = body.decision === "approve";
    const receipt = body.receiptReference?.trim();
    const note = body.notes?.trim() || null;
    if (approve && !receipt) return reply.code(400).send({ error: "receipt_reference_required" });
    // The note is the reason the advertiser reads, so a rejection must carry one.
    if (!approve && !note) return reply.code(400).send({ error: "reason_required" });
    if (approve) {
      const [request] = await ctx.db
        .select({ method: advertiserFundRequests.method })
        .from(advertiserFundRequests)
        .where(eq(advertiserFundRequests.id, id))
        .limit(1);
      // Card money is credited only by the signed Stripe webhook.
      if (request?.method === "stripe") return reply.code(409).send({ error: "card_credited_by_webhook" });
    }

    // A card request still has a live Checkout Session. Expire it before
    // rejecting, or the advertiser could pay a request that is already closed.
    if (!approve) {
      const [open] = await ctx.db
        .select({ method: advertiserFundRequests.method, sessionId: advertiserFundRequests.processorSessionId })
        .from(advertiserFundRequests)
        .where(and(eq(advertiserFundRequests.id, id), eq(advertiserFundRequests.status, "pending")))
        .limit(1);
      if (open?.method === "stripe" && open.sessionId && ctx.env.STRIPE_SECRET_KEY) {
        const closed = await closeCheckoutSession(ctx.env.STRIPE_SECRET_KEY, open.sessionId);
        if (closed === "paid") return reply.code(409).send({ error: "payment_in_progress" });
        if (closed === "error") return reply.code(502).send({ error: "stripe_error" });
      }
    }

    const outcome = await ctx.db.transaction(async (tx) => {
      if (approve) {
        return approveFundRequest(tx, id, {
          receiptReference: receipt ?? "",
          reviewerNotes: note,
          from: ["pending"],
          memo: "Advertiser top-up received",
          excludeCard: true,
        });
      }
      const [request] = await tx
        .update(advertiserFundRequests)
        .set({ status: "rejected", receiptReference: null, reviewerNotes: note, resolvedAt: new Date() })
        .where(and(eq(advertiserFundRequests.id, id), eq(advertiserFundRequests.status, "pending")))
        .returning();
      if (!request) return null;
      await notify(tx, { advertiserId: request.advertiserId }, {
        kind: "funds_not_received",
        title: `Payment ${request.reference} not matched`,
        // The reviewer's note is the advertiser-facing reason (the studio shows
        // it on the request too), so the console asks for one on a rejection.
        body: note
          ? `We could not credit this request: ${note.replace(/[.\s]+$/, "")}. Nothing was taken from your balance; open a new request or contact support.`
          : "We could not match a transfer to this reference. Nothing was taken from your balance; open a new request or contact support.",
        link: "/advertiser",
      });
      return request;
    });

    if (!outcome) {
      const [exists] = await ctx.db
        .select({ id: advertiserFundRequests.id })
        .from(advertiserFundRequests)
        .where(eq(advertiserFundRequests.id, id))
        .limit(1);
      return reply.code(exists ? 409 : 404).send({ error: exists ? "already_resolved" : "not_found" });
    }

    await audit(req, {
      severity: approve ? "info" : "warning",
      rule: approve ? "admin_fund_approved" : "admin_fund_rejected",
      detail: {
        fundRequestId: id,
        advertiserId: outcome.advertiserId,
        amountMicro: outcome.amountMicro.toString(),
        receiptReference: receipt ?? null,
        notes: note,
      },
    });
    const balance = await balanceOf(ctx.db, ACCOUNTS.advertiser(outcome.advertiserId));
    return { ...outcome, balanceMicro: balance.toString() };
  });

  /* --------------------------- reserve health ---------------------------- */

  /**
   * Real figures for the console's reserve panel. Everything is derived from
   * the ledger and open requests at read time; nothing here is cached or
   * estimated except merch, which uses each milestone's estimated unit cost.
   */
  app.get("/admin/overview", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const [
      revenue,
      promo,
      cash,
      advertiserPrepaid,
      userAvailable,
      userPending,
      [payoutOpen],
      [merch],
      [counts],
    ] = await Promise.all([
      balanceOf(ctx.db, ACCOUNTS.platformRevenue),
      balanceOf(ctx.db, ACCOUNTS.platformPromoLiability),
      balanceOf(ctx.db, ACCOUNTS.platformCash),
      advertiserFundsSplit(ctx),
      prefixTotal(ctx, "user:"),
      prefixTotal(ctx, "user_pending:"),
      ctx.db
        .select({
          open: sql<string>`coalesce(sum(${payoutRequests.amountMicro}) filter (where ${payoutRequests.status} in ('requested','auditing','approved')), 0)`,
          frozen: sql<string>`coalesce(sum(${payoutRequests.amountMicro}) filter (where ${payoutRequests.status} = 'frozen'), 0)`,
        })
        .from(payoutRequests),
      ctx.db
        .select({
          total: sql<string>`coalesce(sum(${rewardMilestones.estimatedCostMicro}), 0)`,
          claims: sql<number>`count(*)`,
        })
        .from(userRewards)
        .innerJoin(rewardMilestones, eq(userRewards.milestoneId, rewardMilestones.id))
        .where(inArray(userRewards.claimStatus, ["requested", "approved"])),
      ctx.db.execute<{
        campaigns: number;
        variants: number;
        tasks: number;
        payouts: number;
        funds: number;
        insights: number;
        merch: number;
      }>(sql`select
        (select count(*)::int from campaigns where status = 'draft' or moderation_decision in ('needs_review','auto_rejected')) as campaigns,
        (select count(*)::int from campaign_variants where moderation_decision = 'needs_review') as variants,
        (select count(*)::int from social_tasks where status = 'pending') as tasks,
        (select count(*)::int from payout_requests where status in ('auditing','frozen')) as payouts,
        (select count(*)::int from advertiser_fund_requests where status = 'pending') as funds,
        (select count(*)::int from insights where editorial_status = 'needs_review') as insights,
        (select count(*)::int from user_rewards where claim_status in ('requested','approved')) as merch`).then((r) => r.rows),
    ]);

    // The 45% pool pays for promotions (welcome, referral and task rewards
    // come out of platform:promo_liability, which runs negative) and merch.
    const promoSpent = promo < 0n ? -promo : 0n;
    const merchCommitted = BigInt(merch?.total ?? "0");
    const committed = promoSpent + merchCommitted;
    const headroom = revenue - committed;
    const healthPct =
      revenue <= 0n ? (committed > 0n ? 0 : 100) : Math.max(0, Math.min(100, Number((headroom * 100n) / revenue)));

    return {
      reserve: {
        revenueMicro: revenue.toString(),
        promoSpentMicro: promoSpent.toString(),
        merchCommittedMicro: merchCommitted.toString(),
        headroomMicro: headroom.toString(),
        healthPct,
      },
      funds: {
        cashReceivedMicro: (cash < 0n ? -cash : cash).toString(),
        advertiserPrepaidMicro: advertiserPrepaid.prepaid.toString(),
        advertiserOverdrawnMicro: advertiserPrepaid.overdrawn.toString(),
        advertiserOverdrawnCount: advertiserPrepaid.overdrawnCount,
      },
      liabilities: {
        userAvailableMicro: userAvailable.toString(),
        userPendingMicro: userPending.toString(),
        payoutsOpenMicro: payoutOpen?.open ?? "0",
        payoutsFrozenMicro: payoutOpen?.frozen ?? "0",
        merchClaims: Number(merch?.claims ?? 0),
      },
      counts: counts ?? {
        campaigns: 0,
        variants: 0,
        tasks: 0,
        payouts: 0,
        funds: 0,
        insights: 0,
        merch: 0,
      },
      // Null until the first scheduled check (a minute after boot) or a
      // manual GET /admin/ledger/reconcile on this instance.
      ledgerCheck: lastLedgerCheck(),
      // This instance's view of Laya, from the classifier calls it has made.
      moderationService: ctx.env.LAYA_ENABLED ? moderationServiceStatus() : null,
      geoIp: geoIpLoaded(),
    };
  });

  /* -------------------- advertiser educational insights ------------------ */

  app.get("/admin/insights", async (req, reply) => {
    if (!(await guard(req, reply, "review"))) return;
    return ctx.db
      .select()
      .from(insights)
      .where(inArray(insights.editorialStatus, ["needs_review", "rejected", "suspended"]))
      .orderBy(desc(insights.createdAt))
      .limit(100);
  });

  app.post("/admin/insights/:id/review", async (req, reply) => {
    if (!(await guard(req, reply, "review"))) return;
    const { id } = req.params as { id: string };
    const body = insightReviewSchema.parse(req.body);
    const [existing] = await ctx.db.select().from(insights).where(eq(insights.id, id)).limit(1);
    if (!existing) return reply.code(404).send({ error: "not_found" });

    const nextStatus =
      body.decision === "approve"
        ? "published"
        : body.decision === "suspend"
          ? "suspended"
          : "rejected";
    const [updated] = await ctx.db
      .update(insights)
      .set({
        editorialStatus: nextStatus,
        publishedAt: body.decision === "approve" ? new Date() : existing.publishedAt,
        lastReviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(insights.id, id))
      .returning();

    await ctx.db.insert(insightReviews).values({
      insightId: id,
      reviewType: "human",
      reviewerId: "operator",
      decision: body.decision,
      reason: body.notes ?? null,
      metadata: { previousStatus: existing.editorialStatus },
    });
    await audit(req, {
      severity: "info",
      rule: `admin_insight_${body.decision}`,
      detail: { insightId: id, notes: body.notes ?? null },
    });
    return updated;
  });

  /* ------------------------- referral funding audit ---------------------- */

  app.get("/admin/referrals", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    return ctx.db
      .select()
      .from(referrals)
      .orderBy(desc(referrals.createdAt))
      .limit(100);
  });

  /* ---------------------------- reward claims ---------------------------- */

  app.get("/admin/rewards", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    // The list never carries the address: only whether one is on file and its
    // country. Opening it is a separate, audited request.
    const rows = await ctx.db
      .select({
        id: userRewards.id,
        userId: userRewards.userId,
        email: users.email,
        milestone: rewardMilestones.name,
        rewardType: rewardMilestones.rewardType,
        rewardDescription: rewardMilestones.rewardDescription,
        estimatedCostMicro: rewardMilestones.estimatedCostMicro,
        requiredEarningsMicro: rewardMilestones.requiredEarningsMicro,
        claimStatus: userRewards.claimStatus,
        hasShippingAddress: sql<boolean>`${userRewards.shippingSealed} is not null`,
        shippingCountry: userRewards.shippingCountry,
        claimedAt: userRewards.claimedAt,
      })
      .from(userRewards)
      .innerJoin(users, eq(userRewards.userId, users.id))
      .innerJoin(rewardMilestones, eq(userRewards.milestoneId, rewardMilestones.id))
      .where(inArray(userRewards.claimStatus, ["requested", "approved"]))
      .orderBy(desc(userRewards.claimedAt))
      .limit(100);
    return rows.map((r) => ({
      ...r,
      estimatedCostMicro: r.estimatedCostMicro.toString(),
      requiredEarningsMicro: r.requiredEarningsMicro.toString(),
    }));
  });

  /**
   * Open one sealed shipping address for the person packing the parcel. Every
   * reveal is written to fraud_logs (who/what/when — never the address), the
   * response is marked no-store, and it is tighter rate-limited than the rest
   * of the console so the endpoint cannot be used to bulk-export addresses.
   */
  app.post("/admin/rewards/:id/shipping", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    if (!(await rateLimit(req, reply, "admin_shipping_reveal", 30, 3_600_000))) return;
    const { id } = req.params as { id: string };
    const key = ctx.env.SHIPPING_ENCRYPTION_KEY;
    if (!key) return reply.code(503).send({ error: "shipping_unavailable" });
    const [claim] = await ctx.db
      .select({
        id: userRewards.id,
        userId: userRewards.userId,
        claimStatus: userRewards.claimStatus,
        shippingSealed: userRewards.shippingSealed,
      })
      .from(userRewards)
      .where(eq(userRewards.id, id))
      .limit(1);
    if (!claim) return reply.code(404).send({ error: "not_found" });
    if (!["requested", "approved"].includes(claim.claimStatus) || !claim.shippingSealed) {
      return reply.code(409).send({ error: "no_address_on_file" });
    }
    const address = openShipping(key, claim.id, claim.shippingSealed);
    if (!address) {
      await audit(req, {
        userId: claim.userId,
        severity: "warning",
        rule: "admin_shipping_unreadable",
        detail: { rewardId: id },
      });
      return reply.code(422).send({ error: "address_unreadable" });
    }
    await audit(req, {
      userId: claim.userId,
      severity: "info",
      rule: "admin_shipping_revealed",
      detail: { rewardId: id },
    });
    void reply.header("cache-control", "no-store");
    return { address };
  });

  app.post("/admin/rewards/:id/review", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const { id } = req.params as { id: string };
    const body = rewardReviewSchema.parse(req.body);
    const next =
      body.decision === "fulfill" ? "fulfilled" : body.decision === "approve" ? "approved" : "rejected";
    // Approve only an open request; fulfil or reject a request or approval.
    const from: ("requested" | "approved")[] =
      body.decision === "approve" ? ["requested"] : ["requested", "approved"];
    const closing = next === "fulfilled" || next === "rejected";
    const updated = await ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .update(userRewards)
        .set({
          claimStatus: next,
          reviewedAt: new Date(),
          fulfilledAt: body.decision === "fulfill" ? new Date() : null,
          reviewerNotes: body.notes ?? null,
          // Once the parcel ships (or the claim is refused) there is no reason
          // to keep the address: the sealed copy is deleted, the country stays.
          ...(closing ? { shippingSealed: null } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(userRewards.id, id), inArray(userRewards.claimStatus, from)))
        .returning({
          id: userRewards.id,
          userId: userRewards.userId,
          claimStatus: userRewards.claimStatus,
          shippingCountry: userRewards.shippingCountry,
          reviewedAt: userRewards.reviewedAt,
          fulfilledAt: userRewards.fulfilledAt,
          milestoneId: userRewards.milestoneId,
        });
      if (!row) return null;
      const [milestone] = await tx
        .select({ name: rewardMilestones.name, rewardType: rewardMilestones.rewardType })
        .from(rewardMilestones)
        .where(eq(rewardMilestones.id, row.milestoneId))
        .limit(1);
      const reward = milestone?.name ?? "Your reward";
      const physical = milestone?.rewardType === "physical";
      await notify(tx, { userId: row.userId }, next === "approved"
        ? {
            kind: "reward_approved",
            title: `${reward} approved`,
            body: physical ? "Your claim is approved and being packed." : "Your claim is approved and being prepared.",
            link: "/rewards",
          }
        : next === "fulfilled"
          ? {
              kind: "reward_shipped",
              title: physical ? `${reward} shipped` : `${reward} delivered`,
              body: physical
                ? "Your parcel is on its way. We have deleted the shipping address we held for it."
                : "Your reward has been sent.",
              link: "/rewards",
            }
          : {
              kind: "reward_declined",
              title: `${reward} claim declined`,
              body: "This claim could not be fulfilled. Contact support if you think this is a mistake.",
              link: "/rewards",
            });
      return row;
    });
    if (!updated) {
      const [exists] = await ctx.db
        .select({ id: userRewards.id })
        .from(userRewards)
        .where(eq(userRewards.id, id))
        .limit(1);
      return reply.code(exists ? 409 : 404).send({ error: exists ? "invalid_state" : "not_found" });
    }
    await audit(req, {
      userId: updated.userId,
      severity: "info",
      rule: `admin_reward_${body.decision}`,
      detail: { rewardId: id, notes: body.notes ?? null, addressPurged: closing },
    });
    return updated;
  });

  /**
   * Every milestone with its economics: margin at its threshold if it were
   * live alongside the active ones, the most it may cost, and the threshold
   * it would need as costed.
   */
  app.get("/admin/milestones", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const rows = await ctx.db
      .select()
      .from(rewardMilestones)
      .orderBy(rewardMilestones.requiredEarningsMicro, rewardMilestones.name);
    return rows.map((row) => {
      const check = checkLivePlan(rows, row).find((c) => c.id === row.id);
      return { ...row, economics: check ?? null };
    });
  });

  /**
   * Activating a milestone, or re-pricing a live one, is refused when any
   * live checkpoint would leave the platform under the minimum margin. The
   * response carries the numbers the admin needs to fix the plan.
   */
  app.post("/admin/milestones/:id/status", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const { id } = req.params as { id: string };
    const body = milestoneStatusSchema.parse(req.body);
    const result = await ctx.db.transaction(async (tx) => {
      const rows = await tx.select().from(rewardMilestones).for("update");
      const current = rows.find((r) => r.id === id);
      if (!current) return { kind: "not_found" as const };
      if (body.status === "active") {
        const checks = checkLivePlan(rows, { ...current, status: "active" });
        if (checks.some((c) => !c.viable)) return { kind: "unprofitable" as const, checks };
      }
      const [updated] = await tx
        .update(rewardMilestones)
        .set({ status: body.status, updatedAt: new Date() })
        .where(eq(rewardMilestones.id, id))
        .returning();
      return { kind: "ok" as const, updated };
    });
    if (result.kind === "not_found") return reply.code(404).send({ error: "not_found" });
    if (result.kind === "unprofitable") {
      return reply.code(409).send({ error: "milestone_unprofitable", checks: result.checks });
    }
    return result.updated;
  });

  app.post("/admin/milestones/:id/pricing", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const { id } = req.params as { id: string };
    const body = milestonePricingSchema.parse(req.body);
    const result = await ctx.db.transaction(async (tx) => {
      const rows = await tx.select().from(rewardMilestones).for("update");
      const current = rows.find((r) => r.id === id);
      if (!current) return { kind: "not_found" as const };
      const next: MilestoneRow = {
        ...current,
        requiredEarningsMicro:
          body.requiredEarningsMicro === undefined ? current.requiredEarningsMicro : BigInt(body.requiredEarningsMicro),
        estimatedCostMicro:
          body.estimatedCostMicro === undefined ? current.estimatedCostMicro : BigInt(body.estimatedCostMicro),
        bonusMicro: body.bonusMicro === undefined ? current.bonusMicro : BigInt(body.bonusMicro),
      };
      if (next.status === "active") {
        const checks = checkLivePlan(rows, next);
        if (checks.some((c) => !c.viable)) return { kind: "unprofitable" as const, checks };
      }
      const [updated] = await tx
        .update(rewardMilestones)
        .set({
          requiredEarningsMicro: next.requiredEarningsMicro,
          estimatedCostMicro: next.estimatedCostMicro,
          bonusMicro: next.bonusMicro,
          updatedAt: new Date(),
        })
        .where(eq(rewardMilestones.id, id))
        .returning();
      return { kind: "ok" as const, updated };
    });
    if (result.kind === "not_found") return reply.code(404).send({ error: "not_found" });
    if (result.kind === "unprofitable") {
      return reply.code(409).send({ error: "milestone_unprofitable", checks: result.checks });
    }
    await audit(req, {
      severity: "info",
      rule: "admin_milestone_repriced",
      detail: { milestoneId: id, ...body },
    });
    return result.updated;
  });

  /* --------------------------- impression reversal ----------------------- */

  app.post("/admin/impressions/:id/reverse", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const { id } = req.params as { id: string };
    type Outcome =
      | { error: "not_found" | "not_verified" | "campaign_missing" | "spend_missing" }
      | { error: null; impression: typeof impressions.$inferSelect; earnedMicro: bigint };
    // Everything is read under row locks inside the transaction: a second
    // reviewer, or a settlement touching the same campaign, waits instead of
    // working from a stale copy.
    const outcome: Outcome = await ctx.db.transaction(async (tx) => {
      const [impression] = await tx
        .select()
        .from(impressions)
        .where(eq(impressions.id, id))
        .for("update");
      if (!impression) return { error: "not_found" };
      if (!impression.earned || impression.status !== "verified") return { error: "not_verified" };
      const [campaign] = await tx
        .select()
        .from(campaigns)
        .where(eq(campaigns.id, impression.campaignId))
        .for("update");
      if (!campaign) return { error: "campaign_missing" };

      // Refund what was actually charged, read from the settlement's own
      // ledger entry. The campaign's bid may have changed since, and the
      // lease may have carried a different price.
      const [spend] = await tx
        .select({ sum: sql<string>`coalesce(sum(${ledgerEntries.amountMicro}), 0)` })
        .from(ledgerEntries)
        .where(
          and(
            eq(ledgerEntries.entryType, "advertiser_spend"),
            eq(ledgerEntries.referenceType, "impression"),
            eq(ledgerEntries.referenceId, id),
            eq(ledgerEntries.account, ACCOUNTS.platformFloat),
          ),
        );
      const chargedMicro = BigInt(spend?.sum ?? "0");
      if (chargedMicro <= 0n) return { error: "spend_missing" };
      const earnedMicro = impression.earnedMicro;
      const platformMicro = chargedMicro - earnedMicro;

      await tx
        .update(impressions)
        .set({
          earned: false,
          status: "rejected",
          rejectionReasons: [...(impression.rejectionReasons ?? []), "reversed"],
        })
        .where(eq(impressions.id, id));

      // Reversing entries, never deletion. The original impression row and its
      // earning math stay in place for audit.
      if (earnedMicro > 0n) {
        await postTransfer(tx, {
          entryType: "adjustment",
          from: ACCOUNTS.user(impression.userId),
          to: ACCOUNTS.platformFloat,
          amountMicro: earnedMicro,
          referenceType: "impression",
          referenceId: id,
          memo: "Verified impression reversed by reviewer",
        });
      }
      if (platformMicro > 0n) {
        await postTransfer(tx, {
          entryType: "adjustment",
          from: ACCOUNTS.platformRevenue,
          to: ACCOUNTS.platformFloat,
          amountMicro: platformMicro,
          referenceType: "impression",
          referenceId: id,
          memo: "Platform share reversed by reviewer",
        });
      }
      await postTransfer(tx, {
        entryType: "adjustment",
        from: ACCOUNTS.platformFloat,
        to: ACCOUNTS.advertiser(campaign.advertiserId),
        amountMicro: chargedMicro,
        referenceType: "impression",
        referenceId: id,
        memo: "Advertiser refund for reversed impression",
      });

      // Today's spend only holds today's views: a view settled on an earlier
      // UTC day already left spentToday when the day rolled over.
      const settledDay = impression.createdAt.toISOString().slice(0, 10);
      const today = new Date().toISOString().slice(0, 10);
      const countsToday = settledDay === today && campaign.spendDate === today;
      await tx
        .update(campaigns)
        .set({
          spentTotalMicro: sql`greatest(${campaigns.spentTotalMicro} - ${chargedMicro}, 0)`,
          ...(countsToday
            ? { spentTodayMicro: sql`greatest(${campaigns.spentTodayMicro} - ${chargedMicro}, 0)` }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(campaigns.id, campaign.id));

      // Starter and referral bonuses vested on the strength of this view's
      // earnings; if the reversal takes the user back under the vest point,
      // they go back too.
      await maybeRelockStarterBonuses(tx, impression.userId);
      await maybeClawBackReferral(tx, impression.userId);
      return { error: null, impression, earnedMicro };
    });
    if (outcome.error !== null) {
      const missing = outcome.error === "not_found" || outcome.error === "campaign_missing";
      return reply.code(missing ? 404 : 409).send({ error: outcome.error });
    }
    const { impression, earnedMicro } = outcome;

    await audit(req, {
      userId: impression.userId,
      severity: "warning",
      rule: "impression_reversed",
      detail: { impressionId: id, earnedMicro: earnedMicro.toString() },
    });
    return { ...impression, earned: false, status: "rejected" as const };
  });

  /* -------------------- double-entry ledger reconciliation ---------------- */

  app.get("/admin/ledger/reconcile", async (req, reply) => {
    if (!(await guard(req, reply))) return;
    const payload = await reconcileLedger(ctx.db);
    recordLedgerCheck(payload);
    if (!payload.balanced) {
      return reply.code(409).send(payload);
    }
    return payload;
  });
}
