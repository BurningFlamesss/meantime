import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ExperienceActivityDay } from "@meantime/shared";
import { chartTooltip } from "./chart-tooltip";

const WEEKDAY = new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "UTC" });
const SHORT_DATE = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

function labelFor(day: string, short: boolean): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return short ? WEEKDAY.format(date) : SHORT_DATE.format(date);
}

/** Daily verified earnings from the viewer's own impressions (UTC days). */
export function EarningsTimeline({ days }: { days: ExperienceActivityDay[] }) {
  const short = days.length <= 7;
  const data = days.map((d) => ({
    day: labelFor(d.day, short),
    earnings: d.earnedMicro / 1_000_000,
    views: d.views,
  }));
  const empty = data.every((d) => d.views === 0);
  return (
    <div className="earnings-timeline" data-testid="earnings-timeline">
      {empty ? (
        <p className="chart-empty" data-testid="earnings-timeline-empty">
          No verified views in this period yet. Earnings appear here as they verify.
        </p>
      ) : null}
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <AreaChart data={data} margin={{ top: 15, right: 5, bottom: 0, left: -26 }}>
          <defs>
            <linearGradient id="earnings-timeline-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#10b981" stopOpacity={0.3} />
              <stop offset="1" stopColor="#10b981" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis
            dataKey="day"
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--chart-tick)", fontSize: 11 }}
            interval="preserveStartEnd"
            minTickGap={16}
            dy={8}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fill: "var(--chart-tick)", fontSize: 10 }}
            tickFormatter={(v: number) => `$${v.toFixed(v < 1 ? 2 : 0)}`}
          />
          {empty ? null : (
            <Tooltip
              cursor={false}
              {...chartTooltip}
              formatter={(value) => [`$${Number(value).toFixed(4)}`, "Earned"]}
            />
          )}
          <Area
            type="monotone"
            dataKey="earnings"
            stroke="#34d399"
            strokeWidth={2}
            fill="url(#earnings-timeline-fill)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
