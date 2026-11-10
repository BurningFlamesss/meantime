import { useState, useEffect, useCallback, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  X,
  ShieldCheck,
  BrainCircuit,
  BookOpen,
  CheckCheck,
  FlaskConical,
} from "lucide-react";
import { toast as toaster } from "sonner";
import { PageHeader } from "../components/PageHeader";
import { AdBox } from "../components/AdBox";
import { Gauge, Segments } from "../components/Meters";
import { useStore } from "../store";

interface ReviewItem {
  id: string;
  kind: "ad" | "insight";
  brand: string;
  headline: string;
  description: string;
  cta: string;
  risk: number;
  fraud: number;
  copy: number;
  url_safety: number;
}

/**
 * The reference UI's sample queue. Production moderation runs on the API
 * behind an operator key, so this console keeps its decisions local and is
 * labelled as simulated risk scoring.
 */
const SEED_REVIEWS: ReviewItem[] = [
  {
    id: "seed-1",
    kind: "ad",
    brand: "Linear",
    headline: "Build things that move you forward.",
    description: "The issue tracker built for teams that ship.",
    cta: "Try Linear",
    risk: 28,
    fraud: 12,
    copy: 38,
    url_safety: 99,
  },
  {
    id: "seed-2",
    kind: "insight",
    brand: "PlanetScale",
    headline: "Indexes are a trade, not a free lunch.",
    description:
      "Every index speeds up selected reads and adds work to writes. Measure your query patterns before adding one.",
    cta: "Read insight",
    risk: 16,
    fraud: 7,
    copy: 14,
    url_safety: 99,
  },
  {
    id: "seed-3",
    kind: "ad",
    brand: "CloudStack",
    headline: "Your next deployment, minus the friction.",
    description: "From a pull request to production in seconds.",
    cta: "Explore",
    risk: 54,
    fraud: 32,
    copy: 66,
    url_safety: 92,
  },
  {
    id: "seed-4",
    kind: "ad",
    brand: "QuickYield",
    headline: "Guaranteed returns. Zero risk.",
    description: "Double your balance with our secret trading engine.",
    cta: "Join now",
    risk: 94,
    fraud: 96,
    copy: 98,
    url_safety: 22,
  },
];

