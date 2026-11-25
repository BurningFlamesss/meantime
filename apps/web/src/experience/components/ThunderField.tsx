import { useEffect, useRef } from "react";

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

    const resize = () => {
      const r = el.getBoundingClientRect();
      w = r.width;
      h = r.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      el.width = w * dpr;
      el.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (!visible || document.hidden || now - last < 32) return;
      last = now;
      if (!w || !h) return;
      const t = reduced ? 1.4 : now * 0.00032;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      const power = energy.current ? 1.82 : 1.42;
      const totalStrands = 42;

      for (let strand = 0; strand < totalStrands; strand++) {
        const layer = strand / (totalStrands - 1);
        const phase = layer * Math.PI * 2;
        const isCoreStrand = strand % 4 === 0;
        const isCenterCore =
          strand === Math.floor(totalStrands / 2) ||
          strand === Math.floor(totalStrands / 2) - 4;
        const points: [number, number][] = [];

        for (let j = 0; j <= 240; j++) {
          const u = j / 240;
          const x = u * w;

          // Smooth continuous V-shape: dips low in the center to clear hero text,
          // swoops high up on the flanks where there is empty screen margin.
          // Hyperbolic smoothing ensures the vertex is continuous and rounded with zero stitch.
          const dist = (u - 0.5) * 2;
          const eps = 0.08;
          const norm = Math.sqrt(1 + eps) - Math.sqrt(eps);
          const smoothV = (Math.sqrt(dist * dist + eps) - Math.sqrt(eps)) / norm;

          // Dips down to h * 0.76 in the center (well beneath the CTA buttons),
          // rises up to h * 0.20 on the outer flanks.
          const yCenter = h * 0.76;
          const yEdge = h * 0.20;
          const baseline = yCenter - (yCenter - yEdge) * smoothV;

          // Continuous traveling waves flowing seamlessly without any center pinch
          const w1 = Math.sin(u * Math.PI * 3.4 - t * 2.3 + phase * 0.28) * h * 0.085;
          const w2 = Math.sin(u * 8.6 + t * 1.7 - phase * 0.4) * h * 0.045;
          const w3 = Math.cos(u * 17.2 - t * 3.0 + phase * 0.8) * h * 0.024;

          // High-frequency electric harmonics (micro-arcs)
          const ripple =
            (Math.sin(u * 68 - t * 4.8 + phase * 1.6) * 0.65 +
              Math.cos(u * 124 + t * 3.4 - phase * 2.2) * 0.35) *
            h *
            0.01;

          // Strand vertical dispersion across the electrical ribbon
          const ribbonSpread =
            (layer - 0.5) *
            (h * 0.13 + Math.sin(u * 4.8 - t * 1.2 + phase) * (h * 0.035));

          const y = baseline + (w1 + w2 + w3) * power + ribbonSpread + ripple * power;
          points.push([x, y]);
        }

        const path = () => {
          ctx.beginPath();
          points.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        };

        // Powerful luminous electric gradient
        const gradient = ctx.createLinearGradient(0, 0, w, 0);
        const baseOpacity = isCenterCore ? 0.96 : isCoreStrand ? 0.82 : 0.42;
        const boost = energy.current ? 1.25 : 1.0;
        const op = Math.min(1, baseOpacity * boost);

        gradient.addColorStop(0, "rgba(12, 137, 114, 0)");
        gradient.addColorStop(0.08, `rgba(16, 185, 129, ${op * 0.4})`);
        gradient.addColorStop(0.25, `rgba(52, 211, 153, ${op * 0.88})`);
        gradient.addColorStop(0.5, `rgba(167, 243, 208, ${op})`);
        gradient.addColorStop(0.72, `rgba(45, 212, 191, ${op * 0.92})`);
        gradient.addColorStop(0.9, `rgba(52, 211, 153, ${op * 0.7})`);
        gradient.addColorStop(1, "rgba(16, 185, 129, 0)");

        // Deep ambient bloom pass on core strands for electric power
        if (isCoreStrand) {
          path();
          ctx.strokeStyle = energy.current
            ? "rgba(52, 211, 153, 0.18)"
            : "rgba(16, 185, 129, 0.12)";
          ctx.lineWidth = isCenterCore ? 34 : 26;
          ctx.shadowColor = isCenterCore ? "#34d399" : "#10b981";
          ctx.shadowBlur = isCenterCore ? 44 : 34;
          ctx.stroke();
        }

        // Crisp luminous foreground filament pass
        path();
        ctx.strokeStyle = isCenterCore
          ? energy.current
            ? "#ecfdf5"
            : gradient
          : gradient;
        ctx.lineWidth = isCenterCore ? 2.6 : isCoreStrand ? 1.9 : 0.95;
        ctx.shadowColor = isCenterCore
          ? "#a7f3d0"
          : isCoreStrand
            ? "#34d399"
            : "#10b981";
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
