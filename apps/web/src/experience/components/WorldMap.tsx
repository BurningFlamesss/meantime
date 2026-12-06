import { memo, useEffect, useRef, useState } from "react";
import { Plus, Minus, Scan, Hand } from "lucide-react";
import activity from "../../assets/world-activity.json";

interface ActivityCountry {
  name: string;
  views: number;
  clicks: number;
  x: number;
  y: number;
  count: number;
  cpvv: string;
  platform: string;
}

const countries = activity.countries as ActivityCountry[];
const points = activity.points as [number, number, number, number, number][];

export const mapCountries = countries;

const colors = ["#267b62", "#2d9f7a", "#10b981", "#5ce3b9", "#42afbd", "#bdab65"];

const PixelLayer = memo(function PixelLayer({
  filter,
  countryActivity,
}: {
  filter?: string | null;
  countryActivity?: Record<string, { views: number; clicks: number }>;
}) {
  return (
    <g>
      {points.map(([x, y, c, v], i) => {
        const name = countries[c]?.name ?? "Unknown";
        const dim = !!filter && name !== filter;
        const hasActivity = countryActivity ? !!countryActivity[name]?.views : v > 0;
        return (
          <circle
            key={i}
            cx={x}
            cy={y}
            r=".34"
            fill={hasActivity ? colors[(c + Math.floor(v / 10)) % colors.length] : "var(--map-empty)"}
            opacity={dim ? 0.075 : hasActivity ? 0.8 : 0.22}
            stroke="transparent"
            strokeWidth=".9"
            data-dot-index={i}
            data-country={name}
            data-dimmed={dim ? "true" : "false"}
            style={{ pointerEvents: "all" }}
          />
        );
      })}
    </g>
  );
});

