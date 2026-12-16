"use client";

import { useEffect, useRef } from "react";
import { THEMES } from "@/lib/appearance";

interface Particle {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  foreground: boolean;
  phase: number;
}

/**
 * Ambient canvas layer keyed to active themes:
 * - Snow/frost themes (`midnight`, `nord`): multi-depth crisp falling snowflakes
 *   plus a subtle accumulated frosted snowdrift ridge along the bottom edge.
 * - Other dark themes: themed ambient particles (stardust, fireflies, motes, embers, sparks).
 * Always renders the static <canvas> element so SSR and client hydration match cleanly.
 */
export function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let width = 0;
    let height = 0;
    let particles: Particle[] = [];
    let driftSpecks: Array<{ x: number; yOff: number; r: number; a: number }> = [];
    let currentRgb = "235, 240, 255";
    let driftUp = false;
    let showSnowBank = false;
    const motionMedia = window.matchMedia("(prefers-reduced-motion: reduce)");

    const resolveActive = (): { rgb: string | null; up: boolean; snowBank: boolean } => {
      if (motionMedia.matches) return { rgb: null, up: false, snowBank: false };
      const el = document.documentElement;
      const themeId = el.getAttribute("data-theme") || (el.classList.contains("midnight") ? "midnight" : "");
      const found = THEMES.find((t) => t.id === themeId);
      if (found) {
        return {
          rgb: found.particleRgb,
          up: themeId === "ocean" || themeId === "emerald" || themeId === "crimson",
          snowBank: themeId === "midnight" || themeId === "nord",
        };
      }
      if (el.classList.contains("midnight")) return { rgb: "235, 240, 255", up: false, snowBank: true };
      return { rgb: null, up: false, snowBank: false };
    };

    const ridgeHeightAt = (x: number, w: number): number => {
      const nx = x / Math.max(1, w);
      return (
        6.5 +
        Math.sin(nx * Math.PI * 3.1 + 0.4) * 2.4 +
        Math.sin(nx * Math.PI * 7.7 + 1.9) * 1.4 +
        Math.cos(nx * Math.PI * 14.3) * 0.7
      );
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const densityDivisor = showSnowBank ? 16_500 : 24_000;
      const count = Math.min(showSnowBank ? 105 : 70, Math.max(44, Math.floor((width * height) / densityDivisor)));
      particles = Array.from({ length: count }, (_, idx) => {
        const foreground = idx % 3 === 0;
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          r: foreground ? 1.85 + Math.random() * 1.45 : 0.95 + Math.random() * 1.05,
          vy: foreground ? 0.36 + Math.random() * 0.48 : 0.2 + Math.random() * 0.34,
          vx: -0.18 + Math.random() * 0.36,
          alpha: foreground ? 0.52 + Math.random() * 0.36 : 0.26 + Math.random() * 0.32,
          foreground,
          phase: Math.random() * Math.PI * 2,
        };
      });

      const speckCount = Math.min(48, Math.max(18, Math.floor(width / 36)));
      driftSpecks = Array.from({ length: speckCount }, () => ({
        x: Math.random() * width,
        yOff: 1.5 + Math.random() * 6,
        r: 0.7 + Math.random() * 1.1,
        a: 0.35 + Math.random() * 0.4,
      }));
    };

    const stop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      ctx.clearRect(0, 0, width, height);
      canvas.style.display = "none";
    };

    const drawBottomSnowBank = () => {
      if (!showSnowBank || width <= 0 || height <= 0) return;
      const step = Math.max(12, Math.floor(width / 96));

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let x = 0; x <= width + step; x += step) {
        const cx = Math.min(width, x);
        ctx.lineTo(cx, height - ridgeHeightAt(cx, width));
      }
      ctx.lineTo(width, height);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, height - 12, 0, height);
      grad.addColorStop(0, "rgba(218, 229, 250, 0.24)");
      grad.addColorStop(0.55, "rgba(232, 240, 255, 0.48)");
      grad.addColorStop(1, "rgba(242, 247, 255, 0.82)");
      ctx.fillStyle = grad;
      ctx.fill();

      // Subtle frosted rim highlight along the snow crest
      ctx.beginPath();
      for (let x = 0; x <= width + step; x += step) {
        const cx = Math.min(width, x);
        const py = height - ridgeHeightAt(cx, width);
        if (x === 0) ctx.moveTo(cx, py);
        else ctx.lineTo(cx, py);
      }
      ctx.strokeStyle = "rgba(255, 255, 255, 0.36)";
      ctx.lineWidth = 1;
      ctx.stroke();

      for (const s of driftSpecks) {
        const crestY = height - ridgeHeightAt(s.x, width);
        ctx.beginPath();
        ctx.arc(s.x, Math.min(height - 1, crestY + s.yOff * 0.45), s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${s.a})`;
        ctx.fill();
      }
      ctx.restore();
    };

    const tick = () => {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        p.y += driftUp ? -p.vy : p.vy;
        p.x += p.vx + Math.sin(p.y * 0.014 + p.phase) * 0.18;
        if (!driftUp && p.y > height + 4) {
          p.y = -4;
          p.x = Math.random() * width;
        } else if (driftUp && p.y < -4) {
          p.y = height + 4;
          p.x = Math.random() * width;
        }
        if (p.x < -4) p.x = width + 4;
        if (p.x > width + 4) p.x = -4;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        if (p.foreground) {
          ctx.shadowColor = `rgba(${currentRgb}, 0.65)`;
          ctx.shadowBlur = 4;
        } else {
          ctx.shadowBlur = 0;
        }
        ctx.fillStyle = `rgba(${currentRgb}, ${p.alpha})`;
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      drawBottomSnowBank();
      raf = requestAnimationFrame(tick);
    };

    const sync = () => {
      const { rgb, up, snowBank } = resolveActive();
      if (!rgb) {
        stop();
        return;
      }
      const bankChanged = showSnowBank !== snowBank;
      currentRgb = rgb;
      driftUp = up;
      showSnowBank = snowBank;
      canvas.style.display = "block";
      if (!raf || bankChanged) {
        resize();
        if (!raf) raf = requestAnimationFrame(tick);
      }
    };

    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    window.addEventListener("resize", resize);
    motionMedia.addEventListener("change", sync);

    return () => {
      stop();
      obs.disconnect();
      window.removeEventListener("resize", resize);
      motionMedia.removeEventListener("change", sync);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 pointer-events-none z-[5]"
      style={{ display: "none" }}
    />
  );
}