export function AdminPage() {
  const { state } = useStore();
  const [index, setIndex] = useState(0);
  const [filter, setFilter] = useState<string>("all");
  const [reviewed, setReviewed] = useState<string[]>([]);
  const [dismissed, setDismissed] = useState(false);

  // Unreviewed insight submissions join the sample queue.
  const pending = (state?.submissions ?? [])
    .filter((s) => s.status === "draft" || s.status === "needs_review")
    .map<ReviewItem>((s) => ({
      id: `submission-${s.id}`,
      kind: "insight",
      brand: "Your brand",
      headline: s.title,
      description: s.topic,
      cta: "Read insight",
      risk: 18,
      fraud: 8,
      copy: 12,
      url_safety: 99,
    }));

  const queue = [...SEED_REVIEWS, ...pending]
    .filter((r) => !reviewed.includes(r.id))
    .filter((r) => filter === "all" || r.kind === filter);
  const item = queue[Math.min(index, queue.length - 1)];

  const decide = useCallback(
    (decision: "approved" | "rejected") => {
      if (!item) return;
      if (decision === "approved" && item.risk >= 85) {
        toaster.error("High-risk creative cannot be approved.");
        return;
      }
      setReviewed((ids) => [...ids, item.id]);
      toaster.success(
        decision === "approved" ? "Approved. On to the next." : "Rejected. On to the next.",
      );
      setIndex((i) => Math.max(0, Math.min(i, queue.length - 2)));
      setDismissed(false);
    },
    [item, queue.length],
  );

  const move = useCallback(
    (d: number) => {
      setIndex((i) => Math.max(0, Math.min(queue.length - 1, i + d)));
      setDismissed(false);
    },
    [queue.length],
  );

  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target as HTMLElement).isContentEditable ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return;
      if (e.key.toLowerCase() === "j") {
        e.preventDefault();
        decide("approved");
      }
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        decide("rejected");
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        move(1);
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        move(-1);
      }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [decide, move]);

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="ADMIN / DECISION CONSOLE"
        title="Keep the signal clean."
      >
        <span className="sample-label" data-testid="admin-simulation">
          <FlaskConical size={12} />
          Simulated risk scoring
        </span>
        <span className="queue-count mono" data-testid="review-queue-count">
          {queue.length}
          <small>in queue</small>
        </span>
      </PageHeader>

      <div className="admin-toolbar">
        <div className="segmented-switch">
          {([
            ["all", "All items"],
            ["ad", "Ads"],
            ["insight", "Insights"],
          ] as const).map(([v, l]) => (
            <button
              key={v}
              className={filter === v ? "selected" : ""}
              onClick={() => {
                setFilter(v);
                setIndex(0);
                setDismissed(false);
              }}
              data-testid={`review-filter-${v}`}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="admin-history" data-testid="review-history-count">
          <CheckCheck size={15} />
          {reviewed.length} reviewed
        </div>
      </div>

      {!item ? (
        <div className="empty-state admin-empty" data-testid="review-empty">
          <ShieldCheck size={49} />
          <h2>All clear.</h2>
          <span>A little less noise in the world.</span>
        </div>
      ) : (
        <div className="admin-layout">
          <section className="review-workspace">
            <div className="review-item-heading">
              <div>
                <span className="eyebrow">
                  {item.kind === "ad" ? "PAID CREATIVE" : "ORGANIC INSIGHT"}
                </span>
                <h2 data-testid="review-brand">{item.brand}</h2>
              </div>
              <div className="review-nav">
                <span className="mono" data-testid="review-position">
                  {Math.min(index + 1, queue.length)} / {queue.length}
                </span>
                <button
                  className="icon-button"
                  data-testid="previous-review"
                  title="Previous (←)"
                  disabled={index === 0}
                  onClick={() => move(-1)}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  className="icon-button"
                  data-testid="next-review"
                  title="Next (→)"
                  disabled={index >= queue.length - 1}
                  onClick={() => move(1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>

            <div className="review-chat">
              <div className="review-chat-host">
                <BrainCircuit size={18} />
                ChatGPT <span>HOST PREVIEW</span>
              </div>
              <div className="host-chat">
                <div className="host-prompt">Help me build something extraordinary.</div>
                <div className="host-answer">
                  <BrainCircuit size={19} />
                  <div>
                    <span>ChatGPT</span>
                    <div className="skeleton-lines">
                      <i />
                      <i />
                      <i />
                    </div>
                  </div>
                </div>
              </div>

              <div className="review-ad-preview">
                {dismissed ? (
                  <button
                    className="button secondary"
                    data-testid="review-restore"
                    onClick={() => setDismissed(false)}
                  >
                    Restore preview
                  </button>
                ) : item.kind === "ad" ? (
                  <AdBox
                    id="review-ad"
                    creative={item}
                    progress={100}
                    onClose={() => setDismissed(true)}
                    onCta={() => toaster.info("Sample destination preview")}
                  />
                ) : (
                  <article className="review-insight" data-testid="review-insight">
                    <BookOpen size={19} />
                    <h3>{item.headline}</h3>
                    <p>{item.description}</p>
                  </article>
                )}
              </div>
            </div>

            <div className="review-action-buttons">
              <button
                className="button danger"
                data-testid="reject-review-button"
                onClick={() => decide("rejected")}
              >
                <X size={16} />
                Reject
                <kbd>K</kbd>
              </button>
              <button
                className="button primary"
                data-testid="approve-review-button"
                disabled={item.risk >= 85}
                onClick={() => decide("approved")}
              >
                <Check size={16} />
                Approve
                <kbd>J</kbd>
              </button>
            </div>
          </section>

          <aside className="risk-panel">
            <div className="panel-header">
              <h2>Laya verdict.</h2>
              <ShieldCheck size={16} className="muted" />
            </div>
            <Gauge value={item.risk} />
            <div
              className={`verdict-label ${
                item.risk >= 85
                  ? "red"
                  : item.risk >= 40
                  ? "amber"
                  : "emerald"
              }`}
              data-testid="laya-verdict"
            >
              {item.risk >= 85
                ? "Auto-reject zone"
                : item.risk >= 40
                ? "Review closely"
                : "Low-risk signal"}
            </div>

            <div className="risk-submeters">
              {([
                ["Fraud risk", item.fraud, "Behavioral and identity anomaly rules — simulated."],
                ["Deceptive copy", item.copy, "Unsupported claims and misleading language rules — simulated."],
                ["URL safety", item.url_safety, "Destination safety assessment — simulated; not a live URL scan."],
              ] as [string, number, string][]).map(([label, val, title], i) => (
                <div key={label} title={title}>
                  <div className="panel-header">
                    <h2>{label}</h2>
                    <span className="mono" data-testid={`risk-score-${i}`}>
                      {val}%
                    </span>
                  </div>
                  <Segments
                    value={val}
                    id={`risk-meter-${i}`}
                    color={(i === 2 ? 100 - val : val) > 40 ? "#fbbf24" : "#10b981"}
                  />
                </div>
              ))}
            </div>

            <div className="reserve-pool">
              <div className="panel-header">
                <h2>Reserve health.</h2>
                <span title="Illustrative 45% platform revenue pool relative to outstanding reward liabilities.">
                  45% POOL
                </span>
              </div>
              <div className="reserve-values">
                <span className="mono">$4,280</span>
                <small>/ $1,620 pending</small>
              </div>
              <Segments value={62} id="reserve-health-meter" color="#22d3ee" />
              <div className="reserve-legend">
                <span>Available</span>
                <span>Referrals + merch</span>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
