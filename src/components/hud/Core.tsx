"use client";

import { useEffect, useRef } from "react";
import { AGENTS, AREAS } from "@/lib/agents/registry";
import type { AreaId } from "@/lib/agents/types";

/** Where each area's group of nodes sits around the core (degrees, 0 = right). */
const AREA_ANGLE: Record<AreaId, number> = { school: 215, office: 325, home: 90 };
const NODE_RADIUS = 238;
const SPREAD = 19;

function nodePositions() {
  const out: Record<string, { x: number; y: number }> = {};
  for (const area of AREAS) {
    const group = AGENTS.filter((a) => a.area === area.id);
    group.forEach((agent, i) => {
      const deg = AREA_ANGLE[area.id] + (i - (group.length - 1) / 2) * SPREAD;
      const rad = (deg * Math.PI) / 180;
      out[agent.id] = { x: 300 + NODE_RADIUS * Math.cos(rad), y: 300 + NODE_RADIUS * Math.sin(rad) };
    });
  }
  return out;
}
const POSITIONS = nodePositions();

export default function Core({
  busy,
  selected,
  onSelect,
}: {
  busy: Set<string>;
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const active = busy.size;
  return (
    <div className="relative h-full w-full">
      <Orb activity={active} />
      <svg viewBox="0 0 600 600" preserveAspectRatio="xMidYMid meet" className="absolute inset-0 h-full w-full">
        <defs>
          <radialGradient id="coreGlow">
            <stop offset="0%" stopColor="#4cc9ff" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#4cc9ff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="300" cy="300" r="200" fill="url(#coreGlow)" />

        {/* Rings */}
        <g className="spin-slow" fill="none" stroke="#4cc9ff">
          <circle cx="300" cy="300" r="168" strokeOpacity="0.35" strokeDasharray="2 6" />
          {Array.from({ length: 6 }, (_, i) => (
            <path
              key={i}
              d={arc(300, 300, 182, i * 60 + 8, i * 60 + 42)}
              strokeOpacity="0.55"
              strokeWidth="2"
            />
          ))}
        </g>
        <g className="spin-rev" stroke="#4cc9ff">
          {Array.from({ length: 90 }, (_, i) => {
            const a = (i * 4 * Math.PI) / 180;
            const long = i % 5 === 0;
            const r1 = 196;
            const r2 = long ? 206 : 201;
            return (
              <line
                key={i}
                x1={300 + r1 * Math.cos(a)}
                y1={300 + r1 * Math.sin(a)}
                x2={300 + r2 * Math.cos(a)}
                y2={300 + r2 * Math.sin(a)}
                strokeOpacity={long ? 0.7 : 0.3}
              />
            );
          })}
        </g>
        <g className="spin-fast" fill="none" stroke="#7dd3fc">
          <path d={arc(300, 300, 150, 0, 70)} strokeOpacity="0.6" strokeWidth="1.5" />
          <path d={arc(300, 300, 150, 180, 250)} strokeOpacity="0.6" strokeWidth="1.5" />
        </g>
        <circle cx="300" cy="300" r="222" fill="none" stroke="#4cc9ff" strokeOpacity="0.12" />

        {/* Area labels */}
        {AREAS.map((area) => {
          const rad = (AREA_ANGLE[area.id] * Math.PI) / 180;
          const r = area.id === "home" ? 292 : 286;
          return (
            <text
              key={area.id}
              x={300 + r * Math.cos(rad)}
              y={300 + r * Math.sin(rad) + 4}
              textAnchor="middle"
              className="hud-label"
              fill="#8fdcff"
              style={{ fontSize: 11 }}
            >
              {area.name.toUpperCase()}
            </text>
          );
        })}

        {/* Beams from busy agents to the core */}
        {AGENTS.filter((a) => busy.has(a.id)).map((a) => (
          <line
            key={`beam-${a.id}`}
            x1={POSITIONS[a.id].x}
            y1={POSITIONS[a.id].y}
            x2="300"
            y2="300"
            stroke="#7dd3fc"
            strokeWidth="1.5"
            className="beam"
            strokeOpacity="0.8"
          />
        ))}

        {/* Agent nodes */}
        {AGENTS.map((agent) => {
          const { x, y } = POSITIONS[agent.id];
          const isBusy = busy.has(agent.id);
          const isSelected = selected === agent.id;
          return (
            <g
              key={agent.id}
              role="button"
              tabIndex={0}
              aria-label={`Open ${agent.name}`}
              className="cursor-pointer outline-none"
              onClick={() => onSelect(agent.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(agent.id);
                }
              }}
            >
              {isBusy && <circle cx={x} cy={y} r="20" fill="none" stroke="#7dd3fc" className="node-pulse" />}
              <circle
                cx={x}
                cy={y}
                r="21"
                fill={isSelected ? "rgba(76,201,255,0.28)" : "rgba(6,22,49,0.9)"}
                stroke="#4cc9ff"
                strokeWidth={isSelected ? 2.5 : 1.2}
                strokeOpacity={isBusy || isSelected ? 1 : 0.6}
              />
              <text x={x} y={y + 4} textAnchor="middle" fill="#e6f6ff" style={{ fontSize: 11, fontFamily: "var(--font-geist-mono)", fontWeight: 700 }}>
                {agent.code}
              </text>
              <text x={x} y={y + 36} textAnchor="middle" fill="#8fdcff" style={{ fontSize: 10, fontFamily: "var(--font-geist-mono)" }}>
                {agent.name}
              </text>
            </g>
          );
        })}

        {/* Core readout */}
        <rect x="222" y="278" width="156" height="46" rx="4" fill="rgba(2,10,28,0.55)" />
        <text x="300" y="296" textAnchor="middle" fill="#e6f6ff" className="hud-glow" style={{ fontSize: 15, letterSpacing: 6, fontFamily: "var(--font-geist-mono)", fontWeight: 700 }}>
          CORE
        </text>
        <text x="300" y="316" textAnchor="middle" fill="#8fdcff" style={{ fontSize: 10, letterSpacing: 3, fontFamily: "var(--font-geist-mono)" }}>
          {active ? `${active} AGENT${active > 1 ? "S" : ""} ACTIVE` : "ALL SYSTEMS IDLE"}
        </text>
      </svg>
    </div>
  );
}

