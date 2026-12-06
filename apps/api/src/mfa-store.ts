import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { mfaFactors } from "@meantime/shared/db";
import type { AppContext } from "./context.js";
import type { Env } from "./env.js";
import {
  consumeRecoveryCode,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  isRecoveryCodeShape,
  mfaOwner,
  openMfaSecret,
  otpauthUri,
  qrDataUrl,
  sealMfaSecret,
  verifyTotp,
  type MfaSubjectKind,
} from "./mfa.js";

/**
 * The sealing key. Production refuses to start without MFA_ENCRYPTION_KEY
 * (`productionIssues`); a development run without one derives a key from
 * JWT_SECRET so a laptop needs no extra setting.
 */
export function mfaKey(env: Env): string {
  if (env.MFA_ENCRYPTION_KEY) return env.MFA_ENCRYPTION_KEY;
  return createHash("sha256").update(`mt-mfa-dev|${env.JWT_SECRET}`).digest("base64");
}

type FactorRow = typeof mfaFactors.$inferSelect;

async function factorOf(
  ctx: AppContext,
  kind: MfaSubjectKind,
  subjectId: string,
): Promise<FactorRow | null> {
  const [row] = await ctx.db
    .select()
    .from(mfaFactors)
    .where(and(eq(mfaFactors.subjectKind, kind), eq(mfaFactors.subjectId, subjectId)))
    .limit(1);
  return row ?? null;
}

export interface MfaStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
  enabledAt: string | null;
}

export async function mfaStatus(
  ctx: AppContext,
  kind: MfaSubjectKind,
  subjectId: string,
): Promise<MfaStatus> {
  const row = await factorOf(ctx, kind, subjectId);
  const enabled = Boolean(row?.confirmedAt);
  return {
    enabled,
    recoveryCodesLeft: enabled ? (row?.recoveryCodeHashes.length ?? 0) : 0,
    enabledAt: row?.confirmedAt?.toISOString() ?? null,
  };
}

export async function isMfaEnabled(
  ctx: AppContext,
  kind: MfaSubjectKind,
  subjectId: string,
): Promise<boolean> {
  return Boolean((await factorOf(ctx, kind, subjectId))?.confirmedAt);
}

export interface Enrollment {
  /** Base32, for typing into an app that cannot scan. */
  secret: string;
  otpauthUri: string;
  qrDataUrl: string;
}

/**
 * Start (or restart) an enrolment with a fresh secret. Refused once a factor
 * is confirmed: replacing it takes the disable path, which asks for a code.
 */
export async function startEnrollment(
  ctx: AppContext,
  kind: MfaSubjectKind,
  subjectId: string,
  account: string,
): Promise<Enrollment | "already_enrolled"> {
  const existing = await factorOf(ctx, kind, subjectId);
  if (existing?.confirmedAt) return "already_enrolled";
  const secret = generateTotpSecret();
  const sealed = sealMfaSecret(mfaKey(ctx.env), mfaOwner(kind, subjectId), secret);
  const [row] = await ctx.db
    .insert(mfaFactors)
    .values({ subjectKind: kind, subjectId, secretSealed: sealed })
    .onConflictDoUpdate({
      target: [mfaFactors.subjectKind, mfaFactors.subjectId],
      set: { secretSealed: sealed, lastUsedStep: null, updatedAt: new Date() },
      // Never overwrite a factor confirmed between the read and this write.
      setWhere: isNull(mfaFactors.confirmedAt),
    })
    .returning({ id: mfaFactors.id });
  if (!row) return "already_enrolled";
  const uri = otpauthUri(account, secret);
  return { secret, otpauthUri: uri, qrDataUrl: qrDataUrl(uri) };
}

/**
 * Finish an enrolment with the first code from the app. Returns the recovery
 * codes, which are shown once and stored only as hashes.
 */
