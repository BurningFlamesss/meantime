import { REVENUE_SHARE } from "./constants.js";

/**
 * Reward economics: the single model behind the welcome bonus, referral
 * tiers and merch milestones. Pure integer micro-dollar arithmetic, shared
 * by the API (to refuse a loss-making milestone) and the tests.
 *
 * The one fact everything rests on: when a user *earns* E from ads, the
 * advertiser paid E × 100/55 and the platform kept E × 45/55. At $5 earned
 * the platform has $4.09, not 45% × $5 = $2.25 (that would be 45% of the
 * user's share, not of the advertiser's spend).
 *
 * Maintenance (hosting, review time, payout fees) is not in this model; it
 * is why every checkpoint keeps a minimum margin instead of breaking even.
 */

/** Welcome bonus, held pending until the user's own ad earnings reach the vest point. */
export const WELCOME_BONUS_MICRO = 500_000; // $0.50
/** Bonus for the user who signed up with a referral link; vests with the welcome bonus. */
export const REFERRED_BONUS_MICRO = 500_000; // $0.50
/**
 * Referrer bonus by how many of their referrals have already paid out:
 * 1st $0.50, 2nd $0.40, 3rd $0.30, every later one $0.20.
 */
export const REFERRER_BONUS_TIERS_MICRO = [500_000, 400_000, 300_000, 200_000] as const;
/**
 * Verified ad earnings (the user's 55%) at which the starter bonuses vest:
 * the welcome bonus unlocks, the referred user's bonus is paid and the
 * referrer's bonus is paid. Equal to the payout threshold on purpose.
 */
export const STARTER_VEST_EARNINGS_MICRO = 5_000_000; // $5.00
/** The platform keeps at least this much at every reward checkpoint, before maintenance. */
export const MIN_REWARD_MARGIN_MICRO = 500_000; // $0.50

/** Referrer bonus for a referral that is the `paidBefore + 1`-th of theirs to pay out. */
export function referrerBonusMicro(paidBefore: number): number {
  const tiers = REFERRER_BONUS_TIERS_MICRO;
  const index = Math.min(Math.max(0, Math.floor(paidBefore)), tiers.length - 1);
  return tiers[index] ?? tiers[tiers.length - 1] ?? 0;
}

/**
 * Worst-case starter cost of one user: their welcome bonus, their referred
 * bonus, and the highest referrer tier (we cannot know at planning time
 * whether they are someone's first referral).
 */
export const STARTER_COST_MICRO =
  WELCOME_BONUS_MICRO + REFERRED_BONUS_MICRO + REFERRER_BONUS_TIERS_MICRO[0];

/** The platform's share of the advertiser spend behind `userEarnedMicro` of user earnings. */
export function platformShareMicro(userEarnedMicro: number): number {
  if (userEarnedMicro <= 0) return 0;
  return Math.floor((userEarnedMicro * REVENUE_SHARE.PLATFORM_BPS) / REVENUE_SHARE.USER_BPS);
}

/** Smallest user earnings whose platform share is at least `shareMicro`. */
export function earningsForPlatformShareMicro(shareMicro: number): number {
  if (shareMicro <= 0) return 0;
  return Math.ceil((shareMicro * REVENUE_SHARE.USER_BPS) / REVENUE_SHARE.PLATFORM_BPS);
}

export interface MilestoneCost {
  /** Optional id, echoed back in the evaluation. */
  id?: string;
  name: string;
  /** Lifetime verified ad earnings (user share) that unlock it. Zero or less is never claimable. */
  requiredEarningsMicro: number;
  /** Landed cost: product, packing and shipping. */
  estimatedCostMicro: number;
  /** Any cash bonus paid with it. */
  bonusMicro: number;
}

