import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export function EarningsTimeline({ period = "7" }: { period?: string }) {
  const data = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day, i) => ({
    day,
    earnings: [1.21, 1.84, 1.42, 2.66, 2.28, 3.09, 2.35][i]! * (period === "30" ? 4 : 1),
  }));
  return (
    <div className="earnings-timeline" data-testid="earnings-timeline">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <AreaChart data={data} margin={{ top: 15, right: 5, bottom: 0, left: -26 }}>
          <defs>
            <linearGradient id="earnings-timeline-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#10b981" stopOpacity={0.3} />
              <stop offset="1" stopColor="#10b981" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#ffffff09" />
          <XAxis
            dataKey="day"
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#6b6b77", fontSize: 10 }}
            dy={8}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#6b6b77", fontSize: 9 }}
            tickFormatter={(v: number) => `$${v}`}
          />
          <Tooltip
            cursor={false}
            contentStyle={{
              background: "#18181e",
              border: "1px solid #303039",
              borderRadius: 6,
              fontSize: 11,
            }}
            formatter={((v: unknown) => [`$${(v as number).toFixed(2)}`, "Sample earnings"]) as any}
          />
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
