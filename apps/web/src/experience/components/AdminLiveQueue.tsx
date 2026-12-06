import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  AlertTriangle,
  BadgeDollarSign,
  BrainCircuit,
  Check,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Gift,
  Landmark,
  Lightbulb,
  Loader2,
  LockKeyhole,
  MapPin,
  Megaphone,
  PauseCircle,
  RefreshCw,
  ShieldCheck,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { SHIPPING } from "@meantime/shared/constants";
import type { ShippingAddress, TrustScoreBreakdown } from "@meantime/shared";
import { ApiError, apiAsAdmin, endAdminSession } from "../../lib/api";
import {
  OPERATOR_SESSION_TTL_MS,
  getOperatorToken,
  setOperatorRole,
  subscribeOperatorSession,
  type OperatorEndReason,
} from "../../lib/operator-session";
import { AdBox, InsightPill } from "./AdBox";
import { CopyButton } from "./CopyButton";
import { Gauge, Segments } from "./Meters";
import { AdminMfaReset } from "./AdminMfaReset";
import { OperatorSignIn } from "./OperatorSignIn";

/* ------------------------------------------------------------------ rows */

type Recommendation = "approve" | "flag";

interface Moderated {
  /** Laya's safety score: high is safe. The console shows risk = 100 − score. */
  moderationScore: number | null;
  moderationReasons: string[] | null;
}

/** Copy, link, and logo as the pill renders them; the logo is judged by eye. */
interface CreativeFieldsRow {
  headline: string;
  bodyText: string;
  ctaText: string;
  targetUrl: string;
  logoDataUrl: string | null;
}

interface CampaignRow extends CreativeFieldsRow, Moderated {
  id: string;
  name: string;
  status: string;
  recommendation: Recommendation;
}

interface VariantRow extends CreativeFieldsRow, Moderated {
  id: string;
  campaignId: string;
  label: string;
  recommendation: Recommendation;
}

interface TaskRow extends Moderated {
  id: string;
  email: string | null;
  taskType: string;
  postUrl: string;
  screenshotKey: string;
  rewardMicro: string;
  createdAt: string;
  recommendation: Recommendation;
}

interface QueuePayoutRow {
  id: string;
  email: string | null;
  amountMicro: string;
  status: string;
  trustScoreAtRequest: number | null;
  trustBreakdown: TrustScoreBreakdown | null;
  requestedAt: string;
  method: string | null;
  address: string | null;
  localAmountMinor?: string;
  localCurrency?: string;
}

interface ListedPayoutRow {
  id: string;
  userEmail: string | null;
  amountMicro: string;
  status: string;
  method: string | null;
  addressDisplay: string | null;
  trustScoreAtRequest: number | null;
  requestedAt: string;
  localAmountMinor?: string;
  localCurrency?: string;
}

interface FundRow {
  id: string;
  advertiserId: string;
  companyName: string;
  email: string;
  amountMicro: string;
  method: string;
  reference: string;
  payerReference: string | null;
  /** Nepal QR only: the exact amount the advertiser was asked to pay, in paisa. */
  localAmountMinor?: string | null;
  localCurrency?: string | null;
  /** When the advertiser pressed "I've paid"; a claim, not proof. */
  paidReportedAt?: string | null;
  /** Set when the advertiser paid to put a specific approved campaign live. */
  campaignName: string | null;
  status: string;
  requestedAt: string;
  balanceMicro: string;
}

interface InsightRow extends Moderated {
  id: string;
  title: string;
  introduction: string | null;
  content: string | null;
  categoryId: string;
  sourceType: string;
  editorialStatus: string;
  destinationUrl: string | null;
}

interface MerchRow {
  id: string;
  email: string | null;
  milestone: string;
  rewardType: string;
  rewardDescription: string | null;
  estimatedCostMicro: string;
  /** Micro-dollars, as a string (bigint on the API). */
  requiredEarningsMicro: string;
  claimStatus: "requested" | "approved";
  hasShippingAddress: boolean;
  shippingCountry: string | null;
  claimedAt: string | null;
}

interface QueueResponse {
  campaigns: CampaignRow[];
  variants: VariantRow[];
  tasks: TaskRow[];
  payouts: QueuePayoutRow[];
  funds: FundRow[];
}

interface Overview {
  reserve: {
    revenueMicro: string;
    promoSpentMicro: string;
    merchCommittedMicro: string;
    headroomMicro: string;
    healthPct: number;
  };
  funds: {
    cashReceivedMicro: string;
    advertiserPrepaidMicro: string;
    /** Spend beyond deposits on accounts from before prepaid enforcement. */
    advertiserOverdrawnMicro?: string;
    advertiserOverdrawnCount?: number;
  };
  liabilities: {
    userAvailableMicro: string;
    userPendingMicro: string;
    payoutsOpenMicro: string;
    payoutsFrozenMicro: string;
    merchClaims: number;
  };
  /** Last scheduled ledger reconciliation on this API instance; null before the first run. */
  ledgerCheck?: {
    checkedAt: string;
    balanced: boolean | null;
    unbalancedGroupCount: number;
    overallSumMicro: string;
    error?: string;
  } | null;
  /** This API instance's view of Laya; null when Laya is turned off. */
  moderationService?: {
    down: boolean;
    consecutiveFailures: number;
    failingSince: string | null;
    lastFailure: string | null;
    lastOkAt: string | null;
  } | null;
}

/** One payout shape for the deck, whichever endpoint it came from. */
interface PayoutItemRow {
  id: string;
  email: string | null;
  amountMicro: string;
  status: string;
  method: string | null;
  address: string | null;
  trustScore: number | null;
  trustBreakdown: TrustScoreBreakdown | null;
  requestedAt: string;
  localAmountMinor?: string;
  localCurrency?: string;
}

type DeckItem =
  | { kind: "fund"; key: string; row: FundRow }
  | { kind: "payout"; key: string; row: PayoutItemRow }
  | { kind: "campaign"; key: string; row: CampaignRow }
  | { kind: "variant"; key: string; row: VariantRow }
  | { kind: "task"; key: string; row: TaskRow }
  | { kind: "insight"; key: string; row: InsightRow }
  | { kind: "merch"; key: string; row: MerchRow };

type Tab = "all" | "funds" | "payouts" | "campaigns" | "tasks" | "insights" | "merch";

const TAB_OF: Record<DeckItem["kind"], Exclude<Tab, "all">> = {
  fund: "funds",
  payout: "payouts",
  campaign: "campaigns",
  variant: "campaigns",
  task: "tasks",
  insight: "insights",
  merch: "merch",
};

const TABS: [Tab, string][] = [
  ["all", "All"],
  ["funds", "Funds"],
  ["payouts", "Payouts"],
  ["campaigns", "Campaigns"],
  ["tasks", "Tasks"],
  ["insights", "Insights"],
  ["merch", "Merch"],
];

/** Who the connected key belongs to, from GET /admin/whoami. */
type OperatorRole = "admin" | "review";

// A reviewer key moderates content only; money tabs would just 403.
const REVIEW_TABS: ReadonlySet<Tab> = new Set<Tab>(["all", "campaigns", "tasks", "insights"]);

/* --------------------------------------------------------------- helpers */

