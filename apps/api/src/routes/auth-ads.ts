import type { FastifyInstance, FastifyRequest } from "fastify";
import { and, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";
import argon2 from "argon2";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  CAMPAIGN_DURATION,
  LEASE,
  LOCAL_GEO_CLUSTER,
  EXTENSION_CACHE,
  prefetchRequestSchema,
  validateLeasesRequestSchema,
  refreshTokenSchema,
  registerUserSchema,
  loginSchema,
  mfaVerifySchema,
  verifyEmailSchema,
  resendVerificationSchema,
  requestPasswordResetSchema,
  resetPasswordSchema,
  signLeaseToken,
  type LeaseTokenPayload,
  type PrefetchedAd,
  type PrefetchResponse,
  type ValidateLeasesResponse,
  type PacingState,
  WELCOME_BONUS_MICRO,
  sha256Hex,
} from "@meantime/shared";
import {
  adLeases,
  advertisers,
  authSessions,
  campaigns,
  campaignVariants,
  devices,
  emailVerifications,
  impressions,
  referrals,
  userNetworkEvents,
  users,
} from "@meantime/shared/db";
import {
  campaignWeight,
  filterSelectable,
  weightedSample,
  type SelectionHistory,
} from "../ads-selection.js";
import type { AppContext } from "../context.js";
import { randomToken, signAuthToken, requireUser } from "../context.js";
import { ACCOUNTS, balancesOf, postTransfer, type LedgerTx } from "../ledger.js";
import { pacingFor } from "../fraud/cadence.js";
import { clusterForIp, resolveGeo } from "../geo.js";
import { checkReferralAllowed, creditReferredBonus } from "../referrals.js";
import { loadTargetingInterests } from "../interests.js";
import { logFraud } from "../fraud/trust.js";
import { rateLimit } from "../rate-limit.js";
import { parseMfaChallenge, signMfaChallenge, verifyMfaChallenge } from "../mfa.js";
import { checkSecondFactor, isMfaEnabled } from "../mfa-store.js";
import { sendPasswordResetEmail, sendVerificationEmail } from "../email.js";

const ACCESS_TTL_SECONDS = 60 * 60 * 24 * 30;
const REFRESH_TTL_MS = 60 * 24 * 60 * 60 * 1000;
/** Two contexts of one install may present the same token while one rotates it. */
const REFRESH_REUSE_GRACE_MS = 30_000;

const PASSWORD_RESET_TTL_MINUTES = 30;

/**
 * Stateless, single-use password-reset token:
 *   base64url("<userId>.<expiresAtMs>") "." base64url(HMAC-SHA256)
 * The MAC binds the user, the expiry and a digest of the *current* password
 * hash, so the token stops working the moment the password changes: a used
 * link, or any older link, fails without a table to track them.
 */
function passwordResetMac(secret: string, userId: string, expiresAt: number, passwordHash: string): Buffer {
  const fingerprint = createHash("sha256").update(passwordHash).digest("hex");
  return createHmac("sha256", secret)
    .update(`password_reset|${userId}|${expiresAt}|${fingerprint}`)
    .digest();
}

function signPasswordResetToken(secret: string, userId: string, passwordHash: string): string {
  const expiresAt = Date.now() + PASSWORD_RESET_TTL_MINUTES * 60_000;
  const payload = Buffer.from(`${userId}.${expiresAt}`).toString("base64url");
  const mac = passwordResetMac(secret, userId, expiresAt, passwordHash).toString("base64url");
  return `${payload}.${mac}`;
}

function parsePasswordResetToken(token: string): { userId: string; expiresAt: number; mac: Buffer } | null {
  const [payload, mac, extra] = token.split(".");
  if (!payload || !mac || extra !== undefined) return null;
  const decoded = Buffer.from(payload, "base64url").toString("utf8");
  const dot = decoded.lastIndexOf(".");
  if (dot <= 0) return null;
  const userId = decoded.slice(0, dot);
  const expiresAt = Number(decoded.slice(dot + 1));
  if (!/^[0-9a-f-]{36}$/i.test(userId) || !Number.isSafeInteger(expiresAt)) return null;
  return { userId, expiresAt, mac: Buffer.from(mac, "base64url") };
}

function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Persist a refresh session and return the raw token (only the hash is stored). */
async function issueSession(
  ctx: AppContext,
  userId: string,
  deviceId: string | null,
): Promise<{ refreshToken: string; expiresAt: Date }> {
  const refreshToken = randomToken();
  const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);
  await ctx.db.insert(authSessions).values({
    userId,
    deviceId,
    refreshTokenHash: hashRefreshToken(refreshToken),
    expiresAt,
  });
  return { refreshToken, expiresAt };
}

/** Record a geo/network signal for fraud scoring. Raw IP is hashed, never stored. */
async function recordNetworkEvent(ctx: AppContext, userId: string, ip: string): Promise<void> {
  const geo = resolveGeo(ip, ctx.env.IP_HASH_SALT);
  const today = new Date().toISOString().slice(0, 10);
  await ctx.db
    .insert(userNetworkEvents)
    .values({
      userId,
      ipHash: geo.ipHash,
      geoCluster: geo.cluster,
      asn: geo.asn,
      seenOn: today,
    })
    .onConflictDoNothing();
}

