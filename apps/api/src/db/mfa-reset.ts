import { createHash } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { createDb, mfaFactors, operatorSessions } from "@meantime/shared/db";
import { loadEnv } from "../env.js";
import { logFraud } from "../fraud/trust.js";

/**
 * Break-glass for a lost authenticator on an operator key: removes the key's
 * factor and ends its sessions, so the next sign-in with that key enrolls a
 * new app. It needs shell access to the API host and its env, which is the
 * point: nobody can do this from the web.
 *
 *   pnpm --filter @meantime/api mfa:reset            # list keys and their state
 *   pnpm --filter @meantime/api mfa:reset <keyId>    # reset one key
 *
 * A member or advertiser who loses their phone uses a recovery code, or an
 * admin resets them from the console (`POST /admin/mfa/reset`).
 */
async function main(): Promise<void> {
  const env = loadEnv();
  const db = createDb(env.DATABASE_URL);
  const keys = [
    ...env.ADMIN_API_KEY.map((key) => ({ key, role: "admin" })),
    ...env.REVIEW_API_KEY.map((key) => ({ key, role: "review" })),
  ].map(({ key, role }) => ({
    role,
    // The fingerprint the console and the audit log show; never the key.
    keyId: createHash("sha256").update(key).digest("hex").slice(0, 10),
  }));

  const target = process.argv.slice(2).find((arg) => arg !== "--");
  if (!target) {
    const factors = await db
      .select({ subjectId: mfaFactors.subjectId, confirmedAt: mfaFactors.confirmedAt })
      .from(mfaFactors)
      .where(eq(mfaFactors.subjectKind, "operator"));
    console.log("operator keys (from ADMIN_API_KEY / REVIEW_API_KEY):");
    for (const key of keys) {
      const factor = factors.find((row) => row.subjectId === key.keyId);
      const state = factor?.confirmedAt ? `2FA since ${factor.confirmedAt.toISOString()}` : "not enrolled";
      console.log(`  ${key.keyId}  ${key.role.padEnd(6)}  ${state}`);
    }
    console.log("\nReset one with: pnpm --filter @meantime/api mfa:reset <keyId>");
    process.exit(0);
  }

  if (!/^[0-9a-f]{10}$/.test(target)) {
    console.error("A key id is the 10-character fingerprint the list shows.");
    process.exit(1);
  }
  const removed = await db
    .delete(mfaFactors)
    .where(and(eq(mfaFactors.subjectKind, "operator"), eq(mfaFactors.subjectId, target)))
    .returning({ id: mfaFactors.id });
  const revoked = await db
    .update(operatorSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(operatorSessions.keyId, target), isNull(operatorSessions.revokedAt)))
    .returning({ id: operatorSessions.id });
  await logFraud(db, {
    severity: "warning",
    rule: "mfa_reset",
    detail: {
      kind: "operator",
      subjectId: target,
      removed: removed.length > 0,
      sessionsEnded: revoked.length,
      actor: "cli",
    },
  });
  console.log(
    removed.length > 0
      ? `Removed 2FA for ${target} and ended ${revoked.length} session(s). The next sign-in with that key enrolls a new app.`
      : `No 2FA on ${target}; ended ${revoked.length} session(s).`,
  );
  process.exit(0);
}

void main();
