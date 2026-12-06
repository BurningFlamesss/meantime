import { useEffect, useRef } from "react";
import { COLOR_MODE_CHANGED_EVENT } from "../../lib/theme";

const SAMPLE_INTERVALS = 240;
const SAMPLE_COUNT = SAMPLE_INTERVALS + 1;
// Odd, so the middle strand sits exactly on the spine (layer 0.5) and never
// twists; the rest of the ribbon turns around it.
const STRAND_COUNT = 33;
const SPINE = (STRAND_COUNT - 1) / 2;
const TAU = Math.PI * 2;
const HARMONICS = 5;
// The intro fade is the one orchestrated moment; everything after it drifts.
const INTRO_MS = 1400;
// One light pulse crosses the spine per period: slow at rest, quicker while a
// demo prompt is running, so the wave visibly "charges" with the demo.
const PULSE_IDLE_MS = 6200;
const PULSE_RUNNING_MS = 2600;

type StrandKind = "spine" | "core" | "soft";

type Stops = ReadonlyArray<readonly [number, string]>;

/**
 * Dark mode adds light ("lighter") so crossing fibres glow; on a light page
 * that sums to white and the ribbon vanishes, so light mode paints deeper
 * greens over the page instead.
 */
const PALETTES = {
  dark: {
    composite: "lighter",
    spine: [
      [0, "rgba(16, 185, 129, 0)"],
      [0.16, "rgba(52, 211, 153, 0.55)"],
      [0.5, "rgba(209, 250, 229, 0.95)"],
      [0.84, "rgba(94, 234, 212, 0.6)"],
      [1, "rgba(16, 185, 129, 0)"],
    ],
    fibre: [
      [0, "rgba(12, 137, 114, 0)"],
      [0.1, "rgba(16, 185, 129, 0.32)"],
      [0.3, "rgba(52, 211, 153, 0.8)"],
      [0.52, "rgba(167, 243, 208, 0.92)"],
      [0.74, "rgba(45, 212, 191, 0.82)"],
      [0.9, "rgba(16, 185, 129, 0.36)"],
      [1, "rgba(16, 185, 129, 0)"],
    ],
    halo: "#10b981",
    haloShadow: "#34d399",
    glow: "#a7f3d0",
    pulseEdge: "167, 243, 208",
    pulseHead: "240, 253, 250",
  },
  light: {
    composite: "source-over",
    spine: [
      [0, "rgba(5, 150, 105, 0)"],
      [0.16, "rgba(5, 150, 105, 0.55)"],
      [0.5, "rgba(4, 120, 87, 0.95)"],
      [0.84, "rgba(13, 148, 136, 0.6)"],
      [1, "rgba(5, 150, 105, 0)"],
    ],
    fibre: [
      [0, "rgba(6, 95, 70, 0)"],
      [0.1, "rgba(5, 150, 105, 0.28)"],
      [0.3, "rgba(5, 150, 105, 0.6)"],
      [0.52, "rgba(4, 120, 87, 0.7)"],
      [0.74, "rgba(15, 118, 110, 0.62)"],
      [0.9, "rgba(5, 150, 105, 0.3)"],
      [1, "rgba(5, 150, 105, 0)"],
    ],
    halo: "#6ee7b7",
    haloShadow: "#a7f3d0",
    glow: "#6ee7b7",
    pulseEdge: "16, 185, 129",
    pulseHead: "6, 95, 70",
  },
} satisfies Record<string, { composite: GlobalCompositeOperation; spine: Stops; fibre: Stops } & Record<string, unknown>>;

function paletteMode(): keyof typeof PALETTES {
  return document.documentElement.getAttribute("data-color-mode") === "light" ? "light" : "dark";
}

/**
 * The hero's ribbon of light. Decorative only (aria-hidden): the headline and
 * the live demo carry the meaning, this only sets the mood.
 *
 * Performance guardrails: DPR capped at 1.5, ~30 fps, paused off-screen and in
 * hidden tabs, shadow blur limited to a handful of strokes, and harmonics
 * computed once per frame and shared by every strand. Reduced motion draws a
 * single still frame.
 */