export async function authRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post("/auth/register", async (req, reply) => {
    if (!(await rateLimit(req, reply, "auth_register", 8, 600_000))) return;
    const body = registerUserSchema.parse(req.body);
    const existing = await ctx.db.select({ id: users.id }).from(users).where(eq(users.email, body.email)).limit(1);
    if (existing.length > 0) return reply.code(409).send({ error: "email_taken" });

    const passwordHash = await argon2.hash(body.password);
    const ip = req.ip;
    // Resolve in memory at the edge and persist only the salted hash, so the
    // sybil/self-referral equality checks keep working without a raw IP ever
    // reaching the database.
    const geo = resolveGeo(ip, ctx.env.IP_HASH_SALT);
    const [user] = await ctx.db
      .insert(users)
      .values({
        email: body.email,
        passwordHash,
        displayName: body.displayName ?? null,
        signupIpHash: geo.ipHash,
      })
      .returning();
    if (!user) return reply.code(500).send({ error: "create_failed" });

    let deviceId: string | null = null;
    let fingerprintHash: string | null = null;
    if (body.deviceId && body.fingerprintHash) {
      fingerprintHash = await sha256Hex(body.fingerprintHash);
      const [device] = await ctx.db
        .insert(devices)
        .values({ userId: user.id, fingerprintHash, userAgent: req.headers["user-agent"] ?? null })
        .onConflictDoNothing()
        .returning();
      deviceId = device?.id ?? null;
    }

    // Referral attribution, with self-referral blocked by network/device checks.
    if (body.referralCode) {
      const match = await ctx.db
        .select({ id: users.id })
        .from(users)
        // Core `sha256(bytea)` (Postgres 11+) avoids depending on pgcrypto.
        .where(
          sql`encode(sha256(convert_to('referral:' || ${users.id}::text, 'UTF8')), 'hex') LIKE ${body.referralCode.toLowerCase() + "%"}`,
        )
        .limit(1);
      const referrer = match[0];
      if (referrer && referrer.id !== user.id) {
        const ipHash = geo.ipHash;
        const check = await checkReferralAllowed(ctx.db, {
          referrerId: referrer.id,
          referredIpHash: ipHash,
          referredFingerprintHash: fingerprintHash,
        });
        if (check.eligible) {
          await ctx.db.transaction(async (tx) => {
            const [referral] = await tx
              .insert(referrals)
              .values({
                referrerId: referrer.id,
                referredUserId: user.id,
                referredIpHash: ipHash,
                referredFingerprintHash: fingerprintHash,
              })
              .returning({ id: referrals.id, referredUserId: referrals.referredUserId });
            if (referral) await creditReferredBonus(tx, referral);
          });
        } else {
          await logFraud(ctx.db, {
            userId: user.id,
            severity: "warning",
            rule: "self_referral_blocked",
            detail: { referrerId: referrer.id, reason: check.reason },
          });
        }
      }
    }

    // Welcome bonus: promo liability -> pending; unlocks at $5 of verified ad earnings.
    await ctx.db.transaction(async (tx) => {
      await postTransfer(tx, {
        entryType: "welcome_bonus",
        from: ACCOUNTS.platformPromoLiability,
        to: ACCOUNTS.userPending(user.id),
        amountMicro: BigInt(WELCOME_BONUS_MICRO),
        referenceType: "user",
        referenceId: user.id,
        memo: "Welcome bonus (pending until $5 earned)",
      });
      await tx.update(users).set({ welcomeBonusCredited: true }).where(eq(users.id, user.id));
    });

    const accessToken = signAuthToken(
      { sub: user.id, kind: "user", did: deviceId ?? undefined },
      ctx.env.JWT_SECRET,
      ACCESS_TTL_SECONDS,
    );
    const session = await issueSession(ctx, user.id, deviceId);
    await recordNetworkEvent(ctx, user.id, ip);

    // Issue email verification token and attempt sending verification email
    const verifyToken = randomBytes(32).toString("hex");
    const verifyTokenHash = createHash("sha256").update(verifyToken).digest("hex");
    const verifyExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await ctx.db.insert(emailVerifications).values({
      userId: user.id,
      tokenHash: verifyTokenHash,
      expiresAt: verifyExpiresAt,
    });
    void sendVerificationEmail({
      to: user.email,
      token: verifyToken,
      webOrigin: ctx.env.WEB_ORIGIN,
      env: ctx.env,
    });

    return {
      userId: user.id,
      deviceId,
      accessToken,
      refreshToken: session.refreshToken,
      refreshExpiresAt: session.expiresAt.getTime(),
      emailVerified: false,
    };
  });

  /**
   * Everything after the credentials (and the second factor, when the account
   * has one) are known good: bind the device, mint the tokens.
   */
  const completeLogin = async (
    req: FastifyRequest,
    user: typeof users.$inferSelect,
    device: { deviceId?: string; fingerprintHash?: string },
  ) => {
    let deviceId: string | null = null;
    if (device.deviceId && device.fingerprintHash) {
      const fp = await sha256Hex(device.fingerprintHash);
      const [row] = await ctx.db
        .insert(devices)
        .values({ userId: user.id, fingerprintHash: fp, userAgent: req.headers["user-agent"] ?? null })
        .onConflictDoUpdate({
          target: [devices.userId, devices.fingerprintHash],
          set: { lastSeenAt: new Date() },
        })
        .returning();
      deviceId = row?.id ?? null;
    }
    const accessToken = signAuthToken(
      { sub: user.id, kind: "user", did: deviceId ?? undefined },
      ctx.env.JWT_SECRET,
      ACCESS_TTL_SECONDS,
    );
    const session = await issueSession(ctx, user.id, deviceId);
    await recordNetworkEvent(ctx, user.id, req.ip);
    return {
      userId: user.id,
      deviceId,
      accessToken,
      refreshToken: session.refreshToken,
      refreshExpiresAt: session.expiresAt.getTime(),
      emailVerified: user.emailVerified,
    };
  };

  app.post("/auth/login", async (req, reply) => {
    if (!(await rateLimit(req, reply, "auth_login", 10, 600_000))) return;
    const body = loginSchema.parse(req.body);
    const [user] = await ctx.db.select().from(users).where(eq(users.email, body.email)).limit(1);
    if (!user || !(await argon2.verify(user.passwordHash, body.password))) {
      return reply.code(401).send({ error: "invalid_credentials" });
    }
    // With 2FA on, a correct password earns only a 5-minute challenge.
    if (await isMfaEnabled(ctx, "user", user.id)) {
      return {
        mfaRequired: true,
        mfaToken: signMfaChallenge(ctx.env.JWT_SECRET, "user", user.id, user.passwordHash, Date.now()),
      };
    }
    return completeLogin(req, user, body);
  });

  app.post("/auth/mfa/verify", async (req, reply) => {
    if (!(await rateLimit(req, reply, "auth_mfa", 10, 600_000))) return;
    const body = mfaVerifySchema.parse(req.body);
    const challenge = parseMfaChallenge(body.mfaToken);
    if (!challenge || challenge.kind !== "user") {
      return reply.code(401).send({ error: "mfa_challenge_expired" });
    }
    // Per account as well as per address, so a botnet gets 10 guesses, not 10 each.
    if (!(await rateLimit(req, reply, "auth_mfa_subject", 10, 600_000, challenge.subjectId))) return;
    const [user] = await ctx.db.select().from(users).where(eq(users.id, challenge.subjectId)).limit(1);
    if (!user || !verifyMfaChallenge(ctx.env.JWT_SECRET, challenge, user.passwordHash, Date.now())) {
      return reply.code(401).send({ error: "mfa_challenge_expired" });
    }
    const check = await checkSecondFactor(ctx, "user", user.id, body.code);
    if (!check.ok) {
      if (check.reason === "not_enrolled") return completeLogin(req, user, body);
      return reply.code(401).send({ error: "invalid_mfa_code" });
    }
    if (check.method === "recovery") {
      await logFraud(ctx.db, {
        userId: user.id,
        severity: "info",
        rule: "mfa_recovery_code_used",
        detail: { recoveryCodesLeft: check.recoveryCodesLeft },
      });
    }
    return completeLogin(req, user, body);
  });

  app.post("/auth/verify-email", async (req, reply) => {
    if (!(await rateLimit(req, reply, "auth_verify_email", 15, 600_000))) return;
    const body = verifyEmailSchema.parse(req.body);
    const hash = createHash("sha256").update(body.token).digest("hex");

    const [record] = await ctx.db
      .select()
      .from(emailVerifications)
      .where(and(eq(emailVerifications.tokenHash, hash), gt(emailVerifications.expiresAt, new Date())))
      .limit(1);

    if (!record) {
      return reply.code(400).send({ error: "invalid_or_expired_token" });
    }

    await ctx.db.transaction(async (tx) => {
      await tx.update(users).set({ emailVerified: true }).where(eq(users.id, record.userId));
      await tx.delete(emailVerifications).where(eq(emailVerifications.userId, record.userId));
    });

    return { ok: true, message: "Email verified successfully." };
  });

  app.post("/auth/resend-verification", async (req, reply) => {
    if (!(await rateLimit(req, reply, "auth_resend_verification", 5, 600_000))) return;
    const body = resendVerificationSchema.parse(req.body ?? {});
    let targetUserId: string | null = null;
    let targetEmail: string | null = null;

    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith("Bearer ")) {
      const claims = requireUser(req, reply, ctx.env.JWT_SECRET);
      if (claims?.userId) {
        targetUserId = claims.userId;
      }
    }

    if (targetUserId) {
      const [u] = await ctx.db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
      if (u) {
        targetEmail = u.email;
        if (u.emailVerified) {
          return reply.code(400).send({ error: "already_verified" });
        }
      }
    } else if (body.email) {
      const [u] = await ctx.db.select().from(users).where(eq(users.email, body.email)).limit(1);
      if (u) {
        targetUserId = u.id;
        targetEmail = u.email;
        if (u.emailVerified) {
          return reply.code(400).send({ error: "already_verified" });
        }
      } else {
        return { ok: true, message: "Verification email sent if account exists." };
      }
    } else {
      return reply.code(400).send({ error: "missing_email_or_token" });
    }

    if (!targetUserId || !targetEmail) {
      return { ok: true, message: "Verification email sent if account exists." };
    }

    const verifyToken = randomBytes(32).toString("hex");
    const verifyTokenHash = createHash("sha256").update(verifyToken).digest("hex");
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const userId = targetUserId;
    await ctx.db.transaction(async (tx) => {
      await tx.delete(emailVerifications).where(eq(emailVerifications.userId, userId));
      await tx.insert(emailVerifications).values({ userId, tokenHash: verifyTokenHash, expiresAt });
    });

    void sendVerificationEmail({
      to: targetEmail,
      token: verifyToken,
      webOrigin: ctx.env.WEB_ORIGIN,
      env: ctx.env,
    });

    return { ok: true, message: "Verification email sent." };
  });

  /**
   * Always answers the same way, whether or not the address has an account,
   * so the endpoint cannot be used to discover who is registered.
   */
  app.post("/auth/request-password-reset", async (req, reply) => {
    if (!(await rateLimit(req, reply, "auth_request_password_reset", 5, 600_000))) return;
    const body = requestPasswordResetSchema.parse(req.body);
    // Same lookup as /auth/login (the web client lowercases before sending).
    const [user] = await ctx.db
      .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);
    if (user) {
      void sendPasswordResetEmail({
        to: user.email,
        token: signPasswordResetToken(ctx.env.JWT_SECRET, user.id, user.passwordHash),
        webOrigin: ctx.env.WEB_ORIGIN,
        env: ctx.env,
        ttlMinutes: PASSWORD_RESET_TTL_MINUTES,
      });
    }
    return { ok: true, message: "If that address has an account, a reset link is on its way." };
  });

  app.post("/auth/reset-password", async (req, reply) => {
    if (!(await rateLimit(req, reply, "auth_reset_password", 10, 600_000))) return;
    const body = resetPasswordSchema.parse(req.body);
    const parsed = parsePasswordResetToken(body.token);
    if (!parsed || parsed.expiresAt < Date.now()) {
      return reply.code(400).send({ error: "invalid_or_expired_token" });
    }
    const [user] = await ctx.db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, parsed.userId))
      .limit(1);
    if (!user) return reply.code(400).send({ error: "invalid_or_expired_token" });
    const expected = passwordResetMac(ctx.env.JWT_SECRET, user.id, parsed.expiresAt, user.passwordHash);
    if (expected.length !== parsed.mac.length || !timingSafeEqual(expected, parsed.mac)) {
      return reply.code(400).send({ error: "invalid_or_expired_token" });
    }

    const passwordHash = await argon2.hash(body.password);
    await ctx.db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash }).where(eq(users.id, user.id));
      // Every refresh session ends; outstanding access tokens lapse at expiry.
      await tx
        .update(authSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(authSessions.userId, user.id), sql`${authSessions.revokedAt} IS NULL`));
    });
    return { ok: true, message: "Password updated. Sign in with your new password." };
  });

  /**
   * Rotate a refresh token: the presented session is revoked and replaced in
   * the same transaction. A reused (already rotated) token fails closed. Past
   * REFRESH_REUSE_GRACE_MS it is treated as theft: every live session on
   * that device (or the account, for a device-less session) is revoked, so
   * whoever holds the newer token is signed out too.
   */
  app.post("/auth/refresh", async (req, reply) => {
    if (!(await rateLimit(req, reply, "auth_refresh", 60, 60_000))) return;
    const body = refreshTokenSchema.parse(req.body);
    const hash = hashRefreshToken(body.refreshToken);

    const [session] = await ctx.db
      .select()
      .from(authSessions)
      .where(and(eq(authSessions.refreshTokenHash, hash), gt(authSessions.expiresAt, new Date())))
      .limit(1);
    if (!session) return reply.code(401).send({ error: "invalid_refresh_token" });
    if (session.revokedAt) {
      // Within the grace window this is two contexts of one extension racing
      // the same rotation (the loser re-reads the winner's token). Later, the
      // old token is in someone else's hands.
      const rotatedAt = session.rotatedAt?.getTime();
      if (rotatedAt !== undefined && Date.now() - rotatedAt > REFRESH_REUSE_GRACE_MS) {
        const scope = session.deviceId
          ? and(eq(authSessions.userId, session.userId), eq(authSessions.deviceId, session.deviceId))
          : eq(authSessions.userId, session.userId);
        const ended = await ctx.db
          .update(authSessions)
          .set({ revokedAt: new Date() })
          .where(and(scope, isNull(authSessions.revokedAt)))
          .returning({ id: authSessions.id });
        await logFraud(ctx.db, {
          userId: session.userId,
          severity: "warning",
          rule: "refresh_token_reuse",
          detail: { deviceBound: session.deviceId !== null, sessionsRevoked: ended.length },
        });
      }
      return reply.code(401).send({ error: "invalid_refresh_token" });
    }

    const rotated = await ctx.db.transaction(async (tx) => {
      const now = new Date();
      const [revoked] = await tx
        .update(authSessions)
        .set({ revokedAt: now, rotatedAt: now })
        .where(and(eq(authSessions.id, session.id), sql`${authSessions.revokedAt} IS NULL`))
        .returning({ id: authSessions.id });
      if (!revoked) return null; // another request rotated it first

      const refreshToken = randomToken();
      const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);
      await tx.insert(authSessions).values({
        userId: session.userId,
        deviceId: session.deviceId,
        refreshTokenHash: hashRefreshToken(refreshToken),
        expiresAt,
      });
      return { refreshToken, expiresAt };
    });
    if (!rotated) return reply.code(401).send({ error: "invalid_refresh_token" });

    const accessToken = signAuthToken(
      { sub: session.userId, kind: "user", did: session.deviceId ?? undefined },
      ctx.env.JWT_SECRET,
      ACCESS_TTL_SECONDS,
    );
    return {
      userId: session.userId,
      deviceId: session.deviceId,
      accessToken,
      refreshToken: rotated.refreshToken,
      refreshExpiresAt: rotated.expiresAt.getTime(),
    };
  });

  app.post("/auth/logout", async (req, reply) => {
    if (!(await rateLimit(req, reply, "auth_logout", 60, 60_000))) return;
    const body = refreshTokenSchema.parse(req.body);
    await ctx.db
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(authSessions.refreshTokenHash, hashRefreshToken(body.refreshToken)),
          sql`${authSessions.revokedAt} IS NULL`,
        ),
      );
    return { ok: true };
  });
}