function arc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const s = (startDeg * Math.PI) / 180;
  const e = (endDeg * Math.PI) / 180;
  const large = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${cx + r * Math.cos(s)} ${cy + r * Math.sin(s)} A ${r} ${r} 0 ${large} 1 ${cx + r * Math.cos(e)} ${cy + r * Math.sin(e)}`;
}

/** A rotating sphere of glowing points drawn on a canvas. */
function Orb({ activity }: { activity: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activityRef = useRef(activity);
  useEffect(() => {
    activityRef.current = activity;
  }, [activity]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const N = 650;
    const points = Array.from({ length: N }, (_, i) => {
      const y = 1 - (i / (N - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const theta = i * Math.PI * (3 - Math.sqrt(5));
      return [Math.cos(theta) * r, y, Math.sin(theta) * r] as const;
    });

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let angle = 0;
    let energy = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      const target = Math.min(1, activityRef.current / 2);
      energy += (target - energy) * 0.04;
      angle += dt * (0.00018 + energy * 0.0007);

      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const size = Math.min(w, h);
      const radius = size * 0.2 * (1 + energy * 0.04 * Math.sin(now / 180));
      const cx = w / 2;
      const cy = h / 2;

      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 1.4);
      glow.addColorStop(0, `rgba(60,170,255,${0.22 + energy * 0.2})`);
      glow.addColorStop(1, "rgba(60,170,255,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.4, 0, Math.PI * 2);
      ctx.fill();

      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const tilt = 0.35;
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);
      for (const [px, py, pz] of points) {
        const x1 = px * cosA + pz * sinA;
        const z1 = -px * sinA + pz * cosA;
        const y2 = py * cosT - z1 * sinT;
        const z2 = py * sinT + z1 * cosT;
        const depth = (z2 + 1) / 2;
        const scale = 1 / (1.8 - z2 * 0.5);
        const sx = cx + x1 * radius * scale * 1.3;
        const sy = cy + y2 * radius * scale * 1.3;
        ctx.fillStyle = `rgba(${150 + depth * 100},${215 + depth * 40},255,${0.15 + depth * 0.75})`;
        const dot = 0.6 + depth * 1.3;
        ctx.fillRect(sx - dot / 2, sy - dot / 2, dot, dot);
      }
      if (!reduced) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-hidden />;
}
