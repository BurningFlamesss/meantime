import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  Sticker,
  Zap,
  Shirt,
  Gift,
  Keyboard,
  LockKeyhole,
  ArrowUpRight,
  Check,
  Package,
  Truck,
  MapPin,
  Clock3,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { approxViewsForEarningsMicro, type PublicRewardsResponse, type ShippingAddress } from "@meantime/shared";
import { PageHeader } from "../components/PageHeader";
import { GuestNote } from "../components/GuestNote";
import { Segments } from "../components/Meters";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "../ui/sheet";
import { Protected } from "../Protected";
import { money, useStore, type MilestoneView } from "../store";
import { products } from "../content";
import { api, ApiError } from "../../lib/api";

/** One milestone as the page draws it, for guests and members alike. */
interface Milestone {
  id: string;
  name: string;
  /** Lifetime verified ad earnings that unlock it, micro-dollars. */
  requiredEarningsMicro: number;
  rewardType: "digital" | "physical";
  rewardDescription: string;
  status: "active" | "paused" | "retired";
  claimStatus: string | null;
}

/** Micro-dollars as a dollar string; truncated, like every balance. */
function usd(micro: number): string {
  return money(micro / 1000);
}

/**
 * What is still owed, rounded up to the cent. `usd` truncates, so an account
 * at $0.0011 reads "$0.00 earned"; truncating the remainder too would show
 * "$4.99 to go" beside a $5.00 goal.
 */
function remainingUsd(requiredMicro: number, earnedMicro: number): string {
  const left = Math.max(0, requiredMicro - earnedMicro);
  return usd(Math.ceil(left / 10_000) * 10_000);
}

/** Copy-only view estimate at the reference CPM; pay varies by campaign. */
function approxViews(micro: number): string {
  return `≈${approxViewsForEarningsMicro(micro).toLocaleString("en-US")} views`;
}

/** Ordered claim states the shipping stepper walks through. */
const CLAIM_STEPS = [
  [Package, "Requested", "requested"],
  [Truck, "Approved", "approved"],
  [MapPin, "Delivered", "fulfilled"],
] as const;

const OPEN_CLAIMS = new Set(["requested", "approved", "fulfilled"]);

/** Stop positions follow the original road; the pattern repeats for longer journeys. */
const STOP_X = [40.8, 70, 30, 67, 40];
const STOP_GAP = 180;
/** The road starts at $0 above the first stop, so progress toward it shows too. */
const START_Y = 22;
const FIRST_TOP = 128;
const NODE_HALF = 38;

function iconFor(name: string): LucideIcon {
  if (/sticker/i.test(name)) return Sticker;
  if (/shirt|tee/i.test(name)) return Shirt;
  if (/desk|keycap|mat/i.test(name)) return Keyboard;
  return Gift;
}

function imageFor(name: string): string | null {
  if (/sticker/i.test(name)) return products.stickers;
  if (/shirt|tee/i.test(name)) return products.tee;
  if (/hoodie/i.test(name)) return products.hoodie;
  if (/desk|keycap|mat/i.test(name)) return products.desk;
  return null;
}

function claimLabel(status: string | null): string | null {
  switch (status) {
    case "requested":
      return "Claim requested";
    case "approved":
      return "Approved · shipping";
    case "fulfilled":
      return "Delivered";
    case "rejected":
      return "Not approved";
    case "cancelled":
      return "Cancelled";
    default:
      return null;
  }
}

type AddressKey = "name" | "line1" | "line2" | "city" | "region" | "postalCode" | "country" | "phone";
type AddressForm = Record<AddressKey, string>;

const EMPTY_ADDRESS: AddressForm = {
  name: "",
  line1: "",
  line2: "",
  city: "",
  region: "",
  postalCode: "",
  country: "",
  phone: "",
};

interface ShippingField {
  key: AddressKey;
  label: string;
  autoComplete: string;
  min: number;
  max: number;
  optional?: boolean;
}

