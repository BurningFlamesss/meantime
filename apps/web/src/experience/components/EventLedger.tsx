import { useState } from "react";
import { Check, CircleDashed } from "lucide-react";
import { VIEW_OUTCOME_COPY, isViewOutcome } from "@meantime/shared";
import type { EventView } from "../store";
import { money } from "../store";

const FILTERS = ["All", "Credited", "Not counted"] as const;
type Filter = (typeof FILTERS)[number];

function timeAgo(at: number): string {
  const diff = Date.now() - at;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function matches(filter: Filter, e: EventView): boolean {
  if (filter === "All") return true;
  if (filter === "Credited") return e.status === "credited";
  return e.kind === "ad" && e.status !== "credited";
}

/** Chip label and the member-facing reason a view did or did not pay. */
function describe(e: EventView): { label: string; reason: string | null } {
  if (e.kind === "insight") return { label: "Insight", reason: null };
  if (!isViewOutcome(e.status)) return { label: e.status, reason: null };
  const copy = VIEW_OUTCOME_COPY[e.status];
  return { label: copy.label, reason: e.status === "credited" ? null : copy.member };
}

export function EventLedger({
  events,
  compact = false,
  id = "event-ledger",
}: {
  events: EventView[];
  compact?: boolean;
  id?: string;
}) {
  const [filter, setFilter] = useState<Filter>("All");
  const rows = events.filter((e) => matches(filter, e)).slice(0, compact ? 4 : 50);

  return (
    <section className="panel event-ledger" data-testid={id}>
      <div className="panel-header">
        <h2>Impression ledger</h2>
        <span className="mono">{rows.length === 1 ? "1 EVENT" : `${rows.length} EVENTS`}</span>
      </div>
      {!compact && (
        <div className="ledger-toolbar">
          <div className="segmented-switch" role="group" aria-label="Filter impressions">
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                className={filter === f ? "selected" : ""}
                onClick={() => setFilter(f)}
                data-testid={`ledger-filter-${f.toLowerCase().replace(" ", "-")}`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="ledger-table">
        <div className="ledger-head">
          <span>Time</span>
          <span>Surface</span>
          <span>Session</span>
          <span>On screen</span>
          <span>Status</span>
          <span>Value</span>
        </div>
        {rows.length === 0 && (
          <div className="ledger-empty">
            <CircleDashed size={18} />
            <p>
              {events.length === 0
                ? "No ad views yet. Each view appears here once the extension reports it, with the reason if it did not count."
                : filter === "Credited"
                  ? "No credited views in this list yet."
                  : "Every ad view in this list was credited."}
            </p>
          </div>
        )}
        {rows.map((e) => {
          const { label, reason } = describe(e);
          const credited = e.status === "credited";
          return (
            <div className="ledger-row" key={e.id} data-testid={`ledger-row-${e.id}`}>
              <span className="mono dim">{timeAgo(e.at)}</span>
              <span>
                <b>{e.title}</b>
                <small>
                  {e.kind === "insight" ? "Insight" : `${e.platform} · v${e.variant} · slot ${e.slot}`}
                </small>
                {reason && (
                  <small className="ledger-reason" data-testid={`ledger-reason-${e.id}`}>
                    {reason}
                  </small>
                )}
              </span>
              <span className="dim mono">{e.id.slice(0, 6).toUpperCase()}</span>
              <span className="mono">
                {e.kind === "ad" ? `${e.watched_seconds.toFixed(1)}s / ${e.required_seconds}s` : "—"}
              </span>
              <span>
                <span className={`status ${credited ? "credited" : e.kind === "ad" ? "missed" : ""}`} title={reason ?? undefined}>
                  {credited && <Check size={11} />}
                  {label}
                </span>
              </span>
              <span className={`mono amount ${credited ? "positive" : ""}`}>{money(e.amount_mills, 4)}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
