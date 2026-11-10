import { BrainCircuit, Cpu, Database, TrendingUp, Workflow, Sigma } from "lucide-react";

const icons = {
  ai: BrainCircuit,
  systems: Database,
  hardware: Cpu,
  math: Sigma,
  startup: TrendingUp,
  decode: Workflow,
};

export type InsightVisual = keyof typeof icons;

export function InsightArt({ type = "ai" }: { type?: string }) {
  const key = (type in icons ? type : "ai") as InsightVisual;
  const Icon = icons[key];
  return (
    <div className={`insight-art art-${key}`}>
      <div className="art-grid" />
      <svg viewBox="0 0 360 155" aria-hidden="true">
        <g fill="none" stroke="currentColor" strokeWidth=".7" opacity=".4">
          <path d="M0 50H80L120 85H240L285 40H360M0 120H95L125 85M240 85L270 120H360M180 0V48M180 118V155" />
          <circle cx="180" cy="83" r="56" strokeDasharray="2 5" />
          <circle cx="180" cy="83" r="40" />
          {[80, 120, 240, 285].map((x, i) => (
            <circle key={x} cx={x} cy={[50, 85, 85, 40][i] ?? 0} r="3" fill="currentColor" />
          ))}
          <path d="M30 65V80H45M315 92H330V107" />
        </g>
      </svg>
      <div className="art-symbol">
        <Icon size={31} strokeWidth={1.2} />
      </div>
      <span className="art-corner mono">
        {key === "ai"
          ? "KV_CACHE"
          : key === "systems"
            ? "INDEX →"
            : key === "hardware"
              ? "L1 / L2 / L3"
              : key === "math"
                ? "P(A | B)"
                : key === "startup"
                  ? "0 → 1"
                  : "DRAFT → VERIFY"}
      </span>
    </div>
  );
}