/** Rows of the claim form; limits mirror `shippingAddressSchema`. */
const SHIPPING_FIELDS: ShippingField[][] = [
  [{ key: "name", label: "Full name", autoComplete: "name", min: 2, max: 120 }],
  [{ key: "line1", label: "Street address", autoComplete: "address-line1", min: 3, max: 160 }],
  [{ key: "line2", label: "Apartment, suite", autoComplete: "address-line2", min: 1, max: 160, optional: true }],
  [
    { key: "city", label: "City", autoComplete: "address-level2", min: 2, max: 80 },
    { key: "region", label: "State / region", autoComplete: "address-level1", min: 1, max: 80, optional: true },
  ],
  [
    { key: "postalCode", label: "Postal code", autoComplete: "postal-code", min: 2, max: 20 },
    { key: "country", label: "Country", autoComplete: "country-name", min: 2, max: 80 },
  ],
  [{ key: "phone", label: "Phone for the courier", autoComplete: "tel", min: 6, max: 24, optional: true }],
];

function shippingPayload(form: AddressForm): ShippingAddress {
  const optional = (value: string) => value.trim() || undefined;
  return {
    name: form.name.trim(),
    line1: form.line1.trim(),
    line2: optional(form.line2),
    city: form.city.trim(),
    region: optional(form.region),
    postalCode: form.postalCode.trim(),
    country: form.country.trim(),
    phone: optional(form.phone),
  };
}

function claimErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.body.includes("not_eligible")) return "You need more verified earnings for this reward.";
    if (err.body.includes("already_claimed")) return "You have already claimed this reward.";
    if (err.body.includes("reward_unavailable")) return "Claims for this reward are not open yet.";
    if (err.body.includes("shipping_required") || err.status === 400) return "Check the shipping details and try again.";
    if (err.status === 429) return "Too many attempts. Try again later.";
    if (err.body.includes("shipping_unavailable")) return "Shipped rewards are paused for a moment. Please try again later.";
  }
  return "We couldn't send your claim. Please try again.";
}

/** Reward path is public: guests see the real milestones, members also see progress and claim. */
export function RewardsPage() {
  const { loading, signedIn } = useStore();
  if (loading) {
    return (
      <div className="loading-screen" data-testid="loading-screen">
        <span className="loading-mark" />
        <p>Loading rewards…</p>
      </div>
    );
  }
  if (signedIn) {
    return (
      <Protected>
        <MemberRewards />
      </Protected>
    );
  }
  return <GuestRewards />;
}

function MemberRewards() {
  const { state, refresh } = useStore();
  if (!state) return null;
  const milestones = state.rewards.milestones
    .filter((m) => m.status !== "retired" || m.claimStatus !== null)
    .map((m: MilestoneView): Milestone => ({ ...m }));
  return (
    <RewardsView
      milestones={milestones}
      earned={state.rewards.earnedMicro}
      status="ready"
      onClaimed={() => void refresh()}
    />
  );
}

function GuestRewards() {
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const load = useCallback(() => {
    setStatus("loading");
    api<PublicRewardsResponse>("/public/rewards")
      .then((res) => {
        setMilestones(res.milestones.map((m) => ({ ...m, claimStatus: null })));
        setStatus("ready");
      })
      .catch(() => setStatus("error"));
  }, []);
  useEffect(load, [load]);
  return <RewardsView milestones={milestones} earned={null} status={status} onRetry={load} />;
}

interface RewardsViewProps {
  milestones: Milestone[];
  /** Lifetime verified ad earnings (micro-dollars) for a member; null for a guest. */
  earned: number | null;
  status: "loading" | "error" | "ready";
  onRetry?: () => void;
  onClaimed?: () => void;
}