/** Campaigns considered per prefetch, after the SQL date and budget filters. */
const PREFETCH_CANDIDATE_LIMIT = 200;

interface Reservations {
  /** Open leases and their summed price, per campaign. */
  byCampaign: Map<string, { count: number; micro: bigint }>;
  /** Summed price of open leases across all of an advertiser's campaigns. */
  byAdvertiser: Map<string, bigint>;
}

/**
 * What unexpired, unconsumed leases hold against budgets and balances. A
 * lease holds the price it was issued at; one issued before leases carried a
 * price holds the campaign's current bid.
 */
async function openLeaseReservations(
  db: AppContext["db"] | LedgerTx,
  advertiserIds: string[],
  now: Date,
): Promise<Reservations> {
  const result: Reservations = { byCampaign: new Map(), byAdvertiser: new Map() };
  if (advertiserIds.length === 0) return result;
  const rows = await db
    .select({
      campaignId: adLeases.campaignId,
      advertiserId: campaigns.advertiserId,
      count: sql<number>`count(*)::int`,
      micro: sql<string>`coalesce(sum(coalesce(${adLeases.cpiMicro}, ${campaigns.cpiMicro})), 0)::text`,
    })
    .from(adLeases)
    .innerJoin(campaigns, eq(adLeases.campaignId, campaigns.id))
    .where(
      and(
        inArray(campaigns.advertiserId, advertiserIds),
        isNull(adLeases.consumedAt),
        gt(adLeases.expiresAt, now),
      ),
    )
    .groupBy(adLeases.campaignId, campaigns.advertiserId);
  for (const row of rows) {
    const micro = BigInt(row.micro);
    result.byCampaign.set(row.campaignId, { count: Number(row.count), micro });
    result.byAdvertiser.set(row.advertiserId, (result.byAdvertiser.get(row.advertiserId) ?? 0n) + micro);
  }
  return result;
}

