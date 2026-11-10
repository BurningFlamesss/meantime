import { createHash } from "node:crypto";
import { and, eq, or, sql } from "drizzle-orm";
import {
  REFERRAL_QUALIFY_EARNINGS_USD,
  REFERRAL_BONUS_USD,
  REFERRAL_COST_RESERVE_MICRO,
  REVENUE_SHARE,
} from "@meantime/shared";
import {
  type Db,
  devices,
  ledgerEntries,
  referrals,
  userNetworkEvents,
} from "@meantime/shared/db";
import type { LedgerTx } from "./ledger.js";
import { ACCOUNTS, postTransfer } from "./ledger.js";

/**
 * Referral anti-fraud. The economics are the first line of defense: a bonus
 * only vests after the referred user earns $1.00 in *verified* views, so a
 * farmed account that never genuinely uses the product pays nothing. On top
 * of that, self-referrals are blocked by network and device identity.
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
 * spend is `E * 45/55`. The reward must fit inside it.
 *
 * Operating costs are not modelled yet; this is deliberately a floor, not a
 * P&L. A cost reserve belongs here before referral rewards scale.
 */
export function referralFundingCoversBonus(
  qualifyingEarningsMicro: bigint,
  bonusMicro: bigint,
): boolean {
  if (qualifyingEarningsMicro <= 0n || bonusMicro <= 0n) return false;
  const platformMarginMicro =
    (qualifyingEarningsMicro * BigInt(REVENUE_SHARE.PLATFORM_BPS)) /
    BigInt(REVENUE_SHARE.USER_BPS);
  return platformMarginMicro - BigInt(REFERRAL_COST_RESERVE_MICRO) >= bonusMicro;
}

/**
 * Called inside the same transaction as a verified impression. When the
 * referred user's lifetime qualifying advertising earnings cross the
 * qualification threshold and the platform's share of that spend covers the
 * reward, the referral pays out once. The conditional UPDATE is the
 * idempotency gate: concurrent impressions can both see `pending`, but only
 * one can flip the row and post the bonus.
 */
export async function maybeQualifyReferral(
  tx: LedgerTx,
  referredUserId: string,
): Promise<boolean> {
  const [referral] = await tx
    .select()
    .from(referrals)
    .where(eq(referrals.referredUserId, referredUserId))
    .limit(1);
  if (!referral || (referral.status !== "pending" && referral.status !== "qualified")) {
    return false;
  }

  const earned = await qualifyingAdvertisingEarningsMicro(tx, referredUserId);
  if (earned < BigInt(REFERRAL_QUALIFY_EARNINGS_USD)) return false;

  // pending → qualified: the referred user's own advertising revenue crossed
  // the threshold. This is deliberately a separate persisted state from
  // "funded" so the audit trail never skips a lifecycle step.
  if (referral.status === "pending") {
    await tx
      .update(referrals)
      .set({ status: "qualified", qualifiedEarningsMicro: earned })
      .where(and(eq(referrals.id, referral.id), eq(referrals.status, "pending")));
  }

  const bonusMicro = referral.bonusMicro || BigInt(REFERRAL_BONUS_USD);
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
    .set({ status: "paid", paidAt: new Date(), qualifiedEarningsMicro: earned })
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
    memo: "Referral bonus — referred user reached qualifying verified earnings",
  });
  return true;
}
