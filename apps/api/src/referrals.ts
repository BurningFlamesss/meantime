import { createHash } from "node:crypto";
import { and, count, eq, or, sql } from "drizzle-orm";
import {
  REFERRED_BONUS_MICRO,
  STARTER_VEST_EARNINGS_MICRO,
  WELCOME_BONUS_MICRO,
  platformShareMicro,
  referrerBonusMicro,
} from "@meantime/shared";
import {
  type Db,
  devices,
  ledgerEntries,
  referrals,
  userNetworkEvents,
  users,
} from "@meantime/shared/db";
import type { LedgerTx } from "./ledger.js";
import { ACCOUNTS, balanceOf, postTransfer } from "./ledger.js";

/**
 * Referral anti-fraud. The economics are the first line of defense: every
 * starter bonus (welcome, referred, referrer) vests only after the referred
 * user earns $5.00 in *verified* views, so a farmed account that never
 * genuinely uses the product pays nothing. On top of that, self-referrals
 * are blocked by network and device identity.
 */

/** Stable, non-sequential referral code. One definition for API and web links. */
export function referralCodeFor(userId: string): string {
  return createHash("sha256").update(`referral:${userId}`).digest("hex").slice(0, 8);
}

export interface ReferralEligibility {
  eligible: boolean;
  reason?: string;
}

export async function checkReferralAllowed(
  db: Db,
  params: {
    referrerId: string;
    referredIpHash: string | null;
    referredFingerprintHash: string | null;
  },
): Promise<ReferralEligibility> {
  const { referrerId, referredIpHash, referredFingerprintHash } = params;

  // Same fingerprint hash as any device on the referrer's account => self-referral.
  if (referredFingerprintHash) {
    const referrerDevices = await db
      .select({ fingerprintHash: devices.fingerprintHash })
      .from(devices)
      .where(eq(devices.userId, referrerId));
    if (referrerDevices.some((d) => d.fingerprintHash === referredFingerprintHash)) {
      return { eligible: false, reason: "device_matches_referrer" };
    }
  }

  // Same salted IP hash ever seen on the referrer's account => same household/bot.
  if (referredIpHash) {
    const overlap = await db
      .select({ count: sql<number>`count(*)` })
      .from(userNetworkEvents)
      .where(
        and(
          eq(userNetworkEvents.userId, referrerId),
          eq(userNetworkEvents.ipHash, referredIpHash),
        ),
      );
    if (Number(overlap[0]?.count ?? 0) > 0) {
      return { eligible: false, reason: "ip_overlap_with_referrer" };
    }
  }

  return { eligible: true };
}

/**
 * Lifetime qualifying advertising earnings, read from the ledger by source.
 *
 * The spendable balance is NOT a valid proxy: it also contains promotional
 * credits (welcome, social-task, referral) and it shrinks when the user
 * withdraws. Only `ad_revenue_share` credits to the user account are revenue
 * the platform actually earned against the advertiser's spend, so only those
 * may qualify a referral.
 */
export async function qualifyingAdvertisingEarningsMicro(
  db: Db | LedgerTx,
  userId: string,
): Promise<bigint> {
  const rows = await db
    .select({ sum: sql<string>`coalesce(sum(${ledgerEntries.amountMicro}), 0)` })
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.account, ACCOUNTS.user(userId)),
        or(
          eq(ledgerEntries.entryType, "ad_revenue_share"),
          and(
            eq(ledgerEntries.entryType, "adjustment"),
            eq(ledgerEntries.referenceType, "impression"),
          ),
        ),
      ),
    );
  return BigInt(rows[0]?.sum ?? "0");
}

/**
 * Gross-margin funding floor. A user earning `E` means the advertiser spent
 * `E * 100/55` (the user keeps 55%), so the platform's own share of that same
 * spend is `E * 45/55`. Every starter bonus this user triggers (their welcome
 * and referred bonuses plus the referrer's) must fit inside it. At $5 that is
 * $4.09 against at most $1.50; `MIN_REWARD_MARGIN_MICRO` is enforced on the
 * plan as a whole in `evaluateMilestonePlan`, this is the per-payment guard.
 */
export function referralFundingCoversBonus(
  qualifyingEarningsMicro: bigint,
  bonusMicro: bigint,
): boolean {
  if (qualifyingEarningsMicro <= 0n || bonusMicro <= 0n) return false;
  const safe = qualifyingEarningsMicro > BigInt(Number.MAX_SAFE_INTEGER)
    ? Number.MAX_SAFE_INTEGER
    : Number(qualifyingEarningsMicro);
  const starter = BigInt(WELCOME_BONUS_MICRO + REFERRED_BONUS_MICRO);
  return BigInt(platformShareMicro(safe)) - starter >= bonusMicro;
}