type BudgetedCampaign = Pick<
  typeof campaigns.$inferSelect,
  | "id"
  | "advertiserId"
  | "spendDate"
  | "spentTodayMicro"
  | "dailyBudgetMicro"
  | "spentTotalMicro"
  | "totalBudgetMicro"
>;

/** Whether one more view at `priceMicro` fits the budgets and the balance after open leases. */
function fitsReservation(
  c: BudgetedCampaign,
  today: string,
  held: Reservations,
  balances: Map<string, bigint>,
  priceMicro: bigint,
): boolean {
  const inFlight = held.byCampaign.get(c.id)?.micro ?? 0n;
  const spentToday = c.spendDate === today ? c.spentTodayMicro : 0n;
  if (spentToday + inFlight + priceMicro > c.dailyBudgetMicro) return false;
  if (c.totalBudgetMicro !== null && c.spentTotalMicro + inFlight + priceMicro > c.totalBudgetMicro) {
    return false;
  }
  const funded = balances.get(ACCOUNTS.advertiser(c.advertiserId)) ?? 0n;
  return funded - (held.byAdvertiser.get(c.advertiserId) ?? 0n) >= priceMicro;
}

function reserve(held: Reservations, c: BudgetedCampaign, priceMicro: bigint): void {
  const current = held.byCampaign.get(c.id) ?? { count: 0, micro: 0n };
  held.byCampaign.set(c.id, { count: current.count + 1, micro: current.micro + priceMicro });
  held.byAdvertiser.set(c.advertiserId, (held.byAdvertiser.get(c.advertiserId) ?? 0n) + priceMicro);
}

