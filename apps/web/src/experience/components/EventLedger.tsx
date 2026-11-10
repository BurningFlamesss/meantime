import { useState } from "react";
import { Check, CircleDashed, Clock3 } from "lucide-react";
import type { EventView } from "../store";
import { money } from "../store";

const FILTERS = ["All", "Verified", "Pending", "Void"] as const;

function timeAgo(at: number): string {
  const diff = Date.now() - at;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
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
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const rows = events
    .filter((e) =>
      filter === "All"
        ? true
        : filter === "Verified"
          ? e.status === "verified"
          : filter === "Pending"
            ? e.status === "pending"
            : e.status === "void",
    )
    .slice(0, compact ? 4 : 50);

  return (
    <div className="event-ledger" data-testid={id}>
      {!compact && (
        <div className="ledger-toolbar">
          <div className="segmented">
            {FILTERS.map((f) => (
              <button
                key={f}
                className={filter === f ? "active" : ""}
                onClick={() => setFilter(f)}
                data-testid={`ledger-filter-${f.toLowerCase()}`}
              >
                {f}
              </button>
            ))}
          </div>
          <span className="ledger-count mono">{rows.length} events</span>
        </div>
      )}
      <div className="ledger-table">
        <div className="ledger-head">
          <span>Time</span>
          <span>Surface</span>
          <span>Session</span>
          <span>Verified</span>
          <span>Status</span>
          <span>Value</span>
        </div>
        {rows.length === 0 && (
          <div className="ledger-empty">
            <CircleDashed size={18} />
            <p>
              No verified impressions yet. Earnings appear here after the extension reports 5 seconds of
              confirmed viewport time.
            </p>
          </div>
        )}
        {rows.map((e) => (
          <div className="ledger-row" key={e.id} data-testid={`ledger-row-${e.id}`}>
            <span className="mono dim">{timeAgo(e.at)}</span>
            <span>
              <b>{e.kind === "ad" ? e.title : e.title}</b>
              <small>
                {e.platform} · v{e.variant} · {e.slot}
              </small>
            </span>
            <span className="dim mono">{e.id.slice(0, 6).toUpperCase()}</span>
            <span className="mono">
              {(e.watched_seconds / 1000).toFixed(1)}s / {(e.required_seconds / 1000).toFixed(0)}s
            </span>
            <span>
              <span className={`status ${e.status}`}>
                {e.status === "verified" ? <Check size={11} /> : e.status === "pending" ? <Clock3 size={11} /> : null}
                {e.status}
              </span>
            </span>
            <span className={`mono amount ${e.status === "verified" ? "positive" : ""}`}>
              {money(e.amount_mills, 3)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
