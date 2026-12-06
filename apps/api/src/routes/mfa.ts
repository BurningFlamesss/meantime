import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import argon2 from "argon2";
import { eq } from "drizzle-orm";
import { advertisers, users } from "@meantime/shared/db";
import {
  mfaConfirmSchema,
  mfaDisableSchema,
  mfaRecoveryCodesSchema,
} from "@meantime/shared";
import { requireAdvertiser, requireUser, type AppContext } from "../context.js";
import { rateLimit } from "../rate-limit.js";
import { sendSecurityNoticeEmail } from "../email.js";
import {
  checkSecondFactor,
  confirmEnrollment,
  mfaStatus,
  regenerateRecoveryCodes,
  removeFactor,
  startEnrollment,
} from "../mfa-store.js";

/**
 * Optional authenticator-app 2FA for members and advertisers. The same five
 * routes for each, under `/me/mfa` and `/advertiser/me/mfa`. Turning it on
 * or off sends a notice to the account's address, so a hijacked session that
 * strips the factor does not go unnoticed.
 */
type Kind = "user" | "advertiser";

interface Account {
  id: string;
  email: string;
  passwordHash: string;
}

const SETTINGS_PATH: Record<Kind, string> = {
  user: "/profile",
  advertiser: "/advertiser?panel=security",
};

export async function mfaRoutes(app: FastifyInstance, ctx: AppContext) {
  const accountOf = async (kind: Kind, id: string): Promise<Account | null> => {
    if (kind === "user") {
      const [row] = await ctx.db
        .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, id))
        .limit(1);
      return row ?? null;
    }
    const [row] = await ctx.db
      .select({ id: advertisers.id, email: advertisers.email, passwordHash: advertisers.passwordHash })
      .from(advertisers)
      .where(eq(advertisers.id, id))
      .limit(1);
    return row ?? null;
  };

  const subjectOf = (kind: Kind, req: FastifyRequest, reply: FastifyReply): string | null => {
    if (kind === "user") return requireUser(req, reply, ctx.env.JWT_SECRET)?.userId ?? null;
    return requireAdvertiser(req, reply, ctx.env.JWT_SECRET)?.advertiserId ?? null;
  };

  const notify = async (kind: Kind, account: Account, heading: string, paragraphs: string[]) => {
    try {
      await sendSecurityNoticeEmail(ctx.env, account.email, {
        subject: heading,
        heading,
        paragraphs,
        path: SETTINGS_PATH[kind],
      });
    } catch (error) {
      // The change already happened; a mail outage must not undo or hide it.
      app.log.warn({ err: error, kind }, "security notice email failed");
    }
  };

  for (const kind of ["user", "advertiser"] as const) {
    const base = kind === "user" ? "/me/mfa" : "/advertiser/me/mfa";

    app.get(base, async (req, reply) => {
      const id = subjectOf(kind, req, reply);
      if (!id) return;
      return mfaStatus(ctx, kind, id);
    });

    app.post(`${base}/enroll`, async (req, reply) => {
      const id = subjectOf(kind, req, reply);
      if (!id) return;
      if (!(await rateLimit(req, reply, `${kind}_mfa_enroll`, 10, 600_000, id))) return;
      const account = await accountOf(kind, id);
      if (!account) return reply.code(404).send({ error: "account_not_found" });
      const enrollment = await startEnrollment(ctx, kind, id, account.email);
      if (enrollment === "already_enrolled") {
        return reply.code(409).send({ error: "mfa_already_enrolled" });
      }
      return enrollment;
    });

    app.post(`${base}/confirm`, async (req, reply) => {
      const id = subjectOf(kind, req, reply);
      if (!id) return;
      if (!(await rateLimit(req, reply, `${kind}_mfa_code`, 10, 600_000, id))) return;
      const body = mfaConfirmSchema.parse(req.body);
      const account = await accountOf(kind, id);
      if (!account) return reply.code(404).send({ error: "account_not_found" });
      const result = await confirmEnrollment(ctx, kind, id, body.code);
      if (result === "no_pending_enrollment") {
        return reply.code(409).send({ error: "no_pending_enrollment" });
      }
      if (result === "invalid_code") return reply.code(401).send({ error: "invalid_mfa_code" });
      await notify(kind, account, "Two-step sign-in is on", [
        "Signing in to your MeanTime account now asks for a code from your authenticator app after your password.",
        "If you did not turn this on, reset your password and contact support.",
      ]);
      return result;
    });

    app.post(`${base}/recovery-codes`, async (req, reply) => {
      const id = subjectOf(kind, req, reply);
      if (!id) return;
      if (!(await rateLimit(req, reply, `${kind}_mfa_code`, 10, 600_000, id))) return;
      const body = mfaRecoveryCodesSchema.parse(req.body);
      const check = await checkSecondFactor(ctx, kind, id, body.code);
      if (!check.ok) {
        const status = check.reason === "not_enrolled" ? 409 : 401;
        return reply.code(status).send({ error: check.reason === "not_enrolled" ? "mfa_not_enabled" : "invalid_mfa_code" });
      }
      const recoveryCodes = await regenerateRecoveryCodes(ctx, kind, id);
      if (!recoveryCodes) return reply.code(409).send({ error: "mfa_not_enabled" });
      return { recoveryCodes };
    });

    app.post(`${base}/disable`, async (req, reply) => {
      const id = subjectOf(kind, req, reply);
      if (!id) return;
      if (!(await rateLimit(req, reply, `${kind}_mfa_code`, 10, 600_000, id))) return;
      const body = mfaDisableSchema.parse(req.body);
      const account = await accountOf(kind, id);
      if (!account) return reply.code(404).send({ error: "account_not_found" });
      // Both factors: a session token alone (a stolen laptop) cannot strip 2FA.
      if (!(await argon2.verify(account.passwordHash, body.password))) {
        return reply.code(401).send({ error: "invalid_credentials" });
      }
      const check = await checkSecondFactor(ctx, kind, id, body.code);
      if (!check.ok) {
        const status = check.reason === "not_enrolled" ? 409 : 401;
        return reply.code(status).send({ error: check.reason === "not_enrolled" ? "mfa_not_enabled" : "invalid_mfa_code" });
      }
      await removeFactor(ctx, kind, id);
      await notify(kind, account, "Two-step sign-in is off", [
        "Your MeanTime account now signs in with your password alone.",
        "If you did not turn this off, reset your password and turn two-step sign-in back on.",
      ]);
      return { ok: true };
    });
  }
}