let warnedLocalCluster = false;

/**
 * A production request from a private or loopback address means the API sees
 * the proxy, not the client: TRUST_PROXY does not match the hops in front of
 * it. Geo targeting then matches nothing; say so once instead of per request.
 */
function warnLocalClusterOnce(log: FastifyRequest["log"]): void {
  if (warnedLocalCluster) return;
  warnedLocalCluster = true;
  log.warn(
    { rule: "geo_local_in_production" },
    "prefetch saw a private client address in production; check TRUST_PROXY. Geo-targeted campaigns will not serve to it.",
  );
}

export async function adsRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post("/ads/prefetch", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;
    if (!(await rateLimit(req, reply, "prefetch", 60, 60_000, auth.userId))) return;

    const body = prefetchRequestSchema.parse(req.body);
    const count = Math.min(body.count, EXTENSION_CACHE.PREFETCH_BATCH_SIZE);
    const nowSec = Math.floor(Date.now() / 1000);

    // Server-side pacing state (Layer 4) from the last hour of impressions.
    const hourAgo = new Date(Date.now() - 3600_000);
    const [promptRow] = await ctx.db
      .select({ count: sql<number>`count(*)` })
      .from(adLeases)
      .where(and(eq(adLeases.userId, auth.userId), gt(adLeases.consumedAt, hourAgo)));
    const promptsLastHour = Number(promptRow?.count ?? 0);
    const pacing = pacingFor(promptsLastHour);

    const pacingState: PacingState = {
      tier: pacing.tier,
      remainingThisHour: pacing.remainingThisHour,
      promptDivisor: pacing.promptDivisor,
    };
    if (!pacing.allow) {
      const empty: PrefetchResponse = { ads: [], pacing: pacingState, serverTime: Date.now() };
      return empty;
    }

    // Eligible campaigns: running, inside their dates, budget remaining, and
    // platform-, interest- and geo-targeted. Geo is matched on the request
    // IP's cluster; the raw IP is never stored or returned.
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const userCluster = clusterForIp(req.ip, ctx.env.IP_HASH_SALT);
    const production = ctx.env.APP_MODE === "production";
    if (production && userCluster === LOCAL_GEO_CLUSTER) warnLocalClusterOnce(req.log);
    // Date and budget filters run in SQL so the candidate window is spent on
    // campaigns that can actually serve; only targeting runs in memory.
    const rows = await ctx.db
      .select()
      .from(campaigns)
      .where(
        and(
          or(
            eq(campaigns.status, "active"),
            and(
              eq(campaigns.status, "exhausted"),
              or(isNull(campaigns.spendDate), ne(campaigns.spendDate, today)),
            ),
          ),
          or(isNull(campaigns.startsAt), lte(campaigns.startsAt, now)),
          or(isNull(campaigns.endsAt), gte(campaigns.endsAt, now)),
          or(
            isNull(campaigns.totalBudgetMicro),
            lt(campaigns.spentTotalMicro, campaigns.totalBudgetMicro),
          ),
          or(
            isNull(campaigns.spendDate),
            ne(campaigns.spendDate, today),
            lt(campaigns.spentTodayMicro, campaigns.dailyBudgetMicro),
          ),
        ),
      )
      .orderBy(desc(campaigns.cpiMicro))
      .limit(PREFETCH_CANDIDATE_LIMIT);

    // In-flight reservations: every unexpired, unconsumed lease holds its
    // price against its campaign's budgets and its advertiser's balance until
    // it is consumed or expires. A first pass here picks candidates; the
    // binding check repeats under the advertiser locks below.
    const candidateAdvertisers = [...new Set(rows.map((r) => r.advertiserId))];
    const reserved = await openLeaseReservations(ctx.db, candidateAdvertisers, now);
    const balances = await balancesOf(
      ctx.db,
      candidateAdvertisers.map((id) => ACCOUNTS.advertiser(id)),
    );

    const interestIds = await loadTargetingInterests(ctx.db, auth.userId);
    const eligible = rows.filter((c) => {
      if (!fitsReservation(c, today, reserved, balances, c.cpiMicro)) return false;
      const interestTargets = (c.targetInterestCategories as string[]) ?? [];
      if (interestTargets.length > 0 && !interestTargets.some((id) => interestIds.has(id))) {
        return false;
      }
      const durationSec = c.durationSec ?? CAMPAIGN_DURATION.DEFAULT_SEC;
      if (body.maxDurationSec && durationSec > body.maxDurationSec) return false;
      if (body.platforms.length > 0) {
        const targets = (c.targetPlatforms as string[]) ?? [];
        if (targets.length > 0 && !targets.some((p) => body.platforms.includes(p))) return false;
      }
      const geoTargets = (c.targetGeoClusters as string[]) ?? [];
      // A loopback or private address has no country. Development serves it
      // everything so local testing works; production never treats it as a
      // wildcard, or a missing TRUST_PROXY would void every geo target.
      const localWildcard = !production && userCluster === LOCAL_GEO_CLUSTER;
      if (geoTargets.length > 0 && !localWildcard && !geoTargets.includes(userCluster)) return false;
      return true;
    });

    // Server-side per-user frequency + cooldown, mirroring the extension's
    // local cache filter. Without this, clearing extension storage (or a second
    // device) would defeat the per-day cap and let one campaign dominate.
    // Every shown view counts, verified or not: the cap limits exposure, not
    // pay, so a rejected view still used up one of the user's daily showings.
    const dayAgo = new Date(Date.now() - 86_400_000);
    const recent = await ctx.db
      .select({
        campaignId: impressions.campaignId,
        views: sql<number>`count(*)`,
        lastShownAt: sql<Date>`max(${impressions.createdAt})`,
      })
      .from(impressions)
      .where(and(eq(impressions.userId, auth.userId), gte(impressions.createdAt, dayAgo)))
      .groupBy(impressions.campaignId);
    const history = new Map<string, SelectionHistory>();
    for (const row of recent) {
      const last = row.lastShownAt instanceof Date ? row.lastShownAt.getTime() : new Date(row.lastShownAt).getTime();
      history.set(row.campaignId, { views: Number(row.views), lastShownAt: last });
    }

    const selectable = filterSelectable(
      eligible,
      history,
      Date.now(),
      today,
      new Set(body.excludeCampaignIds),
    );

    const [device] = auth.deviceId
      ? await ctx.db.select().from(devices).where(eq(devices.id, auth.deviceId)).limit(1)
      : [null];

    // Bid-weighted sample without replacement: honest rotation across the
    // eligible pool instead of the same top-bid campaign filling every lease.
    const sampled = weightedSample(
      selectable,
      (campaign) => campaignWeight(campaign, history, today),
      count,
    );
    // One query for every selected campaign's approved variants instead of an
    // N+1 per campaign in the prefetch hot path.
    const variantRows =
      sampled.length > 0
        ? await ctx.db
            .select()
            .from(campaignVariants)
            .where(
              and(
                inArray(
                  campaignVariants.campaignId,
                  sampled.map((c) => c.id),
                ),
                eq(campaignVariants.moderationDecision, "auto_approved"),
              ),
            )
        : [];
    const variantsByCampaign = new Map<string, typeof variantRows>();
    for (const variant of variantRows) {
      const list = variantsByCampaign.get(variant.campaignId);
      if (list) list.push(variant);
      else variantsByCampaign.set(variant.campaignId, [variant]);
    }

    // The binding check. Two prefetches for the same advertiser would each
    // see the other's leases as not yet issued and over-commit the balance or
    // a budget, so lock the advertisers (in id order, so concurrent batches
    // cannot deadlock), recompute reservations and spend, and issue only what
    // still fits. Settlement takes the same advertiser lock before it spends.
    const ads: PrefetchedAd[] = [];
    const userId = auth.userId;
    if (sampled.length > 0) {
      await ctx.db.transaction(async (tx) => {
        const advertiserIds = [...new Set(sampled.map((c) => c.advertiserId))].sort();
        await tx
          .select({ id: advertisers.id })
          .from(advertisers)
          .where(inArray(advertisers.id, advertiserIds))
          .orderBy(advertisers.id)
          .for("update");
        const held = await openLeaseReservations(tx, advertiserIds, now);
        const funds = await balancesOf(
          tx,
          advertiserIds.map((id) => ACCOUNTS.advertiser(id)),
        );
        const fresh = new Map(
          (
            await tx
              .select()
              .from(campaigns)
              .where(
                inArray(
                  campaigns.id,
                  sampled.map((c) => c.id),
                ),
              )
          ).map((c) => [c.id, c]),
        );

        const leaseInserts: Array<typeof adLeases.$inferInsert> = [];
        for (const picked of sampled) {
          const campaign = fresh.get(picked.id);
          if (!campaign) continue;
          const running =
            campaign.status === "active" ||
            (campaign.status === "exhausted" && campaign.spendDate !== today);
          if (!running) continue;
          const priceMicro = campaign.cpiMicro;
          if (!fitsReservation(campaign, today, held, funds, priceMicro)) continue;
          reserve(held, campaign, priceMicro);

          // A/B rotation: pick the base copy or an approved variant at random.
          const approvedVariants = variantsByCampaign.get(campaign.id) ?? [];
          const pick =
            approvedVariants.length > 0 &&
            Math.random() < approvedVariants.length / (approvedVariants.length + 1)
              ? approvedVariants[Math.floor(Math.random() * approvedVariants.length)]
              : null;

          const copy = pick ?? campaign;
          const durationSec = campaign.durationSec ?? CAMPAIGN_DURATION.DEFAULT_SEC;
          const leaseId = crypto.randomUUID();
          const payload: LeaseTokenPayload = {
            v: 1,
            lid: leaseId,
            uid: userId,
            did: device?.id ?? body.deviceId,
            aid: campaign.id,
            cid: campaign.id,
            iat: nowSec,
            exp: nowSec + LEASE.TTL_SECONDS,
            dur: durationSec,
            vid: pick?.id ?? undefined,
          };
          const leaseToken = await signLeaseToken(payload, ctx.env.LEASE_HMAC_SECRET);
          leaseInserts.push({
            id: leaseId,
            userId,
            deviceId: device?.id ?? null,
            campaignId: campaign.id,
            expiresAt: new Date((nowSec + LEASE.TTL_SECONDS) * 1000),
            variantId: pick?.id ?? null,
            cpiMicro: priceMicro,
            durationSec,
          });
          ads.push({
            adId: campaign.id,
            campaignId: campaign.id,
            variantId: pick?.id ?? null,
            variantLabel: pick?.label ?? "A",
            leaseId,
            leaseToken,
            issuedAt: nowSec,
            expiresAt: nowSec + LEASE.TTL_SECONDS,
            cpiMicro: priceMicro.toString(),
            durationSec,
            headline: copy.headline,
            bodyText: copy.bodyText,
            ctaText: copy.ctaText,
            targetUrl: campaign.targetUrl,
            logoDataUrl: campaign.logoDataUrl ?? null,
            targetPlatforms: (campaign.targetPlatforms as string[]) ?? [],
            frequencyCap: {
              maxPerDay: campaign.maxPerDayPerUser,
              cooldownSec: campaign.cooldownSec,
            },
          });
        }
        if (leaseInserts.length > 0) await tx.insert(adLeases).values(leaseInserts);
      });
    }

    const response: PrefetchResponse = { ads, pacing: pacingState, serverTime: Date.now() };
    return response;
  });

  app.post("/ads/validate-leases", async (req, reply) => {
    const auth = requireUser(req, reply, ctx.env.JWT_SECRET);
    if (!auth?.userId) return;

    const body = validateLeasesRequestSchema.parse(req.body);
    if (body.leaseIds.length === 0) {
      const empty: ValidateLeasesResponse = { validLeaseIds: [], staleLeaseIds: [] };
      return empty;
    }

    const today = new Date().toISOString().slice(0, 10);
    const now = new Date();

    const leaseRows = await ctx.db
      .select({
        leaseId: adLeases.id,
        campaignId: adLeases.campaignId,
        expiresAt: adLeases.expiresAt,
        consumedAt: adLeases.consumedAt,
        variantId: adLeases.variantId,
        variantDecision: campaignVariants.moderationDecision,
        campaignStatus: campaigns.status,
        cpiMicro: campaigns.cpiMicro,
        dailyBudgetMicro: campaigns.dailyBudgetMicro,
        spentTodayMicro: campaigns.spentTodayMicro,
        spendDate: campaigns.spendDate,
        totalBudgetMicro: campaigns.totalBudgetMicro,
        spentTotalMicro: campaigns.spentTotalMicro,
      })
      .from(adLeases)
      .leftJoin(campaigns, eq(adLeases.campaignId, campaigns.id))
      .leftJoin(campaignVariants, eq(adLeases.variantId, campaignVariants.id))
      .where(and(inArray(adLeases.id, body.leaseIds), eq(adLeases.userId, auth.userId)));

    const foundMap = new Map<string, (typeof leaseRows)[0]>();
    for (const r of leaseRows) {
      foundMap.set(r.leaseId, r);
    }

    const validLeaseIds: string[] = [];
    const staleLeaseIds: string[] = [];

    for (const id of body.leaseIds) {
      const lease = foundMap.get(id);
      if (!lease) {
        staleLeaseIds.push(id);
        continue;
      }
      // Stale if already consumed or expired
      if (lease.consumedAt !== null || lease.expiresAt.getTime() <= now.getTime()) {
        staleLeaseIds.push(id);
        continue;
      }
      // Stale if campaign is no longer active (paused, exhausted, or rejected by admin)
      if (lease.campaignStatus !== "active") {
        staleLeaseIds.push(id);
        continue;
      }
      // Stale if the lease carries a variant that was since deleted or taken
      // back out of approval: settlement would refuse it, so do not show it.
      if (lease.variantId !== null && lease.variantDecision !== "auto_approved") {
        staleLeaseIds.push(id);
        continue;
      }
      // Stale if campaign budget has since been exhausted
      const spentToday = lease.spendDate === today ? (lease.spentTodayMicro ?? 0n) : 0n;
      const dailyCapReached = lease.dailyBudgetMicro ? spentToday >= lease.dailyBudgetMicro : false;
      const totalCapReached =
        lease.totalBudgetMicro !== null && lease.totalBudgetMicro !== undefined && lease.spentTotalMicro !== null && lease.spentTotalMicro !== undefined
          ? lease.spentTotalMicro >= lease.totalBudgetMicro
          : false;

      if (dailyCapReached || totalCapReached) {
        staleLeaseIds.push(id);
        continue;
      }

      validLeaseIds.push(id);
    }

    const result: ValidateLeasesResponse = { validLeaseIds, staleLeaseIds };
    return result;
  });
}