function money(micro: string | number | null | undefined): string {
  const value = Number(micro);
  if (!Number.isFinite(value)) return "—";
  return (value / 1_000_000).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
  });
}

function sumMicro(a: string, b: string): string {
  try {
    return (BigInt(a) + BigInt(b)).toString();
  } catch {
    return "";
  }
}

function when(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** A rupee amount held in paisa, with Indian digit grouping (1,23,456). */
function localMoney(minor: string, currency: string = "NPR"): string {
  return `${currency} ${(Number(minor) / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function humanize(value: string): string {
  return value.replace(/[_:]/g, " ");
}

function errorCode(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  try {
    const parsed: unknown = JSON.parse(error.body);
    if (parsed && typeof parsed === "object" && "error" in parsed && typeof parsed.error === "string") {
      return parsed.error;
    }
  } catch {
    // Non-JSON body: fall through to the status-based message.
  }
  return null;
}

function messageFor(error: unknown): string {
  if (error instanceof ApiError) {
    const code = errorCode(error);
    if (code === "operator_session_expired") return "The console session ran out. Sign in again.";
    if (error.status === 401) return "The console session was refused. Sign in again.";
    if (error.status === 503) return "Set ADMIN_API_KEY or REVIEW_API_KEY on the API to enable this panel.";
    if (code === "admin_role_required") return "This is a reviewer key: it can moderate content, not move money.";
    if (error.status === 429) return "Too many requests. Wait a minute and try again.";
    if (code === "already_resolved") return "Someone already decided this one. Refreshing.";
    if (code === "receipt_reference_required") return "Add the receipt reference first.";
    return code ? `Request failed: ${humanize(code)}.` : `Request failed (${error.status}).`;
  }
  return "Could not reach the API.";
}

function revealMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 503) return "SHIPPING_ENCRYPTION_KEY is not set on the API.";
    if (error.status === 409) return "No address on file for this claim.";
    if (error.status === 422) return "The address cannot be decrypted with the current key.";
    if (error.status === 429) return "Reveal limit reached. Try again later.";
  }
  return messageFor(error);
}

const VISIBLE_REASON = (reason: string) =>
  !reason.startsWith("reviewer:") && !reason.startsWith("recommendation:");

function insightRecommendation(row: InsightRow): Recommendation {
  return row.moderationReasons?.includes("recommendation:approve") ? "approve" : "flag";
}

/* --------------------------------------------------------- risk signals */

interface Bar {
  label: string;
  /** Fill, 0–100. */
  value: number;
  display: string;
  color: string;
  title: string;
}

interface RiskView {
  title: string;
  /** Risk for the gauge, or null when there is no score to show. */
  gauge: number | null;
  verdict: { label: string; tone: "red" | "amber" | "emerald" };
  bars: Bar[];
  chips: string[];
  note?: string;
}

const AMBER = "#fbbf24";
const RED = "#f87171";
const EMERALD = "#10b981";

function countMatching(reasons: string[], test: (reason: string) => boolean): number {
  return reasons.filter(test).length;
}

function flagBar(label: string, count: number, color: string, title: string): Bar {
  return {
    label,
    value: count === 0 ? 0 : Math.min(100, 40 + count * 30),
    display: count === 0 ? "clear" : `${count} flag${count === 1 ? "" : "s"}`,
    color: count === 0 ? EMERALD : color,
    title,
  };
}

/**
 * Bars come from the reasons the API actually recorded, never invented
 * probabilities: Laya answers one choice question, so its share is a single
 * risk number and the rest are counts of deterministic policy signals.
 */
function moderationView(row: Moderated, recommendation: Recommendation): RiskView {
  const reasons = row.moderationReasons ?? [];
  const unavailable = row.moderationScore === null || reasons.includes("laya_unavailable");
  const risk = row.moderationScore === null ? null : Math.max(0, Math.min(100, 100 - row.moderationScore));
  const verdict: RiskView["verdict"] = unavailable
    ? { label: "Laya unavailable — judge by hand", tone: "amber" }
    : risk !== null && risk >= 85
      ? { label: "High-risk flag", tone: "red" }
      : risk !== null && risk >= 40
        ? { label: "Review closely", tone: "amber" }
        : recommendation === "flag"
          ? { label: "Flagged by policy", tone: "amber" }
          : { label: "Low-risk signal", tone: "emerald" };

  return {
    title: "Laya verdict.",
    gauge: risk,
    verdict,
    bars: [
      {
        label: "Content risk",
        value: risk ?? 0,
        display: risk === null ? "—" : `${risk}%`,
        color: risk !== null && risk > 40 ? AMBER : EMERALD,
        title: "100 − Laya's safety score. Advisory only.",
      },
      flagBar(
        "Laya labels",
        countMatching(reasons, (r) => r.startsWith("laya:")),
        RED,
        "Fraud, deceptive, phishing or low-quality labels from Laya.",
      ),
      flagBar(
        "Policy rules",
        countMatching(
          reasons,
          (r) => r.startsWith("blocked_term:") || r === "character_repetition" || r === "non_english_review",
        ),
        AMBER,
        "Deterministic checks that run before Laya.",
      ),
      flagBar(
        "Destination",
        countMatching(reasons, (r) => r === "invalid_url" || r === "suspicious_tld" || r === "invalid_post_url"),
        RED,
        "Link syntax and top-level-domain checks. Not a live URL scan.",
      ),
      flagBar(
        "Account history",
        countMatching(reasons, (r) => r === "prior_rejections" || r === "new_advertiser" || r === "new_account"),
        AMBER,
        "New accounts and earlier rejections.",
      ),
    ],
    chips: reasons.filter(VISIBLE_REASON).map(humanize),
  };
}

const TRUST_PARTS: [keyof Omit<TrustScoreBreakdown, "total">, string, string][] = [
  ["accountAgeScore", "Account age", "Older accounts score higher."],
  ["networkScore", "Network", "Shared networks with other earners lower this."],
  ["payoutUniquenessScore", "Payout uniqueness", "A destination reused across accounts lowers this."],
  ["interactionScore", "Interaction", "Human interaction proof on verified views."],
  ["cadenceScore", "Cadence", "Machine-regular view timing lowers this."],
];

function payoutView(row: PayoutItemRow): RiskView {
  const trust = row.trustBreakdown?.total ?? row.trustScore;
  const risk = trust === null ? null : Math.max(0, Math.min(100, 100 - trust));
  const verdict: RiskView["verdict"] =
    row.status === "frozen"
      ? { label: "Frozen — not debited until approved", tone: "red" }
      : trust === null
        ? { label: "No trust score recorded", tone: "amber" }
        : trust < 40
          ? { label: "Low trust", tone: "red" }
          : trust < 70
            ? { label: "Review closely", tone: "amber" }
            : { label: "Trusted pattern", tone: "emerald" };
  const breakdown = row.trustBreakdown;
  return {
    title: "Payout trust.",
    gauge: risk,
    verdict,
    bars: breakdown
      ? TRUST_PARTS.map(([key, label, title]) => {
          const score = breakdown[key];
          return {
            label,
            value: Math.max(0, Math.min(100, score * 5)),
            display: `${score}/20`,
            color: score >= 12 ? EMERALD : AMBER,
            title,
          };
        })
      : [],
    chips: [],
    note:
      row.status === "approved"
        ? "Approved and debited. Send the transfer, then record the processor reference to mark it paid."
        : breakdown
          ? "Trust is advisory: higher bars are safer. You make the call."
          : undefined,
  };
}

/* ---------------------------------------------------------- small parts */

function Fact({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="deck-fact">
      <span>{label}</span>
      <strong className={mono ? "mono" : undefined}>{children}</strong>
    </div>
  );
}

function SheetHost({ icon, name, tag, children }: { icon: ReactNode; name: string; tag: string; children: ReactNode }) {
  return (
    <div className="review-chat deck-sheet">
      <div className="review-chat-host">
        {icon}
        {name} <span>{tag}</span>
      </div>
      <div className="deck-sheet-body">{children}</div>
    </div>
  );
}

function HostChat({ children }: { children: ReactNode }) {
  return (
    <div className="review-chat">
      <div className="review-chat-host">
        <BrainCircuit size={18} />
        Assistant <span>HOST PREVIEW</span>
      </div>
      <div className="host-chat">
        <div className="host-prompt">Help me plan the next release.</div>
        <div className="host-answer">
          <BrainCircuit size={19} />
          <div>
            <span>Assistant</span>
            <div className="skeleton-lines">
              <i />
              <i />
              <i />
            </div>
          </div>
        </div>
      </div>
      <div className="review-ad-preview">{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------ component */

/**
 * Live operator deck: one decision at a time, the same shape as the sample
 * creative console but over real queues. Laya and the trust score only
 * advise; every button records a human decision that the API audit-logs.
 */
const SESSION_HOURS = OPERATOR_SESSION_TTL_MS / 3_600_000;

function tabFrom(section: string | undefined): Tab {
  return TABS.find(([value]) => value === section)?.[0] ?? "all";
}

function endedMessage(reason: OperatorEndReason | null): string | null {
  if (reason === "expired") return `Session expired after ${SESSION_HOURS} hours. Sign in again.`;
  if (reason === "rejected") return "The API ended this console session. Sign in again.";
  return null;
}

interface AdminLiveQueueProps {
  /** The queue tab named in the URL (`/admin?section=payouts`), driven by the console nav. */
  section?: string;
  onSectionChange?: (section: Tab) => void;
}

export function AdminLiveQueue({ section, onSectionChange }: AdminLiveQueueProps = {}) {
  const [sessionToken, setSessionToken] = useState("");
  // Why the last session closed, shown on the sign-in screen.
  const [endedNotice, setEndedNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() => tabFrom(section));
  const [index, setIndex] = useState(0);
  const [queue, setQueue] = useState<QueueResponse | null>(null);
  const [approvedPayouts, setApprovedPayouts] = useState<ListedPayoutRow[]>([]);
  const [insights, setInsights] = useState<InsightRow[]>([]);
  const [merch, setMerch] = useState<MerchRow[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [role, setRole] = useState<OperatorRole | null>(null);
  const [notes, setNotes] = useState("");
  const [referenceDraft, setReferenceDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [decided, setDecided] = useState(0);
  // A revealed address lives only here, only for SHIPPING.REVEAL_SECONDS, and
  // is dropped on navigation, decision, tab hide or disconnect.
  const [revealed, setRevealed] = useState<{ id: string; address: ShippingAddress; expiresAt: number } | null>(
    null,
  );
  const [now, setNow] = useState(() => Date.now());
  const referenceInput = useRef<HTMLInputElement>(null);

  // The session is shared with the console shell and other tabs: Lock,
  // expiry or a refused key in any of them closes the deck here too.
  useEffect(() => {
    const sync = (ended: OperatorEndReason | null) => {
      const token = getOperatorToken() ?? "";
      setSessionToken(token);
      if (token) {
        setEndedNotice(null);
        return;
      }
      setQueue(null);
      setApprovedPayouts([]);
      setInsights([]);
      setMerch([]);
      setOverview(null);
      setRole(null);
      setRevealed(null);
      setError(null);
      // getOperatorToken may itself end an expired session and re-enter sync
      // with "expired"; this outer call (ended null) must not wipe that message.
      if (ended) setEndedNotice(endedMessage(ended));
    };
    const unsubscribe = subscribeOperatorSession(({ ended }) => sync(ended));
    sync(null);
    return unsubscribe;
  }, []);

  // URL → tab when the console nav moves; tab → URL when the toolbar does.
  const sectionRef = useRef(section);
  sectionRef.current = section;
  const onSectionChangeRef = useRef(onSectionChange);
  onSectionChangeRef.current = onSectionChange;
  useEffect(() => {
    setTab(tabFrom(section));
    setIndex(0);
  }, [section]);
  useEffect(() => {
    if (tab !== tabFrom(sectionRef.current)) onSectionChangeRef.current?.(tab);
  }, [tab]);

  const refresh = useCallback(async () => {
    if (!sessionToken) return;
    setLoading(true);
    setError(null);
    try {
      const { role: nextRole } = await apiAsAdmin<{ role: OperatorRole }>("/admin/whoami");
      setRole(nextRole);
      setOperatorRole(nextRole);
      if (nextRole === "admin") {
        const [nextQueue, nextApproved, nextInsights, nextMerch, nextOverview] = await Promise.all([
          apiAsAdmin<QueueResponse>("/admin/queue"),
          apiAsAdmin<{ payouts: ListedPayoutRow[] }>("/admin/payouts?status=approved&limit=100"),
          apiAsAdmin<InsightRow[]>("/admin/insights"),
          apiAsAdmin<MerchRow[]>("/admin/rewards"),
          apiAsAdmin<Overview>("/admin/overview"),
        ]);
        setQueue(nextQueue);
        setApprovedPayouts(nextApproved.payouts);
        setInsights(nextInsights);
        setMerch(nextMerch);
        setOverview(nextOverview);
      } else {
        // The API returns empty fund and payout lists to a reviewer key.
        const [nextQueue, nextInsights] = await Promise.all([
          apiAsAdmin<QueueResponse>("/admin/queue"),
          apiAsAdmin<InsightRow[]>("/admin/insights"),
        ]);
        setQueue(nextQueue);
        setApprovedPayouts([]);
        setInsights(nextInsights);
        setMerch([]);
        setOverview(null);
        setTab((current) => (REVIEW_TABS.has(current) ? current : "all"));
      }
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setLoading(false);
    }
  }, [sessionToken]);

  useEffect(() => {
    if (sessionToken) void refresh();
  }, [sessionToken, refresh]);

  const items = useMemo<DeckItem[]>(() => {
    if (!queue) return [];
    const payouts: PayoutItemRow[] = [
      ...queue.payouts.map((p) => ({
        id: p.id,
        email: p.email,
        amountMicro: String(p.amountMicro),
        status: p.status,
        method: p.method,
        address: p.address,
        trustScore: p.trustScoreAtRequest,
        trustBreakdown: p.trustBreakdown,
        requestedAt: p.requestedAt,
        localAmountMinor: p.localAmountMinor,
        localCurrency: p.localCurrency,
      })),
      ...approvedPayouts.map((p) => ({
        id: p.id,
        email: p.userEmail,
        amountMicro: String(p.amountMicro),
        status: p.status,
        method: p.method,
        address: p.addressDisplay,
        trustScore: p.trustScoreAtRequest,
        trustBreakdown: null,
        requestedAt: p.requestedAt,
        localAmountMinor: p.localAmountMinor,
        localCurrency: p.localCurrency,
      })),
    ];
    // Waiting insights first; rejected and suspended ones stay reachable so a
    // decision can be overturned.
    const insightOrder = (s: string) => (s === "needs_review" ? 0 : 1);
    return [
      ...queue.funds.map((row) => ({ kind: "fund" as const, key: `fund:${row.id}`, row })),
      ...payouts.map((row) => ({ kind: "payout" as const, key: `payout:${row.id}`, row })),
      ...queue.campaigns.map((row) => ({ kind: "campaign" as const, key: `campaign:${row.id}`, row })),
      ...queue.variants.map((row) => ({ kind: "variant" as const, key: `variant:${row.id}`, row })),
      ...queue.tasks.map((row) => ({ kind: "task" as const, key: `task:${row.id}`, row })),
      ...[...insights]
        .sort((a, b) => insightOrder(a.editorialStatus) - insightOrder(b.editorialStatus))
        .map((row) => ({ kind: "insight" as const, key: `insight:${row.id}`, row })),
      ...merch.map((row) => ({ kind: "merch" as const, key: `merch:${row.id}`, row })),
    ];
  }, [queue, approvedPayouts, insights, merch]);

  const counts = useMemo(() => {
    const result: Record<Tab, number> = { all: 0, funds: 0, payouts: 0, campaigns: 0, tasks: 0, insights: 0, merch: 0 };
    for (const item of items) {
      result[TAB_OF[item.kind]] += 1;
      // "All" is what is waiting; overturnable insights live in their tab.
      if (item.kind !== "insight" || item.row.editorialStatus === "needs_review") result.all += 1;
    }
    return result;
  }, [items]);

  const deck = useMemo(
    () =>
      items.filter((item) =>
        tab === "all"
          ? item.kind !== "insight" || item.row.editorialStatus === "needs_review"
          : TAB_OF[item.kind] === tab,
      ),
    [items, tab],
  );
  const position = deck.length === 0 ? 0 : Math.min(index, deck.length - 1);
  const item: DeckItem | undefined = deck[position];
  const itemKey = item?.key ?? "";

  // Anything typed or revealed belongs to one item only.
  useEffect(() => {
    setReferenceDraft("");
    setRevealed(null);
  }, [itemKey]);

  useEffect(() => {
    if (!revealed) return;
    const tick = window.setInterval(() => {
      const t = Date.now();
      if (t >= revealed.expiresAt) setRevealed(null);
      else setNow(t);
    }, 500);
    const hide = () => {
      if (document.visibilityState === "hidden") setRevealed(null);
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [revealed]);

  // Ends the session here and on the API; the subscription above clears the deck.
  const disconnect = () => {
    endAdminSession();
  };

  const post = useCallback(
    async (busyKey: string, path: string, json: Record<string, unknown>, success: string) => {
      setBusy(busyKey);
      try {
        await apiAsAdmin<Record<string, unknown>>(path, { method: "POST", json });
        toast.success(success);
        setNotes("");
        setReferenceDraft("");
        setRevealed(null);
        setDecided((n) => n + 1);
        await refresh();
      } catch (err) {
        toast.error(messageFor(err));
        if (errorCode(err) === "already_resolved") await refresh();
      } finally {
        setBusy(null);
      }
    },
    [refresh],
  );

  const note = notes.trim() || undefined;

  const primary = useMemo(() => {
    if (!item) return null;
    const busyKey = `${item.key}:primary`;
    switch (item.kind) {
      case "fund":
        // Card money is credited only by the signed Stripe webhook.
        if (item.row.method === "stripe") return null;
        return {
          label: `Credit ${money(item.row.amountMicro)} to ${item.row.companyName}`,
          icon: <Landmark size={16} />,
          run: () => {
            const receipt = referenceDraft.trim();
            if (receipt.length < 3) {
              toast.error("Enter the bank or processor reference the money arrived on.");
              referenceInput.current?.focus();
              return;
            }
            void post(
              busyKey,
              `/admin/funds/${item.row.id}/review`,
              { decision: "approve", receiptReference: receipt, notes: note },
              `${money(item.row.amountMicro)} credited to ${item.row.companyName}.`,
            );
          },
        };
      case "payout":
        if (item.row.status === "approved") {
          return {
            label: "Mark paid",
            icon: <Wallet size={16} />,
            run: () => {
              const reference = referenceDraft.trim();
              if (!reference) {
                toast.error("Add the processor reference first.");
                referenceInput.current?.focus();
                return;
              }
              void post(
                busyKey,
                `/admin/payouts/${item.row.id}/settle`,
                { processorReference: reference },
                "Payout marked paid.",
              );
            },
          };
        }
        return {
          label: "Approve payout",
          icon: <Check size={16} />,
          run: () =>
            void post(
              busyKey,
              `/admin/payouts/${item.row.id}/review`,
              { decision: "approve", notes: note },
              "Payout approved.",
            ),
        };
      case "campaign":
      case "variant":
      case "task": {
        // Paying a task reward moves money, so only an admin key approves one.
        if (item.kind === "task" && role !== "admin") return null;
        const path = item.kind === "campaign" ? "campaigns" : item.kind === "variant" ? "variants" : "tasks";
        return {
          label: item.kind === "task" ? "Approve & pay" : "Approve",
          icon: <Check size={16} />,
          run: () =>
            void post(
              busyKey,
              `/admin/${path}/${item.row.id}/review`,
              { decision: "approve", notes: note },
              "Approved by the operator.",
            ),
        };
      }
      case "insight":
        return {
          label: "Publish",
          icon: <Check size={16} />,
          run: () =>
            void post(
              busyKey,
              `/admin/insights/${item.row.id}/review`,
              { decision: "approve", notes: note },
              "Insight published.",
            ),
        };
      case "merch":
        return item.row.claimStatus === "requested"
          ? {
              label: "Approve claim",
              icon: <Check size={16} />,
              run: () =>
                void post(
                  busyKey,
                  `/admin/rewards/${item.row.id}/review`,
                  { decision: "approve", notes: note },
                  "Claim approved. Pack it next.",
                ),
            }
          : {
              label: "Mark shipped",
              icon: <Truck size={16} />,
              run: () =>
                void post(
                  busyKey,
                  `/admin/rewards/${item.row.id}/review`,
                  { decision: "fulfill", notes: note },
                  "Marked shipped. The address was deleted.",
                ),
            };
    }
  }, [item, note, post, referenceDraft, role]);

  const reject = useMemo(() => {
    if (!item) return null;
    // An approved payout has already been debited. If it cannot be sent, the
    // fail route closes it and refunds the user; the note is the reason.
    if (item.kind === "payout" && item.row.status === "approved") {
      return () => {
        if (!note || note.length < 3) {
          toast.error("Add why it could not be sent in Reviewer note; the member sees it.");
          return;
        }
        void post(
          `${item.key}:reject`,
          `/admin/payouts/${item.row.id}/fail`,
          { reason: note },
          "Payout closed as not sent. The member was refunded.",
        );
      };
    }
    const path: Record<DeckItem["kind"], string> = {
      fund: "funds",
      payout: "payouts",
      campaign: "campaigns",
      variant: "variants",
      task: "tasks",
      insight: "insights",
      merch: "rewards",
    };
    return () => {
      // A rejected top-up shows the advertiser this note as the reason, so
      // the console will not send one without it.
      if (item.kind === "fund" && !note) {
        toast.error("Add a reason in Reviewer note; the advertiser sees it.");
        return;
      }
      void post(
        `${item.key}:reject`,
        `/admin/${path[item.kind]}/${item.row.id}/review`,
        { decision: "reject", notes: note },
        item.kind === "merch"
          ? "Claim rejected. Any address on file was deleted."
          : item.kind === "fund"
            ? "Top-up rejected. The advertiser sees your reason."
            : "Rejected by the operator.",
      );
    };
  }, [item, note, post]);

  const suspend =
    item?.kind === "insight" && item.row.editorialStatus !== "suspended"
      ? () =>
          void post(
            `${item.key}:suspend`,
            `/admin/insights/${item.row.id}/review`,
            { decision: "suspend", notes: note },
            "Insight suspended.",
          )
      : null;

  const reveal = async (id: string) => {
    setBusy(`merch:${id}:reveal`);
    try {
      const result = await apiAsAdmin<{ address: ShippingAddress }>(`/admin/rewards/${id}/shipping`, {
        method: "POST",
        cache: "no-store",
      });
      setNow(Date.now());
      setRevealed({ id, address: result.address, expiresAt: Date.now() + SHIPPING.REVEAL_SECONDS * 1000 });
    } catch (err) {
      toast.error(revealMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const move = useCallback(
    (delta: number) => setIndex(Math.max(0, Math.min(deck.length - 1, position + delta))),
    [deck.length, position],
  );

  useEffect(() => {
    if (!sessionToken) return;
    const handle = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable) ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.repeat
      )
        return;
      const key = e.key.toLowerCase();
      if (key === "j" && primary && !busy) {
        e.preventDefault();
        primary.run();
      } else if (key === "k" && reject && !busy) {
        e.preventDefault();
        reject();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        move(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        move(-1);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [sessionToken, primary, reject, busy, move]);

  if (!sessionToken) {
    return <OperatorSignIn notice={endedNotice} />;
  }

  const admin = role === "admin";
  const visibleTabs = admin ? TABS : TABS.filter(([value]) => REVIEW_TABS.has(value));
  const busyFor = (suffix: string) => Boolean(item && busy === `${item.key}:${suffix}`);
  const risk = item ? riskFor(item) : null;

  return (
    <section className="admin-live" data-testid="admin-live-queue">
      <div className="admin-live-heading">
        <div>
          <span className="eyebrow" data-testid="admin-live-role">
            LIVE OPERATOR QUEUE{role ? ` · ${admin ? "ADMIN" : "REVIEWER"}` : ""}
          </span>
          <h2>Final decisions, recorded.</h2>
          <p>
            One item at a time. <kbd>J</kbd> approves, <kbd>K</kbd> rejects, arrow keys move. Laya and
            the trust score only advise; nothing is approved or rejected without you.
          </p>
        </div>
        <div className="admin-live-actions">
          <button className="button secondary" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw size={14} className={loading ? "spin" : undefined} />
            Refresh
          </button>
        </div>
      </div>

      {error ? (
        <div className="admin-banner" role="alert">
          <AlertTriangle size={16} />
          <span>{error}</span>
          <button className="button text-button" onClick={disconnect}>
            Sign in again
          </button>
        </div>
      ) : null}

      <div className="admin-deck-stats" data-testid="admin-deck-stats">
        <div>
          <span>Waiting</span>
          <strong className="mono">{queue ? counts.all : "—"}</strong>
        </div>
        {admin ? (
          <>
            <div>
              <span>Reserve health</span>
              <strong className="mono">{overview ? `${overview.reserve.healthPct}%` : "—"}</strong>
            </div>
            <div title="Unspent prepaid balance across every advertiser.">
              <span>Advertiser prepaid</span>
              <strong className="mono">{overview ? money(overview.funds.advertiserPrepaidMicro) : "—"}</strong>
            </div>
            <div>
              <span>Open payouts</span>
              <strong className="mono">{overview ? money(overview.liabilities.payoutsOpenMicro) : "—"}</strong>
            </div>
          </>
        ) : null}
        <div>
          <span>Decided this session</span>
          <strong className="mono">{decided}</strong>
        </div>
      </div>

      <div className="admin-live-toolbar">
        <div className="segmented-switch">
          {visibleTabs.map(([value, label]) => (
            <button
              key={value}
              className={tab === value ? "selected" : ""}
              onClick={() => {
                setTab(value);
                setIndex(0);
              }}
              data-testid={`admin-live-tab-${value}`}
            >
              {label}
              <span className="admin-tab-count mono">{queue ? counts[value] : "—"}</span>
            </button>
          ))}
        </div>
        <label className="admin-live-note">
          <span>Reviewer note</span>
          <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={tab === "funds" ? "Required to reject; the advertiser sees it" : "Optional, audited"} />
        </label>
      </div>

      {loading && !queue ? (
        <div className="admin-loading">
          <Loader2 size={18} className="spin" />
          Loading the live queue…
        </div>
      ) : null}

      {queue && !item ? (
        <div className="empty-state admin-empty" data-testid="admin-deck-empty">
          <ShieldCheck size={49} />
          <h2>All clear.</h2>
          <span>Nothing is waiting here. New requests appear as soon as they arrive.</span>
        </div>
      ) : null}

      {item && risk !== undefined ? (
        <div className="admin-layout admin-deck" data-testid="admin-deck">
          <section className="review-workspace">
            <div className="review-item-heading">
              <div>
                <span className="eyebrow">{EYEBROW[item.kind]}</span>
                <h2 data-testid="deck-title">{titleFor(item)}</h2>
              </div>
              <div className="review-nav">
                <span className="mono" data-testid="deck-position">
                  {position + 1} / {deck.length}
                </span>
                <button
                  className="icon-button"
                  title="Previous (←)"
                  aria-label="Previous item"
                  disabled={position === 0}
                  onClick={() => move(-1)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  className="icon-button"
                  title="Next (→)"
                  aria-label="Next item"
                  disabled={position >= deck.length - 1}
                  onClick={() => move(1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            <ItemPreview
              item={item}
              referenceDraft={referenceDraft}
              setReferenceDraft={setReferenceDraft}
              referenceInput={referenceInput}
              revealed={revealed && revealed.id === item.row.id ? revealed : null}
              secondsLeft={revealed ? Math.max(0, Math.ceil((revealed.expiresAt - now) / 1000)) : 0}
              revealing={busy === `merch:${item.row.id}:reveal`}
              onReveal={() => void reveal(item.row.id)}
              onHide={() => setRevealed(null)}
            />

            <div className="review-action-buttons">
              <button
                className="button danger"
                data-testid="deck-reject"
                disabled={!reject || Boolean(busy)}
                onClick={() => reject?.()}
              >
                {busyFor("reject") ? <Loader2 size={16} className="spin" /> : <X size={16} />}
                {item.kind === "payout" && item.row.status === "approved" ? "Not sent, refund" : "Reject"}
                <kbd>K</kbd>
              </button>
              {suspend ? (
                <button
                  className="button secondary"
                  data-testid="deck-suspend"
                  disabled={Boolean(busy)}
                  onClick={suspend}
                >
                  {busyFor("suspend") ? <Loader2 size={16} className="spin" /> : <PauseCircle size={16} />}
                  Suspend
                </button>
              ) : null}
              {primary ? (
                <button
                  className="button primary"
                  data-testid="deck-approve"
                  disabled={Boolean(busy)}
                  onClick={primary.run}
                >
                  {busyFor("primary") ? <Loader2 size={16} className="spin" /> : primary.icon}
                  {primary.label}
                  <kbd>J</kbd>
                </button>
              ) : null}
            </div>
          </section>

          <aside className="risk-panel">
            {risk ? (
              <>
                <div className="panel-header">
                  <h2>{risk.title}</h2>
                  <ShieldCheck size={16} className="muted" />
                </div>
                {risk.gauge !== null ? <Gauge value={risk.gauge} /> : null}
                <div className={`verdict-label ${risk.verdict.tone}`} data-testid="deck-verdict">
                  {risk.verdict.label}
                </div>
                {risk.bars.length ? (
                  <div className="risk-submeters">
                    {risk.bars.map((bar, i) => (
                      <div key={bar.label} title={bar.title}>
                        <div className="panel-header">
                          <h2>{bar.label}</h2>
                          <span className="mono" data-testid={`deck-signal-${i}`}>
                            {bar.display}
                          </span>
                        </div>
                        <Segments value={bar.value} id={`deck-meter-${i}`} color={bar.color} />
                      </div>
                    ))}
                  </div>
                ) : null}
                {risk.chips.length ? (
                  <div className="admin-reasons deck-chips">
                    {risk.chips.map((chip) => (
                      <span className="admin-reason mono" key={chip}>
                        {chip}
                      </span>
                    ))}
                  </div>
                ) : null}
                {risk.note ? <p className="deck-note">{risk.note}</p> : null}
              </>
            ) : (
              <SidePanel item={item} overview={overview} />
            )}
            {admin ? <ReservePanel overview={overview} /> : null}
          </aside>
        </div>
      ) : null}
      {admin ? <AdminMfaReset /> : null}
    </section>
  );
}

const EYEBROW: Record<DeckItem["kind"], string> = {
  fund: "ADVERTISER TOP-UP",
  payout: "USER PAYOUT",
  campaign: "PAID CREATIVE",
  variant: "A/B VARIANT",
  task: "SOCIAL TASK",
  insight: "READER INSIGHT",
  merch: "MERCH CLAIM",
};

const FUND_METHOD_LABEL: Record<string, string> = {
  bank_transfer: "Bank transfer",
  wire: "Wire",
  nepal_qr: "Nepal QR (eSewa / Khalti / Fonepay)",
  stripe: "Card (Stripe)",
  card: "Card (invoice)",
  other: "Other",
};

function titleFor(item: DeckItem): string {
  switch (item.kind) {
    case "fund":
      return `${money(item.row.amountMicro)} from ${item.row.companyName}`;
    case "payout":
      return `${money(item.row.amountMicro)} to ${item.row.email ?? "a member"}`;
    case "campaign":
      return item.row.name;
    case "variant":
      return `Variant ${item.row.label}`;
    case "task":
      return humanize(item.row.taskType);
    case "insight":
      return item.row.title;
    case "merch":
      return item.row.milestone;
  }
}

/** Gauge-backed views for scored items; funds and merch get a ledger side panel. */
function riskFor(item: DeckItem): RiskView | null {
  switch (item.kind) {
    case "campaign":
    case "variant":
    case "task":
      return moderationView(item.row, item.row.recommendation);
    case "insight":
      return moderationView(item.row, insightRecommendation(item.row));
    case "payout":
      return payoutView(item.row);
    case "fund":
    case "merch":
      return null;
  }
}

function ItemPreview({
  item,
  referenceDraft,
  setReferenceDraft,
  referenceInput,
  revealed,
  secondsLeft,
  revealing,
  onReveal,
  onHide,
}: {
  item: DeckItem;
  referenceDraft: string;
  setReferenceDraft: (value: string) => void;
  referenceInput: RefObject<HTMLInputElement | null>;
  revealed: { address: ShippingAddress } | null;
  secondsLeft: number;
  revealing: boolean;
  onReveal: () => void;
  onHide: () => void;
}) {
  switch (item.kind) {
    case "campaign":
    case "variant": {
      const row = item.row;
      return (
        <>
          <HostChat>
            <AdBox
              id="deck-ad"
              progress={100}
              creative={{
                headline: row.headline,
                description: row.bodyText,
                cta: row.ctaText,
                url: row.targetUrl,
                logo: row.logoDataUrl,
              }}
            />
          </HostChat>
          <div className="deck-meta mono">
            <span className={`admin-badge ${row.recommendation === "approve" ? "ok" : "flag"}`}>
              {row.recommendation === "approve" ? "Laya: approve" : "Laya: flag"}
            </span>
            <span>{row.logoDataUrl ? "Custom logo — check it by eye" : "No logo — monogram shown"}</span>
            <span className="deck-url">{row.targetUrl}</span>
          </div>
        </>
      );
    }
    case "insight": {
      const row = item.row;
      return (
        <>
          <HostChat>
            <InsightPill
              id="deck-insight"
              badge="Tip"
              title={row.title}
              body={row.introduction ?? row.content ?? ""}
              closeLabel="Preview only"
            />
          </HostChat>
          <div className="deck-meta mono">
            <span className={`admin-badge ${insightRecommendation(row) === "approve" ? "ok" : "flag"}`}>
              {insightRecommendation(row) === "approve" ? "Laya: approve" : "Laya: flag"}
            </span>
            <span>{humanize(row.editorialStatus)}</span>
            <span>
              {row.categoryId} · {row.sourceType}
            </span>
            {row.destinationUrl ? <span className="deck-url">{row.destinationUrl}</span> : null}
          </div>
        </>
      );
    }
    case "fund": {
      const row = item.row;
      const after = sumMicro(row.balanceMicro, row.amountMicro);
      return (
        <SheetHost
          icon={<Landmark size={18} />}
          name={row.companyName}
          tag={row.method === "nepal_qr" ? "QR MATCH" : "BANK MATCH"}
        >
          <div className="deck-amount mono" data-testid="deck-amount">
            {money(row.amountMicro)}
          </div>
          <div className="deck-reference">
            <span>Reference to match on the statement</span>
            <strong className="mono" data-testid="deck-fund-reference">
              {row.reference}
              <CopyButton value={row.reference} label="reference" data-testid="deck-fund-reference-copy" />
            </strong>
          </div>
          <div className="deck-facts">
            <Fact label="Method">{FUND_METHOD_LABEL[row.method] ?? humanize(row.method)}</Fact>
            {row.localAmountMinor ? (
              <Fact label="Asked to pay" mono>
                {localMoney(row.localAmountMinor, row.localCurrency ?? undefined)}
              </Fact>
            ) : null}
            <Fact label="For">{row.campaignName ?? "General top-up"}</Fact>
            {row.paidReportedAt ? <Fact label="Reported paid">{when(row.paidReportedAt)}</Fact> : null}
            {row.payerReference ? (
              <Fact label="Payer reference" mono>
                {row.payerReference}
                <CopyButton value={row.payerReference} label="payer reference" size={12} />
              </Fact>
            ) : null}
            <Fact label="Contact">{row.email}</Fact>
            <Fact label="Requested">{when(row.requestedAt)}</Fact>
          </div>
          <p
            className={`deck-fund-claim ${row.paidReportedAt ? "" : "warn"}`}
            data-testid="deck-fund-claim"
          >
            {row.paidReportedAt
              ? `The advertiser reported paying on ${when(row.paidReportedAt)}. That is a claim, not proof.`
              : "Not reported paid yet. The money may not have arrived."}
          </p>
          <ol className="deck-fund-checks" data-testid="deck-fund-checks">
            <li>
              Find a {row.method === "nepal_qr" ? "QR (eSewa / Khalti / Fonepay)" : "bank"} statement line of{" "}
              <strong className="mono">
                {row.localAmountMinor
                  ? localMoney(row.localAmountMinor, row.localCurrency ?? undefined)
                  : money(row.amountMicro)}
              </strong>
              .
            </li>
            <li>
              Its remarks or memo carry <strong className="mono">{row.reference}</strong>
              {row.payerReference ? (
                <>
                  , or its transaction id is <strong className="mono">{row.payerReference}</strong>
                </>
              ) : null}
              .
            </li>
            <li>Nobody else's request was already credited against that line.</li>
            <li>Copy the statement line's id into Receipt reference below.</li>
          </ol>
          <div className="deck-flow mono" data-testid="deck-balance-flow">
            <span>{money(row.balanceMicro)}</span>
            <ChevronRight size={14} />
            <strong>{after ? money(after) : "—"}</strong>
            <small>balance after credit</small>
          </div>
          <p className="deck-fund-decide" data-testid="deck-fund-decide">
            <strong>Credit</strong> adds {money(row.amountMicro)} to {row.companyName}'s balance; their campaigns can
            spend it at once. <strong>Reject</strong> credits nothing and shows the advertiser your Reviewer note as
            the reason. Card (Stripe) payments never appear here: Stripe's signed webhook credits them.
          </p>
          <label className="admin-field deck-input">
            <span>Receipt reference (required)</span>
            <input
              ref={referenceInput}
              value={referenceDraft}
              onChange={(event) => setReferenceDraft(event.target.value)}
              placeholder="Bank line or processor id the money arrived on"
              autoComplete="off"
              maxLength={120}
              data-testid="deck-receipt"
            />
          </label>
        </SheetHost>
      );
    }
    case "payout": {
      const row = item.row;
      return (
        <SheetHost icon={<BadgeDollarSign size={18} />} name={row.email ?? "Member"} tag={row.status.toUpperCase()}>
          <div className="deck-amount mono" data-testid="deck-amount">
            {money(row.amountMicro)}
          </div>
          <div className="deck-facts">
            <Fact label="Method">{row.method ? humanize(row.method) : "—"}</Fact>
            <Fact label="Destination" mono>
              {row.address ?? "—"}
              {row.address ? (
                <CopyButton value={row.address} label="destination" size={12} data-testid="deck-payout-destination-copy" />
              ) : null}
            </Fact>
            {row.localAmountMinor ? (
              <Fact label="Send in rupees" mono>
                {`≈ ${localMoney(row.localAmountMinor, row.localCurrency ?? undefined)}`}
              </Fact>
            ) : null}
            <Fact label="Status">{row.status}</Fact>
            <Fact label="Requested">{when(row.requestedAt)}</Fact>
          </div>
          {row.status === "approved" ? (
            <label className="admin-field deck-input">
              <span>Processor reference</span>
              <input
                ref={referenceInput}
                value={referenceDraft}
                onChange={(event) => setReferenceDraft(event.target.value)}
                placeholder="Transfer id from the payout processor"
                autoComplete="off"
                maxLength={120}
                data-testid="deck-processor-ref"
              />
            </label>
          ) : null}
        </SheetHost>
      );
    }
    case "task": {
      const row = item.row;
      return (
        <SheetHost icon={<Megaphone size={18} />} name={row.email ?? "Member"} tag="TASK PROOF">
          <div className="deck-amount mono">{money(row.rewardMicro)}</div>
          <div className="deck-facts">
            <Fact label="Task">{humanize(row.taskType)}</Fact>
            <Fact label="Post">
              <a href={row.postUrl} target="_blank" rel="noopener noreferrer nofollow" className="deck-url">
                {row.postUrl}
              </a>
            </Fact>
            <Fact label="Proof file" mono>
              {row.screenshotKey}
            </Fact>
            <Fact label="Submitted">{when(row.createdAt)}</Fact>
          </div>
          <p className="deck-note">
            Laya reads text only. Open the post and check the proof yourself before paying.
          </p>
        </SheetHost>
      );
    }
    case "merch": {
      const row = item.row;
      return (
        <SheetHost icon={<Gift size={18} />} name={row.email ?? "Member"} tag={row.claimStatus.toUpperCase()}>
          <div className="deck-facts">
            <Fact label="Reward">{row.rewardDescription ?? humanize(row.rewardType)}</Fact>
            <Fact label="Milestone" mono>
              {money(row.requiredEarningsMicro)} earned
            </Fact>
            <Fact label="Estimated cost" mono>
              {money(row.estimatedCostMicro)}
            </Fact>
            <Fact label="Claimed">{when(row.claimedAt)}</Fact>
          </div>
          <div className="deck-address" data-testid="merch-address">
            <div className="deck-address-head">
              <MapPin size={15} />
              <span>Ship to {row.shippingCountry ?? "—"}</span>
            </div>
            {!row.hasShippingAddress ? (
              <p className="deck-note">No address on file for this claim.</p>
            ) : revealed ? (
              <>
                <address className="deck-address-lines" data-testid="merch-address-lines">
                  <span>{revealed.address.name}</span>
                  <span>{revealed.address.line1}</span>
                  {revealed.address.line2 ? <span>{revealed.address.line2}</span> : null}
                  <span>
                    {revealed.address.city}
                    {revealed.address.region ? `, ${revealed.address.region}` : ""} {revealed.address.postalCode}
                  </span>
                  <span>{revealed.address.country}</span>
                  {revealed.address.phone ? <span className="mono">{revealed.address.phone}</span> : null}
                </address>
                <div className="deck-address-foot">
                  <span className="mono">Hides in {secondsLeft}s</span>
                  <button className="button text-button" onClick={onHide} data-testid="merch-hide">
                    <EyeOff size={14} />
                    Hide now
                  </button>
                </div>
              </>
            ) : (
              <div className="deck-address-sealed">
                <LockKeyhole size={16} />
                <span>
                  Encrypted at rest. Opening it is logged and it hides after {SHIPPING.REVEAL_SECONDS}s. It is
                  deleted once you mark the claim shipped or reject it.
                </span>
                <button
                  className="button secondary"
                  onClick={onReveal}
                  disabled={revealing}
                  data-testid="merch-reveal"
                >
                  {revealing ? <Loader2 size={14} className="spin" /> : <LockKeyhole size={14} />}
                  Reveal address
                </button>
              </div>
            )}
          </div>
        </SheetHost>
      );
    }
  }
}

/** Funds and merch have no score to gauge; show what the decision moves. */
function SidePanel({ item, overview }: { item: DeckItem; overview: Overview | null }) {
  if (item.kind === "fund") {
    return (
      <>
        <div className="panel-header">
          <h2>Ledger entry.</h2>
          <Landmark size={16} className="muted" />
        </div>
        <div className="deck-ledger mono" data-testid="deck-ledger">
          <div>
            <span>Debit</span>
            <strong>platform:cash</strong>
            <em>{money(item.row.amountMicro)}</em>
          </div>
          <div>
            <span>Credit</span>
            <strong>advertiser balance</strong>
            <em className="emerald">+{money(item.row.amountMicro)}</em>
          </div>
        </div>
        <p className="deck-note">
          {item.row.method === "nepal_qr"
              ? `Credit only once the rupee amount shows in the wallet or bank account with remarks ${item.row.reference}. The payer's transaction ID helps when the remarks are missing.`
              : `Credit only once the money shows on the statement with reference ${item.row.reference}.`}{" "}
          The campaign starts serving as soon as the balance covers its bid.
        </p>
      </>
    );
  }
  if (item.kind === "merch") {
    const headroom = Number(overview?.reserve.headroomMicro ?? 0);
    const cost = Number(item.row.estimatedCostMicro);
    const share = headroom > 0 ? Math.min(100, Math.round((cost / headroom) * 100)) : 100;
    return (
      <>
        <div className="panel-header">
          <h2>Claim cost.</h2>
          <Gift size={16} className="muted" />
        </div>
        <div className="reserve-values">
          <span className="mono">{money(item.row.estimatedCostMicro)}</span>
          <small>estimated, from the 45% pool</small>
        </div>
        <div className="risk-submeters">
          <div title="This claim's cost as a share of the reserve headroom.">
            <div className="panel-header">
              <h2>Share of headroom</h2>
              <span className="mono">{overview ? `${share}%` : "—"}</span>
            </div>
            <Segments value={share} id="deck-merch-share" color={share > 25 ? AMBER : EMERALD} />
          </div>
        </div>
        <p className="deck-note">
          Approve the claim, pack it, then mark it shipped. Shipping deletes the sealed address; only the
          country is kept.
        </p>
      </>
    );
  }
  return null;
}