export function ThunderField({ running = false }: { running?: boolean }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const energy = useRef(running);

  useEffect(() => {
    energy.current = running;
  }, [running]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    let w = 0;
    let h = 0;
    let raf = 0;
    let last = 0;
    let start = 0;
    let visible = true;
    // Eased toward the target each frame so starting or stopping the demo
    // swells the wave instead of snapping it.
    let level = energy.current ? 1 : 0;
    let pulseClock = 0;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Geometry that only depends on the canvas size.
    const xs = new Float64Array(SAMPLE_COUNT);
    const baselines = new Float64Array(SAMPLE_COUNT);
    const envelope = new Float64Array(SAMPLE_COUNT);
    const ys = new Float64Array(SAMPLE_COUNT);
    const spineYs = new Float64Array(SAMPLE_COUNT);
    const twist = new Float64Array(SAMPLE_COUNT);

    // Travelling harmonics, sampled once per frame and shared by every strand.
    // Per-strand phase shifts use the angle-addition identity, so each strand
    // is a few multiply-adds per sample instead of fresh sin/cos calls.
    const baseSin = new Float64Array(HARMONICS * SAMPLE_COUNT);
    const baseCos = new Float64Array(HARMONICS * SAMPLE_COUNT);
    // Small multipliers keep neighbouring strands coherent, so the field reads
    // as one ribbon of fibres rather than independent noise.
    const phaseMultipliers = [0.16, -0.28, 0.52, 1.1, -0.7];
    const phaseSin = new Float64Array(HARMONICS * STRAND_COUNT);
    const phaseCos = new Float64Array(HARMONICS * STRAND_COUNT);
    const kinds: StrandKind[] = [];
    const depth = new Float64Array(STRAND_COUNT);
    for (let strand = 0; strand < STRAND_COUNT; strand++) {
      const layer = strand / (STRAND_COUNT - 1);
      const phase = layer * TAU;
      for (let i = 0; i < HARMONICS; i++) {
        const shifted = phase * (phaseMultipliers[i] ?? 0);
        phaseSin[i * STRAND_COUNT + strand] = Math.sin(shifted);
        phaseCos[i * STRAND_COUNT + strand] = Math.cos(shifted);
      }
      const fromSpine = Math.abs(strand - SPINE);
      kinds.push(fromSpine === 0 ? "spine" : fromSpine % 4 === 0 ? "core" : "soft");
      // 1 at the spine, falling toward the outer fibres: they read as further
      // away because they are thinner and dimmer.
      depth[strand] = 1 - Math.pow(fromSpine / SPINE, 1.35);
    }

    let gradients = new Map<StrandKind, CanvasGradient>();
    let mode = paletteMode();
    let palette = PALETTES[mode];

    const resize = () => {
      const r = el.getBoundingClientRect();
      w = r.width;
      h = r.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      gradients = new Map();

      const eps = 0.08;
      const norm = Math.sqrt(1 + eps) - Math.sqrt(eps);
      for (let j = 0; j < SAMPLE_COUNT; j++) {
        const u = j / SAMPLE_INTERVALS;
        xs[j] = u * w;
        // A soft V: low under the demo, lifting toward both edges.
        const dist = (u - 0.5) * 2;
        const smoothV = (Math.sqrt(dist * dist + eps) - Math.sqrt(eps)) / norm;
        const yCenter = h * 0.74;
        const yEdge = h * 0.24;
        baselines[j] = yCenter - (yCenter - yEdge) * smoothV;
        // Fibres gather toward the edges, where the gradient fades them out.
        envelope[j] = 0.3 + 0.7 * Math.pow(Math.sin(Math.PI * u), 0.7);
      }
    };

    const gradientFor = (kind: StrandKind) => {
      const cached = gradients.get(kind);
      if (cached) return cached;
      const gradient = ctx.createLinearGradient(0, 0, w, 0);
      for (const [offset, color] of kind === "spine" ? palette.spine : palette.fibre) {
        gradient.addColorStop(offset, color);
      }
      gradients.set(kind, gradient);
      return gradient;
    };

    const tracePath = (points: Float64Array) => {
      ctx.beginPath();
      ctx.moveTo(xs[0] ?? 0, points[0] ?? 0);
      for (let j = 1; j < SAMPLE_COUNT; j++) ctx.lineTo(xs[j] ?? 0, points[j] ?? 0);
    };

    const drawPulse = (position: number, strength: number) => {
      // A short bright segment riding the spine. Stops must stay inside [0, 1]
      // and in order, so the window is clamped at both ends.
      const head = Math.min(1, Math.max(0, position));
      const tail = Math.min(head, Math.max(0, position - 0.16));
      const lead = Math.min(1, Math.max(head, position + 0.025));
      if (lead - tail < 0.002) return;
      const pulse = ctx.createLinearGradient(0, 0, w, 0);
      pulse.addColorStop(tail, `rgba(${palette.pulseEdge}, 0)`);
      pulse.addColorStop(head, `rgba(${palette.pulseHead}, ${0.95 * strength})`);
      pulse.addColorStop(lead, `rgba(${palette.pulseEdge}, 0)`);
      tracePath(spineYs);
      ctx.strokeStyle = pulse;
      ctx.lineWidth = 10;
      ctx.globalAlpha = 0.28;
      ctx.shadowBlur = 0;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.4;
      ctx.shadowColor = palette.glow;
      ctx.shadowBlur = 16;
      ctx.stroke();
      ctx.shadowBlur = 0;
    };

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (!visible || document.hidden) {
        // Resume without a jump when the tab or section comes back.
        last = now;
        return;
      }
      const dt = now - last;
      if (dt < 32) return;
      last = now;
      if (!w || !h) return;
      if (!start) start = now;

      const powered = energy.current;
      level += ((powered ? 1 : 0) - level) * (reduced ? 1 : 0.06);
      const t = reduced ? 1.4 : now * 0.0003;
      const intro = reduced ? 1 : Math.min(1, (now - start) / INTRO_MS);
      const introEase = 1 - Math.pow(1 - intro, 3);
      // A slow breath on top of the travelling waves, so the field never
      // settles into an obvious loop.
      const breath = 1 + 0.1 * Math.sin(t * 1.6) + 0.05 * Math.sin(t * 0.57 + 1.3);
      const amplitude = (1.3 + 0.45 * level) * breath * (0.55 + 0.45 * introEase);

      const nextMode = paletteMode();
      if (nextMode !== mode) {
        mode = nextMode;
        palette = PALETTES[mode];
        gradients = new Map();
      }
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = palette.composite;

      for (let j = 0; j < SAMPLE_COUNT; j++) {
        const u = j / SAMPLE_INTERVALS;
        const a0 = u * Math.PI * 3 - t * 2;
        const a1 = u * 7.4 + t * 1.3;
        const a2 = u * 13 - t * 2.2;
        const a3 = u * 26 - t * 3.1;
        const a4 = u * 4.6 - t * 1.1;
        baseSin[j] = Math.sin(a0);
        baseCos[j] = Math.cos(a0);
        baseSin[SAMPLE_COUNT + j] = Math.sin(a1);
        baseCos[SAMPLE_COUNT + j] = Math.cos(a1);
        baseSin[2 * SAMPLE_COUNT + j] = Math.sin(a2);
        baseCos[2 * SAMPLE_COUNT + j] = Math.cos(a2);
        baseSin[3 * SAMPLE_COUNT + j] = Math.sin(a3);
        baseCos[3 * SAMPLE_COUNT + j] = Math.cos(a3);
        baseSin[4 * SAMPLE_COUNT + j] = Math.sin(a4);
        baseCos[4 * SAMPLE_COUNT + j] = Math.cos(a4);
        // The ribbon's twist: where this passes zero the fibres cross over.
        twist[j] = 0.22 + 0.78 * Math.cos(u * TAU * 1.1 - t * 0.85);
      }

      const spread = h * (0.15 + 0.03 * level);
      for (let strand = 0; strand < STRAND_COUNT; strand++) {
        const layer = strand / (STRAND_COUNT - 1);
        const offset = layer - 0.5;
        const ps = (i: number) => phaseSin[i * STRAND_COUNT + strand] ?? 0;
        const pc = (i: number) => phaseCos[i * STRAND_COUNT + strand] ?? 0;
        const s0 = ps(0), c0 = pc(0);
        const s1 = ps(1), c1 = pc(1);
        const s2 = ps(2), c2 = pc(2);
        const s3 = ps(3), c3 = pc(3);
        const s4 = ps(4), c4 = pc(4);

        for (let j = 0; j < SAMPLE_COUNT; j++) {
          const k1 = SAMPLE_COUNT + j;
          const k2 = 2 * SAMPLE_COUNT + j;
          const k3 = 3 * SAMPLE_COUNT + j;
          const k4 = 4 * SAMPLE_COUNT + j;
          const swell = ((baseSin[j] ?? 0) * c0 + (baseCos[j] ?? 0) * s0) * h * 0.08;
          const roll = ((baseSin[k1] ?? 0) * c1 + (baseCos[k1] ?? 0) * s1) * h * 0.04;
          const lift = ((baseCos[k2] ?? 0) * c2 - (baseSin[k2] ?? 0) * s2) * h * 0.018;
          const ripple = ((baseSin[k3] ?? 0) * c3 + (baseCos[k3] ?? 0) * s3) * h * 0.005;
          const drift = ((baseSin[k4] ?? 0) * c4 + (baseCos[k4] ?? 0) * s4) * h * 0.03 * offset;
          const ribbon = offset * spread * (twist[j] ?? 1) * (envelope[j] ?? 1);
          ys[j] =
            (baselines[j] ?? 0) + (swell + roll + lift + ripple) * amplitude + ribbon + drift;
        }

        const kind = kinds[strand] ?? "soft";
        const near = depth[strand] ?? 0;
        if (kind === "spine") spineYs.set(ys);
        tracePath(ys);

        if (kind !== "soft") {
          // Wide, faint halo under the brighter fibres. Only these few strokes
          // pay for shadow blur.
          ctx.globalAlpha = introEase * (0.1 + 0.08 * level) * (0.5 + 0.5 * near);
          ctx.strokeStyle = palette.halo;
          ctx.lineWidth = kind === "spine" ? 30 : 20;
          ctx.shadowColor = palette.haloShadow;
          ctx.shadowBlur = kind === "spine" ? 40 : 26;
          ctx.stroke();
          ctx.shadowBlur = 0;
        }

        ctx.globalAlpha = introEase * (0.18 + 0.82 * near) * (0.85 + 0.15 * level);
        ctx.strokeStyle = gradientFor(kind);
        ctx.lineWidth = kind === "spine" ? 2.2 : kind === "core" ? 0.9 + 1 * near : 0.45 + 0.75 * near;
        if (kind === "spine") {
          ctx.shadowColor = palette.glow;
          ctx.shadowBlur = 14;
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      ctx.globalAlpha = 1;

      if (!reduced) {
        pulseClock += dt / (PULSE_IDLE_MS + (PULSE_RUNNING_MS - PULSE_IDLE_MS) * level);
        pulseClock %= 1;
        // Ease in and out so the light gathers, runs, and fades at the far edge.
        const ease = (clock: number) => 0.5 - 0.5 * Math.cos(Math.PI * clock);
        drawPulse(-0.12 + 1.3 * ease(pulseClock), introEase);
        // While the demo runs, a second pulse trails half a period behind.
        if (level > 0.05) {
          drawPulse(-0.12 + 1.3 * ease((pulseClock + 0.5) % 1), level * introEase * 0.7);
        }
      }

      ctx.globalCompositeOperation = "source-over";
      if (reduced) cancelAnimationFrame(raf);
    };

    // Reduced motion draws one still frame, so it repaints on demand.
    const redrawStill = () => {
      if (!reduced) return;
      cancelAnimationFrame(raf);
      last = 0;
      raf = requestAnimationFrame(draw);
    };
    const observer = new ResizeObserver(() => {
      resize();
      redrawStill();
    });
    window.addEventListener(COLOR_MODE_CHANGED_EVENT, redrawStill);
    observer.observe(el);
    const io = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? true;
    });
    io.observe(el);
    resize();
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      io.disconnect();
      window.removeEventListener(COLOR_MODE_CHANGED_EVENT, redrawStill);
    };
  }, []);

  return (
    <canvas ref={canvas} className="thunder-field" data-testid="thunder-canvas" aria-hidden="true" />
  );
}
