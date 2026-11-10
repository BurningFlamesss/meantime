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
import { useStore } from "../store";

const SPARK_DEFAULTS = [12, 18, 15, 27, 22, 32, 43, 38, 52, 62, 58, 74];

export function Sparkline({
  color = "#10b981",
  id = "spark",
  values = SPARK_DEFAULTS,
}: {
  color?: string;
  id?: string;
  values?: number[];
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

export function Heatmap({ id = "activity", variant = 0 }: { id?: string; variant?: number }) {
  const advertising = id === "ad-hours";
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
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="heatmap-grid">
          {Array.from({ length: 168 }, (_, i) => {
            const hour = i % 24;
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
                    ? `Budget exhausted · 0 verified views · ${String(hour).padStart(2, "0")}:00 UTC`
                    : `${views} Verified Views · $${(views * 0.011).toFixed(2)} earned · ${String(hour).padStart(2, "0")}:00 UTC`
                }
              />
            );
          })}
        </div>
      </div>
      <div className="heatmap-footer">
        <span>{advertising ? "UTC · Amber = budget spent" : "UTC"}</span>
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

export function InterestRadar() {
  const { state } = useStore();
  const p = state?.profile;
  const discoveredLabels = Object.keys(p?.discovered ?? {});
  const learningLabels = [...new Set(["AI / ML", "Programming", "Hardware", "Cybersecurity", "Science", "Finance", ...discoveredLabels])];
  const data = learningLabels.map((topic) => ({
    topic,
    Declared: p?.interests.includes(topic) ? 80 : 0,
    Discovered: Math.min(100, p?.discovered[topic] ?? 0),
  }));
  return (
    <div className="interest-radar" data-testid="interest-radar">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <RadarChart data={data} outerRadius="65%">
          <PolarGrid stroke="#2b2b33" />
          <PolarAngleAxis dataKey="topic" tick={{ fill: "#a1a1aa", fontSize: 10 }} />
          <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
          <Radar name="Declared" dataKey="Declared" stroke="#10b981" fill="#10b981" fillOpacity={0.17} />
          <Radar name="Discovered" dataKey="Discovered" stroke="#22d3ee" fill="#22d3ee" fillOpacity={0.08} />
          <Tooltip
            contentStyle={{
              background: "#18181e",
              border: "1px solid #303039",
              borderRadius: 6,
              fontSize: 12,
            }}
          />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}