function LedgerCheckValue({ check }: { check: Overview["ledgerCheck"] }) {
  if (!check) return <span title="The API checks the books a minute after it starts.">—</span>;
  const at = new Date(check.checkedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (check.balanced === null) {
    return (
      <span className="amber" data-testid="admin-ledger-check" title={`The check could not run (${check.error ?? "unknown"}).`}>
        Not run · {at}
      </span>
    );
  }
  if (!check.balanced) {
    return (
      <span
        className="amber"
        data-testid="admin-ledger-check"
        title="Hold payout settlement. Run pnpm db:check on the server for the unbalanced groups."
      >
        Unbalanced · {check.unbalancedGroupCount} groups
      </span>
    );
  }
  return (
    <span className="emerald" data-testid="admin-ledger-check" title="The whole ledger and every transaction sum to zero.">
      Balanced · {at}
    </span>
  );
}

function ModerationServiceValue({ status }: { status: Overview["moderationService"] }) {
  if (status === null) {
    return (
      <span className="amber" data-testid="admin-moderation-service" title="LAYA_ENABLED=false: every submission waits for an admin with no recommendation.">
        Off
      </span>
    );
  }
  if (!status) return <span>—</span>;
  if (status.down) {
    const since = status.failingSince
      ? new Date(status.failingSince).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : "";
    return (
      <span
        className="amber"
        data-testid="admin-moderation-service"
        title={`The last ${status.consecutiveFailures} calls failed (${status.lastFailure ?? "unknown"}). New submissions arrive flagged "Laya unavailable".`}
      >
        Unavailable{since ? ` · since ${since}` : ""}
      </span>
    );
  }
  if (!status.lastOkAt) {
    return (
      <span data-testid="admin-moderation-service" title="No classifier call on this API instance since it started.">
        No calls yet
      </span>
    );
  }
  return (
    <span className="emerald" data-testid="admin-moderation-service" title="The last classifier call on this API instance answered.">
      Answering
    </span>
  );
}

function ReservePanel({ overview }: { overview: Overview | null }) {
  const committed = overview
    ? sumMicro(overview.reserve.promoSpentMicro, overview.reserve.merchCommittedMicro)
    : "";
  return (
    <div className="reserve-pool" data-testid="reserve-health">
      <div className="panel-header">
        <h2>Reserve health.</h2>
        <span title="Platform revenue (the 45% share) against promotions paid and merch committed.">
          45% POOL
        </span>
      </div>
      <div className="reserve-values">
        <span className="mono">{overview ? money(overview.reserve.headroomMicro) : "—"}</span>
        <small>headroom / {committed ? money(committed) : "—"} committed</small>
      </div>
      <Segments value={overview?.reserve.healthPct ?? 0} id="reserve-health-meter" color="#22d3ee" />
      <div className="reserve-legend">
        <span>Revenue {overview ? money(overview.reserve.revenueMicro) : "—"}</span>
        <span>Promos + merch</span>
      </div>
      <div className="deck-ledger-grid">
        <Fact label="Cash received" mono>
          {overview ? money(overview.funds.cashReceivedMicro) : "—"}
        </Fact>
        <Fact label="Advertiser prepaid" mono>
          {overview ? money(overview.funds.advertiserPrepaidMicro) : "—"}
        </Fact>
        {overview && BigInt(overview.funds.advertiserOverdrawnMicro ?? "0") > 0n ? (
          <Fact label="Overdrawn advertisers" mono>
            <span
              className="amber"
              data-testid="admin-overdrawn"
              title="Spent more than they deposited, before prepaid funding was enforced. New views can no longer overdraw an account; credit a deposit or write it off."
            >
              {money(overview.funds.advertiserOverdrawnMicro ?? "0")} · {overview.funds.advertiserOverdrawnCount ?? 0}
            </span>
          </Fact>
        ) : null}
        <Fact label="Member balances" mono>
          {overview ? money(overview.liabilities.userAvailableMicro) : "—"}
        </Fact>
        <Fact label="Pending earnings" mono>
          {overview ? money(overview.liabilities.userPendingMicro) : "—"}
        </Fact>
        <Fact label="Open payouts" mono>
          {overview ? money(overview.liabilities.payoutsOpenMicro) : "—"}
        </Fact>
        <Fact label="Frozen payouts" mono>
          {overview ? money(overview.liabilities.payoutsFrozenMicro) : "—"}
        </Fact>
        <Fact label="Ledger check" mono>
          <LedgerCheckValue check={overview?.ledgerCheck} />
        </Fact>
        <Fact label="Laya" mono>
          <ModerationServiceValue status={overview ? overview.moderationService : undefined} />
        </Fact>
      </div>
    </div>
  );
}
