/**
 * Plain-language outcomes for an ad view, shared by the member ledger and the
 * advertiser analytics.
 *
 * Telemetry stores precise internal reason codes (`lease_bad_signature`,
 * `cv_collapse`, ...). Those stay server-side: naming the exact fraud rule
 * that fired would teach a bot what to change. Members and advertisers see a
 * coarse outcome instead, specific enough to act on ("the ad was on screen
 * for less than the required time") and vague about how fraud is detected.
 */
export const VIEW_OUTCOMES = [
  "credited",
  "too_short",
  "no_input",
  "no_reply",
  "expired",
  "duplicate",
  "campaign_ended",
  "under_review",
  "reversed",
  "not_counted",
] as const;

export type ViewOutcome = (typeof VIEW_OUTCOMES)[number];

/** Outcomes where nobody was paid and the advertiser was not charged. */
export type FilteredViewOutcome = Exclude<ViewOutcome, "credited">;

export interface ViewOutcomeCopy {
  /** Short label for a status chip. Sentence case. */
  label: string;
  /** One sentence for the member who saw the ad. */
  member: string;
  /** One sentence for the advertiser who was not charged. */
  advertiser: string;
}

export const VIEW_OUTCOME_COPY: Record<ViewOutcome, ViewOutcomeCopy> = {
  credited: {
    label: "Credited",
    member: "Counted as a verified view and credited to your balance.",
    advertiser: "Verified view, charged at your bid.",
  },
  too_short: {
    label: "Too short",
    member:
      "The ad was not on screen long enough. Time only counts while the ad is mostly visible, the tab is in front and the window has focus.",
    advertiser: "The ad was not visible for the full required time.",
  },
  no_input: {
    label: "No activity",
    member: "No typing or pasting was detected in the chat before this ad, so it could not be verified as a person.",
    advertiser: "No sign of a person using the page.",
  },
  no_reply: {
    label: "No reply",
    member: "The assistant's reply was not detected while the ad was showing.",
    advertiser: "The ad did not run alongside a live AI reply.",
  },
  expired: {
    label: "Expired",
    member: "The ad was reported too late or from a stale session. Reloading the page fixes this.",
    advertiser: "The view could not be matched to a valid, current ad request.",
  },
  duplicate: {
    label: "Duplicate",
    member: "This ad view was already counted once. Each served ad pays at most once.",
    advertiser: "A repeat report of a view that was already counted.",
  },
  campaign_ended: {
    label: "Campaign ended",
    member: "The campaign ran out of budget or was paused while the ad was on screen. This is not your fault.",
    advertiser: "Your budget or funds ran out, or the campaign was paused, before the view finished.",
  },
  under_review: {
    label: "Under review",
    member: "This view was held by an automated quality check and was not paid.",
    advertiser: "Held by automated invalid-traffic checks.",
  },
  reversed: {
    label: "Reversed",
    member: "A reviewer reversed this view after it was credited, and the amount was taken back.",
    advertiser: "Reversed by a reviewer after it was counted, and refunded to you.",
  },
  not_counted: {
    label: "Not counted",
    member: "This view did not meet the requirements for a verified view.",
    advertiser: "Did not meet the requirements for a verified view.",
  },
};

const DUPLICATE = new Set(["lease_already_consumed", "impression_duplicate"]);
const CAMPAIGN_ENDED = new Set([
  "campaign_missing",
  "campaign_not_running",
  "campaign_budget_exhausted",
  "advertiser_funds_exhausted",
]);

/** Map one internal reason code to its public outcome. */
export function outcomeForReason(reason: string): FilteredViewOutcome {
  if (reason === "reversed") return "reversed";
  if (reason === "below_threshold") return "too_short";
  if (reason === "no_trusted_input") return "no_input";
  if (reason === "no_ai_mutation") return "no_reply";
  if (DUPLICATE.has(reason)) return "duplicate";
  if (CAMPAIGN_ENDED.has(reason)) return "campaign_ended";
  if (reason.startsWith("lease_")) return "expired";
  // Every other code is a fraud or cadence rule. Its name stays private.
  return "under_review";
}

// When several reasons apply, the most decisive one wins: a reversal or a
// hold overrides everything, and "too short" (the most common, least
// suspicious outcome) is shown only when nothing else explains the miss.
const PRECEDENCE: FilteredViewOutcome[] = [
  "reversed",
  "under_review",
  "duplicate",
  "expired",
  "campaign_ended",
  "no_input",
  "no_reply",
  "too_short",
];

/**
 * The public outcome of one stored impression. `status` is the impression's
 * stored status (`verified` | `rejected` | `flagged`).
 */
export function viewOutcome(earned: boolean, status: string, reasons: readonly string[]): ViewOutcome {
  if (earned) return "credited";
  const found = new Set(reasons.map(outcomeForReason));
  for (const outcome of PRECEDENCE) if (found.has(outcome)) return outcome;
  return status === "flagged" ? "under_review" : "not_counted";
}

export function isViewOutcome(value: string): value is ViewOutcome {
  return (VIEW_OUTCOMES as readonly string[]).includes(value);
}

/** Views of one campaign that were not charged, grouped by public outcome. */
export interface FilteredViewBreakdown {
  total: number;
  /** Largest first. Outcomes with no views are left out. */
  byOutcome: { outcome: FilteredViewOutcome; count: number }[];
}

/**
 * Fold impression rows (grouped by status and reasons, with a count) into a
 * breakdown. Earned rows are skipped: they were charged.
 */
export function summarizeFilteredViews(
  rows: readonly { earned: boolean; status: string; reasons: readonly string[] | null; count: number }[],
): FilteredViewBreakdown {
  const counts = new Map<FilteredViewOutcome, number>();
  let total = 0;
  for (const row of rows) {
    const outcome = viewOutcome(row.earned, row.status, row.reasons ?? []);
    if (outcome === "credited" || row.count <= 0) continue;
    counts.set(outcome, (counts.get(outcome) ?? 0) + row.count);
    total += row.count;
  }
  const byOutcome = [...counts.entries()]
    .map(([outcome, count]) => ({ outcome, count }))
    .sort((a, b) => b.count - a.count || a.outcome.localeCompare(b.outcome));
  return { total, byOutcome };
}
