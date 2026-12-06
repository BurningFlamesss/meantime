import {
  Area,
  AreaChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { INTEREST_CATEGORIES } from "@meantime/shared";
import { useStore } from "../store";
import { chartTooltip } from "./chart-tooltip";

export function Sparkline({
  color = "#10b981",
  id = "spark",
  values,
}: {
  color?: string;
  id?: string;
  values: number[];
}) {
  return (
    <div className="sparkline" data-testid={id}>
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <AreaChart data={values.map((v, i) => ({ v, i }))}>
          <defs>
            <linearGradient id={`${id}-gradient`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={color} stopOpacity={0.35} />
              <stop offset="1" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            dataKey="v"
            stroke={color}
            strokeWidth={2}
            fill={`url(#${id}-gradient)`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function levelFor(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0;
  return Math.max(1, Math.min(4, Math.ceil((count / max) * 4)));
}

/**
 * Weekday × hour grid (UTC, Monday first). Pass `values` (168 counts) for real
 * data. Without it the grid draws an illustrative pattern, which only the
 * advertiser example mode uses, and it is labelled as an example there.
 */
export function Heatmap({
  id = "activity",
  variant = 0,
  values,
}: {
  id?: string;
  variant?: number;
  values?: number[];
}) {
  const advertising = id === "ad-hours";
  const max = values ? Math.max(0, ...values) : 0;
  return (
    <div className="heatmap-container" data-testid={`${id}-heatmap`}>
      <div className="heatmap-hours">
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>23:00</span>
      </div>
      <div className="heatmap-body">
        <div className="heatmap-days">
          {DAYS.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="heatmap-grid">
          {Array.from({ length: 168 }, (_, i) => {
            const hour = i % 24;
            const when = `${DAYS[Math.floor(i / 24)] ?? ""} ${String(hour).padStart(2, "0")}:00 UTC`;
            if (values) {
              const count = values[i] ?? 0;
              return (
                <div
                  key={i}
                  tabIndex={0}
                  data-testid={`${id}-cell-${i}`}
                  className={`heat-cell heat-${levelFor(count, max)}`}
                  title={`${count} verified ${count === 1 ? "view" : "views"} · ${when}`}
                />
              );
            }
            const level = (i * 13 + hour * 7 + variant) % 5;
            const views = level * 7 + (i % 3);
            const exhausted = advertising && hour > 20 + (i % 2);
            return (
              <div
                key={i}
                tabIndex={0}
                data-testid={`${id}-cell-${i}`}
                className={`heat-cell ${exhausted ? "heat-exhausted" : `heat-${level}`}`}
                title={
                  exhausted
                    ? `Example · budget exhausted · ${when}`
                    : `Example · ${views} verified views · ${when}`
                }
              />
            );
          })}
        </div>
      </div>
      <div className="heatmap-footer">
        <span>{advertising && !values ? "UTC · Amber = budget spent" : "UTC"}</span>
        <div>
          Less
          {[0, 1, 2, 3, 4].map((l) => (
            <i key={l} className={`heat-cell heat-${l}`} />
          ))}
          More
        </div>
      </div>
    </div>
  );
}

/** Valid category labels shown on the Declared tab before a user picks any. */
export const SUGGESTED_INTERESTS = [
  "tech.ai",
  "tech.programming",
  "tech.hardware",
  "tech.security",
  "science.space",
  "business.finance",
].map((id) => INTEREST_CATEGORIES.find((c) => c.id === id)?.label ?? id);

export function InterestRadar() {
  const { state } = useStore();
  const p = state?.profile;
  const discoveredLabels = Object.keys(p?.discovered ?? {});
  const learningLabels = [
    ...new Set([...(p?.interests ?? []), ...discoveredLabels, ...SUGGESTED_INTERESTS]),
  ].slice(0, 8);
  const data = learningLabels.map((topic) => ({
    topic,
    Declared: p?.interests.includes(topic) ? 80 : 0,
    Discovered: Math.min(100, p?.discovered[topic] ?? 0),
  }));
  return (
    <div className="interest-radar" data-testid="interest-radar">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <RadarChart data={data} outerRadius="65%">
          <PolarGrid stroke="var(--chart-track)" />
          <PolarAngleAxis dataKey="topic" tick={{ fill: "var(--chart-label)", fontSize: 11 }} />
          <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
          <Radar name="Declared" dataKey="Declared" stroke="#10b981" fill="#10b981" fillOpacity={0.17} />
          <Radar name="Discovered" dataKey="Discovered" stroke="#22d3ee" fill="#22d3ee" fillOpacity={0.08} />
          <Tooltip {...chartTooltip} />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}
