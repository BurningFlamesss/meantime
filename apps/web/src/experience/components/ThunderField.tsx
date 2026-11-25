import { useEffect, useRef } from "react";

const SAMPLE_INTERVALS = 240;
const SAMPLE_COUNT = SAMPLE_INTERVALS + 1;
const STRAND_COUNT = 42;
const TAU = Math.PI * 2;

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
    let visible = true;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Geometry that only depends on the canvas size. Keeping it out of the
    // per-frame loop avoids rebuilding 42 identical baselines every frame.
    const xs = new Float64Array(SAMPLE_COUNT);
    const baselines = new Float64Array(SAMPLE_COUNT);
    const ys = new Float64Array(SAMPLE_COUNT);

    // Six travelling harmonics, sampled once per frame and shared by every
    // strand. Per-strand phase shifts are applied with the angle-addition
    // identity, so the visual curve is the same without ~60k sin/cos calls.
    const baseSin = new Float64Array(6 * SAMPLE_COUNT);
    const baseCos = new Float64Array(6 * SAMPLE_COUNT);
    const off1 = SAMPLE_COUNT;
    const off2 = 2 * SAMPLE_COUNT;
    const off3 = 3 * SAMPLE_COUNT;
    const off4 = 4 * SAMPLE_COUNT;
    const off5 = 5 * SAMPLE_COUNT;

    // phase_i = layer * TAU * multiplier_i; fixed for the component lifetime.
    const phaseSin = new Float64Array(6 * STRAND_COUNT);
    const phaseCos = new Float64Array(6 * STRAND_COUNT);
    const phaseMultipliers = [0.28, -0.4, 0.8, 1.6, -2.2, 1];
    for (let strand = 0; strand < STRAND_COUNT; strand++) {
      const layer = strand / (STRAND_COUNT - 1);
      const phase = layer * TAU;
      for (let i = 0; i < phaseMultipliers.length; i++) {
        const shifted = phase * (phaseMultipliers[i] ?? 0);
        phaseSin[i * STRAND_COUNT + strand] = Math.sin(shifted);
        phaseCos[i * STRAND_COUNT + strand] = Math.cos(shifted);
      }
    }

    let gradients = new Map<string, CanvasGradient>();

    const resize = () => {
      const r = el.getBoundingClientRect();
      w = r.width;
      h = r.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      el.width = w * dpr;
      el.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      gradients = new Map();

      for (let j = 0; j < SAMPLE_COUNT; j++) {
        const u = j / SAMPLE_INTERVALS;
        xs[j] = u * w;
        const dist = (u - 0.5) * 2;
        const eps = 0.08;
        const norm = Math.sqrt(1 + eps) - Math.sqrt(eps);
        const smoothV = (Math.sqrt(dist * dist + eps) - Math.sqrt(eps)) / norm;
        const yCenter = h * 0.76;
        const yEdge = h * 0.2;
        baselines[j] = yCenter - (yCenter - yEdge) * smoothV;
      }
    };

    const gradientFor = (kind: "center" | "core" | "soft", boost: number) => {
      const key = `${kind}:${boost}`;
      const cached = gradients.get(key);
      if (cached) return cached;
      const baseOpacity = kind === "center" ? 0.96 : kind === "core" ? 0.82 : 0.42;
      const op = Math.min(1, baseOpacity * boost);
      const gradient = ctx.createLinearGradient(0, 0, w, 0);
      gradient.addColorStop(0, "rgba(12, 137, 114, 0)");
      gradient.addColorStop(0.08, `rgba(16, 185, 129, ${op * 0.4})`);
      gradient.addColorStop(0.25, `rgba(52, 211, 153, ${op * 0.88})`);
      gradient.addColorStop(0.5, `rgba(167, 243, 208, ${op})`);
      gradient.addColorStop(0.72, `rgba(45, 212, 191, ${op * 0.92})`);
      gradient.addColorStop(0.9, `rgba(52, 211, 153, ${op * 0.7})`);
      gradient.addColorStop(1, "rgba(16, 185, 129, 0)");
      gradients.set(key, gradient);
      return gradient;
    };

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (!visible || document.hidden || now - last < 32) return;
      last = now;
      if (!w || !h) return;
      const t = reduced ? 1.4 : now * 0.00032;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      const powered = energy.current;
      const power = powered ? 1.82 : 1.42;

      for (let j = 0; j < SAMPLE_COUNT; j++) {
        const u = j / SAMPLE_INTERVALS;
        const a0 = u * Math.PI * 3.4 - t * 2.3;
        const a1 = u * 8.6 + t * 1.7;
        const a2 = u * 17.2 - t * 3;
        const a3 = u * 68 - t * 4.8;
        const a4 = u * 124 + t * 3.4;
        const a5 = u * 4.8 - t * 1.2;
        baseSin[j] = Math.sin(a0);
        baseCos[j] = Math.cos(a0);
        baseSin[off1 + j] = Math.sin(a1);
        baseCos[off1 + j] = Math.cos(a1);
        baseSin[off2 + j] = Math.sin(a2);
        baseCos[off2 + j] = Math.cos(a2);
        baseSin[off3 + j] = Math.sin(a3);
        baseCos[off3 + j] = Math.cos(a3);
        baseSin[off4 + j] = Math.sin(a4);
        baseCos[off4 + j] = Math.cos(a4);
        baseSin[off5 + j] = Math.sin(a5);
        baseCos[off5 + j] = Math.cos(a5);
      }

      for (let strand = 0; strand < STRAND_COUNT; strand++) {
        const layer = strand / (STRAND_COUNT - 1);
        const isCoreStrand = strand % 4 === 0;
        const isCenterCore =
          strand === Math.floor(STRAND_COUNT / 2) ||
          strand === Math.floor(STRAND_COUNT / 2) - 4;
        const p0 = strand;
        const p1 = STRAND_COUNT + strand;
        const p2 = 2 * STRAND_COUNT + strand;
        const p3 = 3 * STRAND_COUNT + strand;
        const p4 = 4 * STRAND_COUNT + strand;
        const p5 = 5 * STRAND_COUNT + strand;
        const s0 = phaseSin[p0] ?? 0;
        const c0 = phaseCos[p0] ?? 0;
        const s1 = phaseSin[p1] ?? 0;
        const c1 = phaseCos[p1] ?? 0;
        const s2 = phaseSin[p2] ?? 0;
        const c2 = phaseCos[p2] ?? 0;
        const s3 = phaseSin[p3] ?? 0;
        const c3 = phaseCos[p3] ?? 0;
        const s4 = phaseSin[p4] ?? 0;
        const c4 = phaseCos[p4] ?? 0;
        const s5 = phaseSin[p5] ?? 0;
        const c5 = phaseCos[p5] ?? 0;
        const spreadH = (layer - 0.5) * h * 0.13;
        const spreadWave = (layer - 0.5) * h * 0.035;

        for (let j = 0; j < SAMPLE_COUNT; j++) {
          const b0 = baseSin[j] ?? 0;
          const d0 = baseCos[j] ?? 0;
          const b1 = baseSin[off1 + j] ?? 0;
          const d1 = baseCos[off1 + j] ?? 0;
          const b2 = baseSin[off2 + j] ?? 0;
          const d2 = baseCos[off2 + j] ?? 0;
          const b3 = baseSin[off3 + j] ?? 0;
          const d3 = baseCos[off3 + j] ?? 0;
          const b4 = baseSin[off4 + j] ?? 0;
          const d4 = baseCos[off4 + j] ?? 0;
          const b5 = baseSin[off5 + j] ?? 0;
          const d5 = baseCos[off5 + j] ?? 0;
          const w1 = (b0 * c0 + d0 * s0) * h * 0.085;
          const w2 = (b1 * c1 + d1 * s1) * h * 0.045;
          const w3 = (d2 * c2 - b2 * s2) * h * 0.024;
          const ripple =
            ((b3 * c3 + d3 * s3) * 0.65 + (d4 * c4 - b4 * s4) * 0.35) * h * 0.01;
          const ribbon = spreadH + (b5 * c5 + d5 * s5) * spreadWave;
          ys[j] =
            (baselines[j] ?? 0) +
            (w1 + w2 + w3) * power +
            ribbon +
            ripple * power;
        }

        ctx.beginPath();
        ctx.moveTo(xs[0] ?? 0, ys[0] ?? 0);
        for (let j = 1; j < SAMPLE_COUNT; j++) ctx.lineTo(xs[j] ?? 0, ys[j] ?? 0);

        const boost = powered ? 1.25 : 1;
        const kind = isCenterCore ? "center" : isCoreStrand ? "core" : "soft";
        const gradient = gradientFor(kind, boost);

        if (isCoreStrand) {
          ctx.strokeStyle = powered ? "rgba(52, 211, 153, 0.18)" : "rgba(16, 185, 129, 0.12)";
          ctx.lineWidth = isCenterCore ? 34 : 26;
          ctx.shadowColor = isCenterCore ? "#34d399" : "#10b981";
          ctx.shadowBlur = isCenterCore ? 44 : 34;
          ctx.stroke();
        }

        ctx.strokeStyle = isCenterCore && powered ? "#ecfdf5" : gradient;
        ctx.lineWidth = isCenterCore ? 2.6 : isCoreStrand ? 1.9 : 0.95;
        ctx.shadowColor = isCenterCore ? "#a7f3d0" : isCoreStrand ? "#34d399" : "#10b981";
        ctx.shadowBlur = isCenterCore ? 24 : isCoreStrand ? 15 : 6;
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
      ctx.globalCompositeOperation = "source-over";
      if (reduced) cancelAnimationFrame(raf);
    };

    const observer = new ResizeObserver(() => {
      resize();
      if (reduced) {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(draw);
      }
    });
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
    };
  }, []);

  return (
    <canvas
      ref={canvas}
      className="thunder-field"
      data-testid="thunder-canvas"
      aria-label="Flowing emerald and cyan electrical waves"
    />
  );
}