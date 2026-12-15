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
}

/**
 * Subtle ambient particle overlay keyed to active dark themes (Midnight Snowfall,
 * Obsidian Stardust, Nord Frost, Emerald Fireflies, Ocean Motes, Crimson Embers, Cyber Sparks).
 * Always renders the static <canvas> element so SSR and client hydration match 100%.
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
    let currentRgb = "235, 240, 255";
    let driftUp = false;
    const motionMedia = window.matchMedia("(prefers-reduced-motion: reduce)");

    const resolveActive = (): { rgb: string | null; up: boolean } => {
      if (motionMedia.matches) return { rgb: null, up: false };
      const el = document.documentElement;
      const themeId = el.getAttribute("data-theme") || (el.classList.contains("midnight") ? "midnight" : "");
      const found = THEMES.find((t) => t.id === themeId);
      if (found) return { rgb: found.particleRgb, up: themeId === "ocean" || themeId === "emerald" || themeId === "crimson" };
      if (el.classList.contains("midnight")) return { rgb: "235, 240, 255", up: false };
      return { rgb: null, up: false };
    };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.min(54, Math.max(24, Math.floor((width * height) / 36_000)));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 0.7 + Math.random() * 1.35,
        vy: 0.16 + Math.random() * 0.4,
        vx: -0.14 + Math.random() * 0.28,
        alpha: 0.14 + Math.random() * 0.25,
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

    const tick = () => {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        p.y += driftUp ? -p.vy : p.vy;
        p.x += p.vx + Math.sin(p.y * 0.012) * 0.12;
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
        ctx.fillStyle = `rgba(${currentRgb}, ${p.alpha})`;
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    };

    const sync = () => {
      const { rgb, up } = resolveActive();
      if (!rgb) {
        stop();
        return;
      }
      currentRgb = rgb;
      driftUp = up;
      canvas.style.display = "block";
      if (!raf) {
        resize();
        raf = requestAnimationFrame(tick);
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
