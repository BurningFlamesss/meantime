import type { CSSProperties } from "react";

/**
 * Recharts tooltip styles shared by every chart. Recharts pads each row and
 * the page line-height stretches them further, which left the label and the
 * series floating apart; pin the rhythm here so all charts read alike.
 */
export const chartTooltip: {
  contentStyle: CSSProperties;
  labelStyle: CSSProperties;
  itemStyle: CSSProperties;
} = {
  contentStyle: {
    background: "var(--chart-tooltip-bg)",
    border: "1px solid var(--chart-tooltip-border)",
    borderRadius: 6,
    padding: "8px 10px",
    fontSize: 12,
    lineHeight: 1.35,
  },
  labelStyle: { margin: "0 0 4px", fontWeight: 500 },
  itemStyle: { padding: "1px 0" },
};
