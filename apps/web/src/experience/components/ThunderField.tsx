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
      const t = reduced ? 1.4 : now * 0.00028;
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      const power = energy.current ? 1.55 : 1.23;
      for (let strand = 0; strand < 34; strand++) {
        const layer = strand / 33;
        const phase = layer * Math.PI * 2;
        const points: [number, number][] = [];
        for (let j = 0; j <= 220; j++) {
          const u = j / 220;
          const x = u * w;
          const edge = Math.pow(Math.abs(u - 0.5) * 2, 0.5);
          const wave =
            Math.sin(u * Math.PI * 4.3 + t + phase * 0.18) * h * 0.16 +
            Math.sin(u * 16 - t * 0.8 + phase) * h * 0.067;
          const ripple = Math.sin(u * 145 + t * 2 + phase) * Math.sin(u * 73 - t + phase) * h * 0.006;
          const y =
            h * 0.52 +
            wave * edge * power +
            Math.sin(u * 20 + t + phase) * 20 * edge +
            (layer - 0.5) * 40 * (0.25 + edge) +
            ripple;
          points.push([x, y]);
        }
        const path = () => {
          ctx.beginPath();
          points.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        };
        const gradient = ctx.createLinearGradient(0, 0, w, 0);
        const opacity = strand % 5 === 0 ? 0.9 : 0.32;
        gradient.addColorStop(0, `rgba(12,137,114,${opacity * 0.1})`);
        gradient.addColorStop(0.16, `rgba(20,218,163,${opacity})`);
        gradient.addColorStop(0.44, `rgba(104,255,205,${opacity * 0.8})`);
        gradient.addColorStop(0.65, `rgba(32,204,220,${opacity * 0.6})`);
        gradient.addColorStop(0.88, `rgba(87,239,200,${opacity})`);
        gradient.addColorStop(1, "rgba(16,185,129,0)");
        if (strand % 5 === 0) {
          path();
          ctx.strokeStyle = "rgba(16,185,129,.08)";
          ctx.lineWidth = 23;
          ctx.shadowColor = "#10b981";
          ctx.shadowBlur = 29;
          ctx.stroke();
        }
        path();
        ctx.strokeStyle = gradient;
        ctx.lineWidth = strand % 5 === 0 ? 1.75 : 0.8;
        ctx.shadowColor = strand % 3 === 0 ? "#92ffe2" : "#10b981";
        ctx.shadowBlur = strand % 5 === 0 ? 15 : 3;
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