/**
 * Credits the referred user's own bonus at signup, held in the pending
 * account next to the welcome bonus. It unlocks with it, at $5 of verified
 * ad earnings (`maybeVestStarterBonuses`).
 */
export async function creditReferredBonus(
  tx: LedgerTx,
  referral: { id: string; referredUserId: string },
): Promise<void> {
  await postTransfer(tx, {
    entryType: "referral_bonus",
    from: ACCOUNTS.platformPromoLiability,
    to: ACCOUNTS.userPending(referral.referredUserId),
    amountMicro: BigInt(REFERRED_BONUS_MICRO),
    referenceType: "referred_signup",
    referenceId: referral.id,
    memo: "Referred-user bonus (pending until $5 earned)",
  });
}

/**
 * Moves the starter bonuses (welcome, and referred if any) from pending to
 * spendable once the user's own verified ad earnings reach the vest point.
 * Runs in the settlement transaction; the user row lock makes concurrent
 * settlements unlock the pending balance once.
 */
export async function maybeVestStarterBonuses(
  tx: LedgerTx,
  userId: string,
  earnedMicro?: bigint,
): Promise<boolean> {
  if ((await balanceOf(tx, ACCOUNTS.userPending(userId))) <= 0n) return false;
  const earned = earnedMicro ?? (await qualifyingAdvertisingEarningsMicro(tx, userId));
  if (earned < BigInt(STARTER_VEST_EARNINGS_MICRO)) return false;

  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
  const pending = await balanceOf(tx, ACCOUNTS.userPending(userId));
  if (pending <= 0n) return false;
  await postTransfer(tx, {
    entryType: "welcome_bonus",
    from: ACCOUNTS.userPending(userId),
    to: ACCOUNTS.user(userId),
    amountMicro: pending,
    referenceType: "user",
    referenceId: userId,
    memo: "Starter bonus unlocked at $5 verified earnings",
  });
  return true;
}

/**
 * Called inside the same transaction as a verified impression. When the
 * referred user's lifetime qualifying advertising earnings cross the
 * qualification threshold and the platform's share of that spend covers the
 * reward, the referral pays out once. The conditional UPDATE is the
 * idempotency gate: concurrent impressions can both see `pending`, but only
 * one can flip the row and post the bonus.
 *
 * The referrer's tier ($0.50, $0.40, $0.30, then $0.20) is the count of
 * their referrals already paid, read under a lock on the referrer's row so
 * two referrals vesting at once cannot both take the first tier.
 */
export async function maybeQualifyReferral(
  tx: LedgerTx,
  referredUserId: string,
  earnedMicro?: bigint,
): Promise<boolean> {
  const [referral] = await tx
    .select()
    .from(referrals)
    .where(eq(referrals.referredUserId, referredUserId))
    .limit(1);
  if (!referral || (referral.status !== "pending" && referral.status !== "qualified")) {
    return false;
  }

  const earned = earnedMicro ?? (await qualifyingAdvertisingEarningsMicro(tx, referredUserId));
  if (earned < BigInt(STARTER_VEST_EARNINGS_MICRO)) return false;

  // pending → qualified: the referred user's own advertising revenue crossed
  // the threshold. This is deliberately a separate persisted state from
  // "funded" so the audit trail never skips a lifecycle step.
  if (referral.status === "pending") {
    await tx
      .update(referrals)
      .set({ status: "qualified", qualifiedEarningsMicro: earned })
      .where(and(eq(referrals.id, referral.id), eq(referrals.status, "pending")));
  }

  await tx.select({ id: users.id }).from(users).where(eq(users.id, referral.referrerId)).for("update");
  const [paid] = await tx
    .select({ n: count() })
    .from(referrals)
    .where(and(eq(referrals.referrerId, referral.referrerId), eq(referrals.status, "paid")));
  const bonusMicro = BigInt(referrerBonusMicro(Number(paid?.n ?? 0)));
  if (!referralFundingCoversBonus(earned, bonusMicro)) return false;

  // qualified → funded → payable. Both timestamps are written before the
  // one-time payment, so an operator can audit exactly when funding and
  // payability were established.
  const fundedAt = referral.fundedAt ?? new Date();
  await tx
    .update(referrals)
    .set({ fundingStatus: "reserved", fundedAt, payableAt: new Date() })
    .where(and(eq(referrals.id, referral.id), eq(referrals.status, "qualified")));

  const claimed = await tx
    .update(referrals)
    .set({ status: "paid", paidAt: new Date(), qualifiedEarningsMicro: earned, bonusMicro })
    .where(and(eq(referrals.id, referral.id), eq(referrals.status, "qualified")))
    .returning({ id: referrals.id });
  if (claimed.length === 0) return false; // another settlement already paid it

  await postTransfer(tx, {
    entryType: "referral_bonus",
    from: ACCOUNTS.platformPromoLiability,
    to: ACCOUNTS.user(referral.referrerId),
    amountMicro: bonusMicro,
    referenceType: "referral",
    referenceId: referral.id,
    memo: "Referral bonus — referred user reached $5 verified earnings",
  });
  return true;
}