function RewardsView({ milestones: given, earned, status, onRetry, onClaimed }: RewardsViewProps) {
  // The path fills in order of threshold, whatever order the list arrives in.
  const milestones = [...given].sort((a, b) => a.requiredEarningsMicro - b.requiredEarningsMicro);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = milestones.find((m) => m.id === selectedId) ?? null;
  const member = earned !== null;
  const count = earned ?? 0;
  const next = milestones.find((m) => count < m.requiredEarningsMicro) ?? milestones[milestones.length - 1] ?? null;

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="FREE GIFTS. UNLOCKED BY WHAT YOU EARN."
        title={member ? "Your gifts, on the way." : "Earn as you wait. Gifts on us."}
        description="These are gifts, not purchases. When your lifetime earnings reach a milestone, the gift is yours to claim. Nothing comes out of your balance."
      >
        {member && (
          <div className="views-counter" data-testid="reward-total-views">
            <Zap size={16} />
            <span className="mono">{usd(count)}</span>
            <small>lifetime earnings</small>
          </div>
        )}
      </PageHeader>

      {!member && (
        <GuestNote testId="rewards-guest-note">
          <strong>Every gift here is free.</strong> Each one unlocks when your lifetime earnings from verified ads reach
          its milestone. Claiming never spends your balance: you keep every cent you earned. View counts are estimates,
          since pay per view depends on each advertiser's bid. Sign in to track your progress and claim.
        </GuestNote>
      )}

      {status === "loading" && (
        <div className="empty-state" data-testid="rewards-loading">
          <span className="mono">—</span>
          <span>Loading milestones…</span>
        </div>
      )}
      {status === "error" && (
        <div className="empty-state" role="alert" data-testid="rewards-error">
          <span>We couldn't load the reward milestones.</span>
          {onRetry && (
            <button className="button secondary" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      )}
      {status === "ready" && milestones.length === 0 && (
        <div className="empty-state" data-testid="rewards-empty">
          <Gift size={30} />
          <span>Reward milestones are on their way. What you earn from verified views now still counts.</span>
        </div>
      )}

      {status === "ready" && milestones.length > 0 && (
        <div className="rewards-layout physical-rewards">
          <Journey milestones={milestones} earned={earned} onSelect={setSelectedId} />
          {next && <Showcase milestone={next} earned={earned} onOpen={() => setSelectedId(next.id)} />}
        </div>
      )}

      <Sheet open={!!selected} onOpenChange={(v) => !v && setSelectedId(null)}>
        <SheetContent className="reward-sheet" data-testid="reward-drawer">
          {selected && (
            <RewardDetail
              key={selected.id}
              milestone={selected}
              earned={earned}
              onClaimed={() => {
                onClaimed?.();
              }}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** A point on the road: x is a percentage of the journey's width, y is pixels. */
interface Point {
  x: number;
  y: number;
}

/** One cubic piece of the road, from one stop's centre to the next. */
interface Segment {
  from: Point;
  c1: Point;
  c2: Point;
  to: Point;
}

/** Smooth S-bends: each piece leaves and arrives vertically, as the road always has. */
function segmentsThrough(points: Point[]): Segment[] {
  const out: Segment[] = [];
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1];
    const to = points[i];
    if (!from || !to) continue;
    const mid = (to.y - from.y) / 2;
    out.push({ from, c1: { x: from.x, y: from.y + mid }, c2: { x: to.x, y: to.y - mid }, to });
  }
  return out;
}

function pathD(segments: Segment[]): string {
  const first = segments[0];
  if (!first) return "";
  return (
    `M${first.from.x} ${first.from.y}` +
    segments.map((s) => ` C${s.c1.x} ${s.c1.y} ${s.c2.x} ${s.c2.y} ${s.to.x} ${s.to.y}`).join("")
  );
}

function lerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** De Casteljau: the piece of a cubic from its start to parameter u, same shape as the original. */
function splitSegment(s: Segment, u: number): Segment {
  const p01 = lerp(s.from, s.c1, u);
  const p12 = lerp(s.c1, s.c2, u);
  const p23 = lerp(s.c2, s.to, u);
  const p012 = lerp(p01, p12, u);
  const p123 = lerp(p12, p23, u);
  return { from: s.from, c1: p01, c2: p012, to: lerp(p012, p123, u) };
}

const ARC_SAMPLES = 48;

/**
 * The bezier parameter at a fraction of the piece's drawn length. Bezier
 * parameters bunch up on the bends, so a fill split at u = fraction would
 * run ahead or behind; this measures on screen (x scaled by the real width).
 */
function paramAtLength(s: Segment, fraction: number, width: number): number {
  if (fraction <= 0) return 0;
  if (fraction >= 1) return 1;
  const scale = width / 100;
  const lengths = [0];
  let prev = s.from;
  let total = 0;
  for (let i = 1; i <= ARC_SAMPLES; i++) {
    const p = splitSegment(s, i / ARC_SAMPLES).to;
    total += Math.hypot((p.x - prev.x) * scale, p.y - prev.y);
    lengths.push(total);
    prev = p;
  }
  const target = fraction * total;
  for (let i = 1; i <= ARC_SAMPLES; i++) {
    const l1 = lengths[i] ?? total;
    if (l1 < target) continue;
    const l0 = lengths[i - 1] ?? 0;
    return (i - 1 + (l1 > l0 ? (target - l0) / (l1 - l0) : 0)) / ARC_SAMPLES;
  }
  return 1;
}

/**
 * Where lifetime earnings sit on the road, as "segment index + fraction".
 * Thresholds start at $0 (the start of the road) and then follow the
 * milestones, so the fill between two stops is proportional to the dollars
 * between them.
 */
function roadPosition(thresholds: number[], earned: number): number {
  const last = thresholds.length - 1;
  for (let k = 0; k < last; k++) {
    const lo = thresholds[k] ?? 0;
    const hi = thresholds[k + 1] ?? lo;
    if (earned < hi) return k + (hi > lo ? Math.max(0, (earned - lo) / (hi - lo)) : 1);
  }
  return Math.max(0, last);
}

const FILL_MS = 1400;

/** Eases from the last shown value to `target`; jumps straight there when motion is reduced. */
function useEasedValue(target: number): number {
  const [value, setValue] = useState(0);
  const shown = useRef(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      shown.current = target;
      setValue(target);
      return;
    }
    const from = shown.current;
    const startedAt = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - startedAt) / FILL_MS);
      const next = from + (target - from) * (1 - (1 - p) ** 3);
      shown.current = next;
      setValue(next);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

/** The journey's rendered width, for measuring arc length on screen. */
function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth || fallback);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width || fallback);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [fallback]);
  return [ref, width] as const;
}