export function WorldMap({
  filter,
  onFilter,
  id = "world",
  period = 1,
  countryActivity,
}: {
  filter?: string | null;
  onFilter?: (name: string | null) => void;
  id?: string;
  period?: number;
  countryActivity?: Record<string, { views: number; clicks: number }>;
}) {
  const viewport = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const moved = useRef(false);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(700);
  const [hover, setHover] = useState<{
    index: number;
    point: [number, number, number, number, number];
    country: ActivityCountry;
    x: number;
    y: number;
  } | null>(null);

  const stageHeight = Math.max(340, (width / 235) * 90 * zoom);
  const clamp = (z: number) => Math.min(5, Math.max(1, z));

  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => clamp(z + (e.deltaY < 0 ? 0.2 : -0.2)));
      setHover(null);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, []);

  const inspect = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = viewport.current;
    if (!el) return;
    if (drag.current) {
      const dx = e.clientX - drag.current.x;
      const dy = e.clientY - drag.current.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) moved.current = true;
      el.scrollLeft = drag.current.left - dx;
      el.scrollTop = drag.current.top - dy;
      if (moved.current) {
        setHover(null);
        return;
      }
    }
    const target = e.target as Element;
    const index = target.getAttribute("data-dot-index");
    if (index === null) {
      setHover(null);
      return;
    }
    const point = points[Number(index)];
    if (!point) return;
    const country = countries[point[2]];
    if (!country) return;
    const rect = el.getBoundingClientRect();
    setHover({
      index: Number(index),
      point,
      country,
      x: Math.max(8, Math.min(e.clientX - rect.left + 15, rect.width - 208)),
      y: Math.max(10, Math.min(e.clientY - rect.top - 50, 170)),
    });
  };

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = viewport.current;
    if (!el) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    inspect(e);
    moved.current = false;
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    el.setPointerCapture(e.pointerId);
  };

  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    const el = viewport.current;
    if (el?.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  };

  const reset = () => {
    setZoom(1);
    setHover(null);
    viewport.current?.scrollTo(0, 0);
    onFilter?.(null);
  };

  const region = (name: string) => {
    onFilter?.(name || null);
    if (!name) {
      reset();
      return;
    }
    const c = countries.find((x) => x.name === name);
    if (!c) return;
    setZoom(3);
    setHover(null);
    requestAnimationFrame(() =>
      viewport.current?.scrollTo({
        left: (c.x / 235) * width * 3 - width / 2,
        top: (c.y / 90) * (width / 235) * 90 * 3 - 170,
      }),
    );
  };

  const stats =
    hover && countryActivity
      ? (countryActivity[hover.country.name] ?? { views: 0, clicks: 0 })
      : null;

  return (
    <div className="world-map pixel-world-map" data-testid={`${id}-map`}>
      <div className="map-controlbar">
        <select
          data-testid={`${id}-region-select`}
          className="select-control"
          aria-label="Map region"
          value={filter ?? ""}
          onChange={(e) => region(e.target.value)}
        >
          <option value="">All regions</option>
          {[...countries]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((c) => (
              <option key={c.name}>{c.name}</option>
            ))}
        </select>
        <div className="map-tools">
          <Hand size={13} />
          <button
            title="Zoom out"
            data-testid={`${id}-zoom-out`}
            disabled={zoom <= 1}
            onClick={() => setZoom((z) => clamp(z - 0.5))}
          >
            <Minus size={14} />
          </button>
          <span className="mono" data-testid={`${id}-zoom-level`}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            title="Zoom in"
            data-testid={`${id}-zoom-in`}
            disabled={zoom >= 5}
            onClick={() => setZoom((z) => clamp(z + 0.5))}
          >
            <Plus size={14} />
          </button>
          <button title="Reset map" data-testid={`${id}-reset`} onClick={reset}>
            <Scan size={15} />
          </button>
        </div>
      </div>
      <div className="map-viewport-shell">
        <div
          ref={viewport}
          className="map-scroll-viewport"
          data-testid={`${id}-viewport`}
          tabIndex={0}
          aria-label="Interactive world map. Scroll to zoom, drag to pan, arrow keys to scroll."
          title="Scroll to zoom · Drag to pan · Select any pixel"
          onPointerMove={inspect}
          onPointerDown={down}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={() => {
            if (!drag.current) setHover(null);
          }}
          onClick={() => {
            if (!moved.current && hover)
              onFilter?.(filter === hover.country.name ? null : hover.country.name);
          }}
          onKeyDown={(e) => {
            if (e.key === "+" || e.key === "=") {
              e.preventDefault();
              setZoom((z) => clamp(z + 0.5));
            }
            if (e.key === "-") {
              e.preventDefault();
              setZoom((z) => clamp(z - 0.5));
            }
          }}
        >
          <div className="map-stage" style={{ width: `${zoom * 100}%`, height: stageHeight }}>
            <svg viewBox="0 0 235 90" aria-label="Illustrative advertising activity map">
              <PixelLayer filter={filter} countryActivity={countryActivity} />
              {hover && (
                <circle
                  cx={hover.point[0]}
                  cy={hover.point[1]}
                  r="1.3"
                  fill="none"
                  stroke="var(--map-focus)"
                  strokeWidth=".2"
                  pointerEvents="none"
                />
              )}
            </svg>
          </div>
        </div>
        {hover && (
          <div
            className="pixel-tooltip"
            style={{ left: hover.x, top: hover.y }}
            data-testid={`${id}-tooltip`}
          >
            <div className="pixel-tooltip-heading">
              <strong>{hover.country.name}</strong>
              <span className="mono">#{hover.index}</span>
            </div>
            <div>
              <span>{stats ? "Country views" : "Verified views"}</span>
              <b className="mono">{stats ? stats.views : hover.point[3] * period}</b>
            </div>
            <div>
              <span>Clicks</span>
              <b className="mono">{stats ? stats.clicks : hover.point[4] * period}</b>
            </div>
            {!stats && (
              <>
                <div>
                  <span>CPVV</span>
                  <b className="mono">${hover.country.cpvv}</b>
                </div>
                <div>
                  <span>Top platform</span>
                  <b>{hover.country.platform}</b>
                </div>
              </>
            )}
            <div className="pixel-coordinates mono">
              {stats
                ? "COUNTRY-LEVEL SIMULATION"
                : `${(80 - (hover.point[1] / 90) * 138).toFixed(1)}° / ${((hover.point[0] / 235) * 360 - 180).toFixed(1)}°`}
            </div>
          </div>
        )}
      </div>
      <div className="map-bottomline">
        <span className="mono">
          SAMPLE MAP · {points.length.toLocaleString()} PIXELS / {countries.length} REGIONS
        </span>
        <span>
          <i />
          {countryActivity ? "Recorded campaign previews" : "Illustrative attention"}
        </span>
      </div>
    </div>
  );
}