/**
 * The reverse of `maybeVestStarterBonuses`, for a reversal that takes the
 * user's verified earnings back under the vest point: whatever starter bonus
 * was unlocked goes back to pending until they earn it again. The amount is
 * read from the ledger (unlocks minus earlier re-locks), so repeated
 * reversals never move more than was unlocked. The user balance may go
 * negative if the bonus was already withdrawn; payouts read the balance and
 * stay blocked until it recovers.
 */
export async function maybeRelockStarterBonuses(tx: LedgerTx, userId: string): Promise<boolean> {
  const earned = await qualifyingAdvertisingEarningsMicro(tx, userId);
  if (earned >= BigInt(STARTER_VEST_EARNINGS_MICRO)) return false;

  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
  const [row] = await tx
    .select({ sum: sql<string>`coalesce(sum(${ledgerEntries.amountMicro}), 0)` })
    .from(ledgerEntries)
    .where(
      and(
        eq(ledgerEntries.account, ACCOUNTS.user(userId)),
        eq(ledgerEntries.entryType, "welcome_bonus"),
        eq(ledgerEntries.referenceType, "user"),
      ),
    );
  const unlocked = BigInt(row?.sum ?? "0");
  if (unlocked <= 0n) return false;
  await postTransfer(tx, {
    entryType: "welcome_bonus",
    from: ACCOUNTS.user(userId),
    to: ACCOUNTS.userPending(userId),
    amountMicro: unlocked,
    referenceType: "user",
    referenceId: userId,
    memo: "Starter bonus re-locked: verified earnings fell under $5 after a reversal",
  });
  return true;
}

/**
 * The reverse of `maybeQualifyReferral`: when a reversal takes the referred
 * user back under the vest point, a paid referrer bonus is taken back and the
 * referral returns to pending, so it pays again (at the then-current tier)
 * only if the referred user earns it again. `reversedAt` records the
 * clawback for audit.
 */
export async function maybeClawBackReferral(tx: LedgerTx, referredUserId: string): Promise<boolean> {
  const earned = await qualifyingAdvertisingEarningsMicro(tx, referredUserId);
  if (earned >= BigInt(STARTER_VEST_EARNINGS_MICRO)) return false;

  const [referral] = await tx
    .select()
    .from(referrals)
    .where(eq(referrals.referredUserId, referredUserId))
    .limit(1);
  if (!referral) return false;
  if (referral.status === "qualified") {
    await tx
      .update(referrals)
      .set({ status: "pending", fundingStatus: "unfunded", fundedAt: null, payableAt: null })
      .where(and(eq(referrals.id, referral.id), eq(referrals.status, "qualified")));
    return false;
  }
  if (referral.status !== "paid") return false;

  await tx.select({ id: users.id }).from(users).where(eq(users.id, referral.referrerId)).for("update");
  const reopened = await tx
    .update(referrals)
    .set({
      status: "pending",
      fundingStatus: "unfunded",
      fundedAt: null,
      payableAt: null,
      paidAt: null,
      reversedAt: new Date(),
    })
    .where(and(eq(referrals.id, referral.id), eq(referrals.status, "paid")))
    .returning({ id: referrals.id });
  if (reopened.length === 0) return false;

  const bonusMicro = referral.bonusMicro;
  if (bonusMicro > 0n) {
    await postTransfer(tx, {
      entryType: "referral_bonus",
      from: ACCOUNTS.user(referral.referrerId),
      to: ACCOUNTS.platformPromoLiability,
      amountMicro: bonusMicro,
      referenceType: "referral",
      referenceId: referral.id,
      memo: "Referral bonus taken back: referred user's earnings fell under $5 after a reversal",
    });
  }
  return true;
}