export async function confirmEnrollment(
  ctx: AppContext,
  kind: MfaSubjectKind,
  subjectId: string,
  code: string,
): Promise<{ recoveryCodes: string[] } | "no_pending_enrollment" | "invalid_code"> {
  const row = await factorOf(ctx, kind, subjectId);
  if (!row || row.confirmedAt) return "no_pending_enrollment";
  const secret = openMfaSecret(mfaKey(ctx.env), mfaOwner(kind, subjectId), row.secretSealed);
  if (!secret) return "no_pending_enrollment";
  const step = verifyTotp(secret, code, Date.now(), row.lastUsedStep);
  if (step === null) return "invalid_code";
  const recoveryCodes = generateRecoveryCodes();
  const [updated] = await ctx.db
    .update(mfaFactors)
    .set({
      confirmedAt: new Date(),
      lastUsedStep: step,
      recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
      updatedAt: new Date(),
    })
    .where(and(eq(mfaFactors.id, row.id), isNull(mfaFactors.confirmedAt)))
    .returning({ id: mfaFactors.id });
  if (!updated) return "no_pending_enrollment";
  return { recoveryCodes };
}

export type SecondFactorResult =
  | { ok: true; method: "totp" | "recovery"; recoveryCodesLeft: number }
  | { ok: false; reason: "not_enrolled" | "invalid_code" };

/**
 * Check a TOTP code or a recovery code against a confirmed factor. Both
 * updates are conditional on the row still holding what was read, so two
 * racing requests cannot both spend the same code.
 */
export async function checkSecondFactor(
  ctx: AppContext,
  kind: MfaSubjectKind,
  subjectId: string,
  code: string,
): Promise<SecondFactorResult> {
  const row = await factorOf(ctx, kind, subjectId);
  if (!row?.confirmedAt) return { ok: false, reason: "not_enrolled" };

  if (isRecoveryCodeShape(code)) {
    const remaining = consumeRecoveryCode(row.recoveryCodeHashes, code);
    if (!remaining) return { ok: false, reason: "invalid_code" };
    const [updated] = await ctx.db
      .update(mfaFactors)
      .set({ recoveryCodeHashes: remaining, updatedAt: new Date() })
      .where(
        and(
          eq(mfaFactors.id, row.id),
          sql`${mfaFactors.recoveryCodeHashes} = ${sql.param(row.recoveryCodeHashes)}::text[]`,
        ),
      )
      .returning({ id: mfaFactors.id });
    if (!updated) return { ok: false, reason: "invalid_code" };
    return { ok: true, method: "recovery", recoveryCodesLeft: remaining.length };
  }

  const secret = openMfaSecret(mfaKey(ctx.env), mfaOwner(kind, subjectId), row.secretSealed);
  if (!secret) return { ok: false, reason: "invalid_code" };
  const step = verifyTotp(secret, code, Date.now(), row.lastUsedStep);
  if (step === null) return { ok: false, reason: "invalid_code" };
  const [updated] = await ctx.db
    .update(mfaFactors)
    .set({ lastUsedStep: step, updatedAt: new Date() })
    .where(
      and(
        eq(mfaFactors.id, row.id),
        or(isNull(mfaFactors.lastUsedStep), lt(mfaFactors.lastUsedStep, step)),
      ),
    )
    .returning({ id: mfaFactors.id });
  if (!updated) return { ok: false, reason: "invalid_code" };
  return { ok: true, method: "totp", recoveryCodesLeft: row.recoveryCodeHashes.length };
}

/** Replace the recovery codes; the old ones stop working at once. */
export async function regenerateRecoveryCodes(
  ctx: AppContext,
  kind: MfaSubjectKind,
  subjectId: string,
): Promise<string[] | null> {
  const recoveryCodes = generateRecoveryCodes();
  const [updated] = await ctx.db
    .update(mfaFactors)
    .set({ recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode), updatedAt: new Date() })
    .where(
      and(
        eq(mfaFactors.subjectKind, kind),
        eq(mfaFactors.subjectId, subjectId),
        sql`${mfaFactors.confirmedAt} is not null`,
      ),
    )
    .returning({ id: mfaFactors.id });
  return updated ? recoveryCodes : null;
}

/** Remove the factor, confirmed or pending. True when one existed. */
export async function removeFactor(
  ctx: AppContext,
  kind: MfaSubjectKind,
  subjectId: string,
): Promise<boolean> {
  const deleted = await ctx.db
    .delete(mfaFactors)
    .where(and(eq(mfaFactors.subjectKind, kind), eq(mfaFactors.subjectId, subjectId)))
    .returning({ id: mfaFactors.id });
  return deleted.length > 0;
}