function Journey({
  milestones,
  earned,
  onSelect,
}: {
  milestones: Milestone[];
  earned: number | null;
  onSelect: (id: string) => void;
}) {
  const member = earned !== null;
  const count = earned ?? 0;
  const [journeyRef, width] = useWidth<HTMLDivElement>(560);
  const stops = milestones.map((_, i) => ({
    x: STOP_X[i % STOP_X.length] ?? 50,
    top: FIRST_TOP + i * STOP_GAP,
  }));
  const start: Point = { x: stops[0]?.x ?? 50, y: START_Y };
  const segments = segmentsThrough([start, ...stops.map((p) => ({ x: p.x, y: p.top + NODE_HALF }))]);
  const height = (stops[stops.length - 1]?.top ?? 0) + 150;
  const currentIndex = member ? milestones.findIndex((m) => count < m.requiredEarningsMicro) : -1;

  // Guests and loading states get no fill and no marker: nothing here is invented.
  const target = member ? roadPosition([0, ...milestones.map((m) => m.requiredEarningsMicro)], count) : 0;
  const position = useEasedValue(target);
  const whole = Math.min(segments.length - 1, Math.floor(position));
  const piece = segments[whole];
  const u = piece ? paramAtLength(piece, Math.min(1, position - whole), width) : 0;
  const filled = piece && position > 0 ? [...segments.slice(0, whole), splitSegment(piece, u)] : [];
  const here = piece ? splitSegment(piece, u).to : start;

  // The marker's tag sits away from the label of the stop it is nearest, so they never collide.
  const settled = Math.min(segments.length - 1, Math.floor(target));
  const nearestStop = Math.max(0, target - settled < 0.5 ? settled - 1 : settled);
  const tagSide = nearestStop % 2 === 1 ? "right" : "left";

  return (
    <div className="journey" ref={journeyRef} style={{ minHeight: height }} data-testid="reward-journey">
      <svg
        className="journey-road"
        viewBox={`0 0 100 ${height}`}
        preserveAspectRatio="none"
        style={{ height }}
        aria-hidden="true"
      >
        <g className="road-base">
          <path d={pathD(segments)} stroke="var(--road)" strokeWidth="16" fill="none" vectorEffect="non-scaling-stroke" />
          <path
            d={pathD(segments)}
            stroke="var(--road-edge)"
            strokeWidth="2"
            strokeDasharray="4 9"
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
        </g>
        {filled.length > 0 && (
          <g data-testid="reward-path-fill">
            <path
              d={pathD(filled)}
              stroke="var(--emerald)"
              strokeOpacity="0.16"
              strokeWidth="16"
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
            {/* Same start, same shape, same dash: the green dots land exactly on the grey ones. */}
            <path
              d={pathD(filled)}
              stroke="var(--emerald)"
              strokeWidth="2.5"
              strokeDasharray="4 9"
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )}
      </svg>
      <div className="journey-start" style={{ left: `${start.x}%`, top: start.y }} aria-hidden="true">
        <i />
        <span>Start</span>
      </div>
      {member && (
        <div
          className={`journey-you tag-${tagSide}`}
          style={{ left: `${here.x}%`, top: here.y }}
          data-testid="current-reward-label"
        >
          <i />
          <span>
            <b className="mono">{usd(count)}</b>
            You're here
          </span>
        </div>
      )}
      <ol className="journey-stops">
        {milestones.map((m, i) => {
          const unlocked = member && count >= m.requiredEarningsMicro;
          const current = i === currentIndex;
          const claimed = m.claimStatus !== null && OPEN_CLAIMS.has(m.claimStatus);
          const Icon = iconFor(m.name);
          const stop = stops[i];
          const side = i % 2 === 1 ? "label-left" : "";
          const claim = claimLabel(m.claimStatus);
          return (
            <li
              className={`journey-stop ${side} ${unlocked ? "unlocked" : ""} ${current ? "current" : ""}`}
              key={m.id}
              style={{ left: `${stop?.x ?? 50}%`, top: stop?.top ?? 0 }}
            >
              <button
                title={`${m.name} · free gift, unlocks at ${usd(m.requiredEarningsMicro)} earned (${approxViews(m.requiredEarningsMicro)})`}
                className="journey-node"
                onClick={() => onSelect(m.id)}
                data-testid={`reward-node-${i}`}
              >
                <Icon size={29} strokeWidth={1.5} />
                {claimed ? (
                  <span className="node-check">
                    <Check size={12} />
                  </span>
                ) : !unlocked && !current ? (
                  <span className="node-lock">
                    <LockKeyhole size={11} />
                  </span>
                ) : null}
              </button>
              <div className="journey-node-label">
                <span className="eyebrow">GIFT {String(i + 1).padStart(2, "0")}</span>
                <h2>{m.name}</h2>
                <span className="mono node-goal">Unlocks at {usd(m.requiredEarningsMicro)} earned</span>
                {m.status === "paused" ? (
                  <span className="node-state muted">Coming soon</span>
                ) : claim ? (
                  <span className="node-state">{claim}</span>
                ) : unlocked ? (
                  <span className="node-state">
                    Unlocked · claim your gift
                    <ArrowUpRight size={10} />
                  </span>
                ) : current ? (
                  <span className="node-state node-to-go mono" data-testid="reward-to-go">
                    {remainingUsd(m.requiredEarningsMicro, count)} to go
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Showcase({ milestone, earned, onOpen }: { milestone: Milestone; earned: number | null; onOpen: () => void }) {
  const image = imageFor(milestone.name);
  const count = earned ?? 0;
  const pct = Math.min(100, (count / Math.max(1, milestone.requiredEarningsMicro)) * 100);
  // Every gift reached: the showcase keeps the last one, so say it is unlocked
  // rather than "$0.00 to go".
  const reached = earned !== null && count >= milestone.requiredEarningsMicro;
  return (
    <aside className="rewards-showcase">
      <div className="eyebrow">
        {earned === null ? "YOUR FIRST FREE GIFT" : reached ? "UNLOCKED FREE GIFT" : "YOUR NEXT FREE GIFT"}
      </div>
      {image && (
        <div className="showcase-photo">
          <img src={image} alt={milestone.name} data-testid="reward-featured-image" />
        </div>
      )}
      <div className="showcase-caption">
        {milestone.status === "paused" && <span className="eyebrow">COMING SOON</span>}
        <h2>{milestone.name}</h2>
        <span>{milestone.rewardDescription}</span>
      </div>
      {earned !== null ? (
        <>
          <div className="showcase-progress">
            <span className="mono" data-testid="next-reward-progress">
              {usd(count)}
              <small>
                {reached
                  ? ` EARNED · UNLOCKED AT ${usd(milestone.requiredEarningsMicro)}`
                  : ` OF ${usd(milestone.requiredEarningsMicro)} TO UNLOCK`}
              </small>
            </span>
            {reached ? (
              <span className="emerald mono">Unlocked</span>
            ) : (
              <span className="emerald mono" title={approxViews(Math.max(0, milestone.requiredEarningsMicro - count))}>
                {remainingUsd(milestone.requiredEarningsMicro, count)} to go
              </span>
            )}
          </div>
          <Segments value={pct} id="next-reward-meter" />
        </>
      ) : (
        <div className="showcase-progress">
          <span className="mono">
            <small>UNLOCKS AT </small>
            {usd(milestone.requiredEarningsMicro)}
            <small> EARNED · {approxViews(milestone.requiredEarningsMicro).toUpperCase()}</small>
          </span>
        </div>
      )}
      <button className="button secondary" data-testid="reward-preview-button" onClick={onOpen}>
        Take a closer look
        <ArrowUpRight size={14} />
      </button>
    </aside>
  );
}

function RewardDetail({
  milestone: m,
  earned,
  onClaimed,
}: {
  milestone: Milestone;
  earned: number | null;
  onClaimed: () => void;
}) {
  const [address, setAddress] = useState<AddressForm>(EMPTY_ADDRESS);
  const [shipping, setShipping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const image = imageFor(m.name);
  const count = earned ?? 0;
  const unlocked = earned !== null && count >= m.requiredEarningsMicro;
  const claimOpen = m.claimStatus !== null && OPEN_CLAIMS.has(m.claimStatus);
  const step = CLAIM_STEPS.findIndex(([, , status]) => status === m.claimStatus) + 1;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/me/rewards/${m.id}/claim`, {
        method: "POST",
        json: m.rewardType === "physical" ? { shipping: shippingPayload(address) } : {},
      });
      toast.success("Claim sent. We'll review it and email you when it ships.");
      setShipping(false);
      // Nothing keeps the address client-side once the claim is in.
      setAddress(EMPTY_ADDRESS);
      onClaimed();
    } catch (err) {
      setError(claimErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="eyebrow" data-testid="reward-drawer-milestone">
        FREE GIFT · UNLOCKS AT {usd(m.requiredEarningsMicro)} EARNED ·{" "}
        {m.rewardType === "physical" ? "SHIPPED" : "DIGITAL"}
      </div>
      <SheetTitle data-testid="reward-drawer-title">{m.name}</SheetTitle>
      <SheetDescription data-testid="reward-description">{m.rewardDescription}</SheetDescription>
      {image && <img src={image} alt={m.name} className="reward-product-image" data-testid="reward-product-image" />}

      {claimOpen && (
        <div className="shipping-stepper" data-testid="shipping-stepper">
          {CLAIM_STEPS.map(([Icon, label], i) => (
            <div key={label} className={step > i ? "complete" : ""}>
              <span>
                <Icon size={18} />
              </span>
              <small>{label}</small>
            </div>
          ))}
        </div>
      )}

      {shipping && (
        <form className="auth-fields reward-shipping-form" onSubmit={submit} aria-busy={busy}>
          <p className="reward-shipping-privacy" data-testid="reward-shipping-privacy">
            <LockKeyhole size={13} />
            Encrypted as soon as it reaches us, opened only by the person packing your parcel, and deleted once it
            ships.
          </p>
          {SHIPPING_FIELDS.map((row) => (
            <div className={row.length > 1 ? "reward-shipping-row" : undefined} key={row.map((f) => f.key).join("-")}>
              {row.map((field) => (
                <div className="auth-field" key={field.key}>
                  <label className="auth-label" htmlFor={`ship-${field.key}`}>
                    {field.label}
                    {field.optional ? <span className="auth-optional"> (optional)</span> : null}
                  </label>
                  <input
                    id={`ship-${field.key}`}
                    className="auth-input"
                    required={!field.optional}
                    minLength={field.optional ? undefined : field.min}
                    maxLength={field.max}
                    autoComplete={field.autoComplete}
                    inputMode={field.key === "phone" ? "tel" : undefined}
                    value={address[field.key]}
                    onChange={(e) => setAddress({ ...address, [field.key]: e.target.value })}
                    data-testid={`ship-${field.key}`}
                  />
                </div>
              ))}
            </div>
          ))}
          <button type="submit" className="button primary" disabled={busy} data-testid="reward-submit-claim">
            {busy ? "Sending…" : "Send claim"}
            <ArrowUpRight size={15} />
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="auth-error" data-testid="reward-claim-error">
          {error}
        </p>
      )}

      {!shipping && (
        <div className="reward-drawer-action">
          {earned === null ? (
            <Link to="/sign-in" className="button primary" data-testid="reward-signin-button">
              Sign in to track progress
              <ArrowUpRight size={15} />
            </Link>
          ) : m.claimStatus === "fulfilled" ? (
            <div className="boost-active emerald" data-testid="reward-delivered">
              <Check size={18} />
              Delivered
            </div>
          ) : claimOpen ? (
            <button className="button secondary" disabled data-testid="reward-claim-pending">
              <Clock3 size={14} />
              {claimLabel(m.claimStatus)}
            </button>
          ) : m.status !== "active" ? (
            <button className="button secondary" disabled data-testid="reward-paused-button">
              <Clock3 size={14} />
              Claims open soon
            </button>
          ) : !unlocked ? (
            <button className="button secondary" disabled data-testid="reward-locked-button">
              <LockKeyhole size={14} />
              {remainingUsd(m.requiredEarningsMicro, count)} more to unlock
            </button>
          ) : (
            <button
              className="button primary"
              disabled={busy}
              data-testid="reward-claim-button"
              onClick={() => (m.rewardType === "physical" ? setShipping(true) : void submit())}
            >
              {busy ? "Claiming…" : m.claimStatus === "rejected" ? "Claim your gift again" : "Claim your gift"}
              <ArrowUpRight size={15} />
            </button>
          )}
          <span data-testid="reward-shipping-notice">
            {m.rewardType === "physical"
              ? "Nothing is deducted from your balance. Every claim is reviewed before it ships, and your address is used only for this delivery."
              : "Nothing is deducted from your balance. Every claim is reviewed before it is granted."}
          </span>
        </div>
      )}
    </>
  );
}
