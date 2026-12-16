"use client";
/* ============================================================================
   The living VEILORA emblem — a custom 2D-canvas 3D trefoil knot renderer.
   No WebGL dependency: metallic ribbon shading + amethyst inner glow, drift
   particles, state-reactive pulse (via the `veilora:effect` window event),
   reduced-motion static frame, DPR capped, paused offscreen / hidden tab.
   Never blocks core financial operations: purely decorative layer.
   ============================================================================ */

import { useEffect, useRef } from "react";

interface Particle { x: number; y: number; vy: number; a: number; tw: number; }

export function KnotCanvas({ height = 420, interactive = false }: { height?: number; interactive?: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const pulseRef = useRef(0);
  const mouseRef = useRef({ x: 0.5, y: 0.5 });

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let visible = true;
    let running = false;
    let W = 0; let H = 0; let dpr = 1;
    const N = 720;
    const pts: { x: number; y: number; z: number }[] = new Array(N);
    for (let i = 0; i < N; i++) {
      const t = (i / N) * Math.PI * 2;
      // trefoil parametric curve
      pts[i] = { x: Math.sin(t) + 2 * Math.sin(2 * t), y: Math.cos(t) - 2 * Math.cos(2 * t), z: -Math.sin(3 * t) };
    }
    const parts: Particle[] = Array.from({ length: 64 }, () => ({
      x: Math.random(), y: Math.random(), vy: 0.0004 + Math.random() * 0.0012, a: 0.05 + Math.random() * 0.22, tw: Math.random() * Math.PI * 2,
    }));

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let angle = 0.6;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = Math.max(1, Math.floor(rect.width));
      H = Math.max(1, Math.floor(rect.height));
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const draw = (dt: number) => {
      const motion = !reduced.matches;
      if (motion) angle += dt * 0.00028;
      const pulse = pulseRef.current;
      pulseRef.current = Math.max(0, pulse * 0.965 - 0.0006);
      const mx = (mouseRef.current.x - 0.5) * 0.5;
      const my = (mouseRef.current.y - 0.5) * 0.35;

      ctx.clearRect(0, 0, W, H);
      const cx = W / 2; const cy = H / 2;
      const unit = Math.min(W, H) * 0.155;

      /* particles */
      for (const p of parts) {
        if (motion) {
          p.y -= p.vy * dt * 0.06;
          if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
          p.tw += dt * 0.002;
        }
        const alpha = p.a * (0.6 + 0.4 * Math.sin(p.tw)) + pulse * 0.18;
        ctx.fillStyle = `rgba(139, 92, 246, ${alpha.toFixed(3)})`;
        const r = 1 + Math.sin(p.tw) * 0.6;
        ctx.beginPath();
        ctx.arc(p.x * W, p.y * H, r, 0, Math.PI * 2);
        ctx.fill();
      }

      /* project knot */
      const rotY = angle + mx;
      const rotX = 0.62 + my;
      const cosY = Math.cos(rotY); const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX); const sinX = Math.sin(rotX);
      const proj: { sx: number; sy: number; z: number }[] = new Array(N);
      for (let i = 0; i < N; i++) {
        const p = pts[i];
        const x1 = p.x * cosY - p.z * sinY;
        const z1 = p.x * sinY + p.z * cosY;
        const y1 = p.y * cosX - z1 * sinX;
        const z2 = p.y * sinX + z1 * cosX;
        const f = 4.2 / (4.2 - z2 * 0.55);
        proj[i] = { sx: cx + x1 * unit * f, sy: cy + y1 * unit * f, z: z2 };
      }

      /* glow pass */
      const glowBlur = 16 + pulse * 26;
      ctx.lineCap = "round";
      ctx.shadowColor = "rgba(139, 92, 246, 0.85)";
      ctx.strokeStyle = `rgba(139, 92, 246, ${0.16 + pulse * 0.3})`;
      ctx.lineWidth = 15;
      ctx.shadowBlur = glowBlur;
      for (let i = 0; i < N; i += 4) {
        const a = proj[i]; const b = proj[(i + 4) % N];
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
      }
      ctx.shadowBlur = 0;

      /* metal ribbon pass — per-segment depth shading */
      for (let i = 0; i < N; i++) {
        const a = proj[i]; const b = proj[(i + 1) % N];
        const depth = (a.z + b.z) / 2; // -1.4..1.4
        const shade = Math.max(0, Math.min(1, (depth + 1.5) / 3));
        const rC = Math.round(96 + shade * 148);
        const gC = Math.round(102 + shade * 140);
        const bC = Math.round(126 + shade * 122);
        ctx.strokeStyle = `rgb(${rC},${gC},${bC})`;
        ctx.lineWidth = (4.6 + shade * 5.4) * (0.72 + 0.38 * (4.2 / (4.2 - depth * 0.55)));
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
      }

      /* violet core interruption */
      const seg = Math.floor(N / 3);
      ctx.shadowColor = "rgba(185, 160, 255, 0.9)";
      ctx.shadowBlur = 12 + pulse * 18;
      ctx.strokeStyle = `rgba(185, 160, 255, ${0.75 + pulse * 0.25})`;
      ctx.lineWidth = 6.4;
      for (let k = 0; k < 3; k++) {
        for (let i = k * seg; i < k * seg + 26; i += 2) {
          const a = proj[i]; const b = proj[(i + 2) % N];
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.stroke();
        }
      }
      ctx.shadowBlur = 0;
    };

    const loop = (ts: number) => {
      let last = 0;
      const frame = (t: number) => {
        const dt = Math.min(50, t - (last || t));
        last = t;
        if (visible && !document.hidden) draw(dt);
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
      void ts;
    };

    const start = () => {
      if (!running) { running = true; raf = requestAnimationFrame(loop); }
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    resize();
    draw(16); // static first frame (fallback even without motion)
    start();

    const io = new IntersectionObserver((entries) => {
      visible = entries[0]?.isIntersecting ?? true;
      if (!visible) stop(); else start();
    }, { threshold: 0.02 });
    io.observe(canvas);

    const onEffect = (e: Event) => {
      const d = (e as CustomEvent).detail as { strength?: number } | undefined;
      pulseRef.current = Math.min(2.2, pulseRef.current + (d?.strength ?? 1) * 0.9);
    };
    const onResize = () => { resize(); draw(16); };
    const onMove = (e: MouseEvent) => {
      if (!interactive) return;
      const rect = canvas.getBoundingClientRect();
      mouseRef.current = { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
    };

    window.addEventListener("veilora:effect", onEffect);
    window.addEventListener("resize", onResize);
    canvas.addEventListener("pointermove", onMove);

    return () => {
      stop();
      io.disconnect();
      window.removeEventListener("veilora:effect", onEffect);
      window.removeEventListener("resize", onResize);
      canvas.removeEventListener("pointermove", onMove);
    };
  }, [interactive]);

  return (
    <canvas
      ref={ref}
      style={{ width: "100%", height, display: "block", borderRadius: "var(--r-lg)" }}
      role="img"
      aria-label="VEILORA emblem: three interwoven metallic loops lit by amethyst light"
    />
  );
}
