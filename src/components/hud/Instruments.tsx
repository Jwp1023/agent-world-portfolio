"use client";

import { useEffect, useRef } from "react";
import { AGENTS } from "@/lib/agents/registry";

/** Radar with one blip per agent. Busy agents glow. */
export function Radar({ busy }: { busy: Set<string> }) {
  return (
    <svg viewBox="0 0 200 200" className="mx-auto aspect-square w-full max-w-40" aria-hidden>
      <defs>
        <linearGradient id="sweep" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#4cc9ff" stopOpacity="0" />
          <stop offset="100%" stopColor="#4cc9ff" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      {[90, 65, 40, 15].map((r) => (
        <circle key={r} cx="100" cy="100" r={r} fill="none" stroke="#4cc9ff" strokeOpacity="0.25" />
      ))}
      <line x1="10" y1="100" x2="190" y2="100" stroke="#4cc9ff" strokeOpacity="0.2" />
      <line x1="100" y1="10" x2="100" y2="190" stroke="#4cc9ff" strokeOpacity="0.2" />
      <g className="radar-sweep">
        <path d="M100 100 L190 100 A90 90 0 0 0 163.6 36.4 Z" fill="url(#sweep)" />
      </g>
      {AGENTS.map((a, i) => {
        const angle = (i / AGENTS.length) * Math.PI * 2 + 0.4;
        const r = 28 + ((i * 37) % 55);
        const on = busy.has(a.id);
        return (
          <circle
            key={a.id}
            cx={100 + r * Math.cos(angle)}
            cy={100 + r * Math.sin(angle)}
            r={on ? 3.5 : 2}
            fill={on ? "#e6f6ff" : "#4cc9ff"}
            opacity={on ? 1 : 0.5}
            className={on ? "blink" : undefined}
          />
        );
      })}
    </svg>
  );
}

/** Audio-style waveform that gets louder while agents work. */
export function Waveform({ level }: { level: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const levelRef = useRef(level);
  useEffect(() => {
    levelRef.current = level;
  }, [level]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let amp = 0.2;
    const draw = (t: number) => {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      amp += ((levelRef.current > 0 ? 1 : 0.18) - amp) * 0.05;
      const bars = 56;
      const bw = w / bars;
      for (let i = 0; i < bars; i++) {
        const x = i / bars;
        const v =
          Math.abs(Math.sin(x * 9 + t / 300) * 0.5 + Math.sin(x * 23 - t / 170) * 0.3 + Math.sin(x * 51 + t / 90) * 0.2) *
          Math.sin(x * Math.PI);
        const bh = Math.max(1.5, v * h * 0.9 * amp);
        ctx.fillStyle = `rgba(76,201,255,${0.35 + v * 0.6})`;
        ctx.fillRect(i * bw + 1, (h - bh) / 2, bw - 2, bh);
      }
      if (!reduced) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvasRef} className="h-14 w-full" aria-hidden />;
}