export interface MilestoneCheck {
  id?: string;
  name: string;
  requiredEarningsMicro: number;
  /** Platform share at the threshold minus starter costs and every reward unlocked by then. */
  marginMicro: number;
  /** Most this milestone's cost + bonus could be, all else equal, and still keep the margin. */
  maxCostMicro: number;
  /** Lowest threshold at which this milestone, as costed, keeps the margin. */
  minimumEarningsMicro: number;
  viable: boolean;
}

function costOf(m: MilestoneCost): number {
  return Math.max(0, m.estimatedCostMicro) + Math.max(0, m.bonusMicro);
}

/**
 * Margin left after a user has earned `earnedMicro` and claimed every
 * milestone in `plan` unlocked by then, with worst-case starter costs once
 * the starter bonuses have vested.
 */
export function marginAtMicro(earnedMicro: number, plan: readonly MilestoneCost[]): number {
  const starter = earnedMicro >= STARTER_VEST_EARNINGS_MICRO ? STARTER_COST_MICRO : 0;
  const rewards = plan
    .filter((m) => m.requiredEarningsMicro > 0 && m.requiredEarningsMicro <= earnedMicro)
    .reduce((sum, m) => sum + costOf(m), 0);
  return platformShareMicro(earnedMicro) - starter - rewards;
}

/**
 * Checks every milestone at its own threshold: a user who stops right after
 * claiming it must still have left the platform `MIN_REWARD_MARGIN_MICRO`.
 * Milestones that share a threshold are all counted there.
 */
export function evaluateMilestonePlan(plan: readonly MilestoneCost[]): MilestoneCheck[] {
  return plan.map((m) => {
    const threshold = m.requiredEarningsMicro;
    if (threshold <= 0) {
      return {
        id: m.id,
        name: m.name,
        requiredEarningsMicro: threshold,
        marginMicro: 0,
        maxCostMicro: 0,
        minimumEarningsMicro: 0,
        viable: false,
      };
    }
    const marginMicro = marginAtMicro(threshold, plan);
    const maxCostMicro = Math.max(0, marginMicro + costOf(m) - MIN_REWARD_MARGIN_MICRO);
    // Everything else unlocked at or below this threshold stays counted; the
    // threshold only has to grow until the platform share covers it all.
    const othersCost = plan
      .filter((o) => o !== m && o.requiredEarningsMicro > 0 && o.requiredEarningsMicro <= threshold)
      .reduce((sum, o) => sum + costOf(o), 0);
    const needed = STARTER_COST_MICRO + othersCost + costOf(m) + MIN_REWARD_MARGIN_MICRO;
    return {
      id: m.id,
      name: m.name,
      requiredEarningsMicro: threshold,
      marginMicro,
      maxCostMicro,
      minimumEarningsMicro: Math.max(STARTER_VEST_EARNINGS_MICRO, earningsForPlatformShareMicro(needed)),
      viable: marginMicro >= MIN_REWARD_MARGIN_MICRO,
    };
  });
}

/** Margin on a user's first `STARTER_VEST_EARNINGS_MICRO`, with nothing but starter bonuses. */
export function starterMarginMicro(): number {
  return platformShareMicro(STARTER_VEST_EARNINGS_MICRO) - STARTER_COST_MICRO;
}

/** The studio's default bid, used only to translate earnings into an approximate view count. */
export const REFERENCE_CPM_MICRO = 2_500_000; // $2.50 per 1,000 verified views

/**
 * Roughly how many verified views earn `earnedMicro` for the user at a given
 * CPM. A guide for copy ("≈3,600 views"), never a threshold: per-view pay
 * varies with every campaign's bid.
 */
export function approxViewsForEarningsMicro(earnedMicro: number, cpmMicro: number = REFERENCE_CPM_MICRO): number {
  if (earnedMicro <= 0 || cpmMicro <= 0) return 0;
  const userPerThousand = (cpmMicro * REVENUE_SHARE.USER_BPS) / 10_000;
  return Math.ceil((earnedMicro * 1000) / userPerThousand);
}
