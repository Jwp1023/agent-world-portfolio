"use client";

import { useRef, useState } from "react";

/**
 * Charts agents draw inside a chat. An agent writes a fenced ```chart block with a small JSON spec
 * (see CHART_SPEC_HELP in src/lib/server/claude-code.ts) and this renders it as an SVG with hover
 * readouts, a legend, and a table view. Plain code: no chart library, no extra tokens.
 */

export type ChartType = "line" | "area" | "bar" | "hbar" | "stacked" | "pie" | "donut" | "scatter";
export type ValueFormat = "number" | "percent" | "currency" | "compact" | "multiple";

type Series = { name: string; data: (number | null)[] | [number, number][] };

export type ChartSpec = {
  type: ChartType;
  title?: string;
  subtitle?: string;
  source?: string;
  x?: (string | number)[];
  series: Series[];
  format?: ValueFormat;
  xFormat?: ValueFormat;
  decimals?: number;
  yLabel?: string;
  xLabel?: string;
};

// Categorical slots, fixed order, stepped for the dark HUD surface (validated: CVD + contrast).
const COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
const TYPES: ChartType[] = ["line", "area", "bar", "hbar", "stacked", "pie", "donut", "scatter"];

const W = 640;
const H = 280;
const PAD = { top: 14, right: 18, bottom: 34, left: 58 };

/** Parses an agent's chart block. Returns an error string for a half-streamed or bad spec. */
export function parseChart(source: string): ChartSpec | string {
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch {
    return "parse";
  }
  if (!raw || typeof raw !== "object") return "The chart spec must be a JSON object.";
  const o = raw as Record<string, unknown>;
  const type = (typeof o.type === "string" ? o.type.toLowerCase() : "line") as ChartType;
  if (!TYPES.includes(type)) return `Unknown chart type "${String(o.type)}".`;
  let series = Array.isArray(o.series) ? o.series : null;
  // Shorthand: {"type":"bar","x":[...],"data":[...]} for one series.
  if (!series && Array.isArray(o.data)) series = [{ name: typeof o.title === "string" ? o.title : "Value", data: o.data }];
  if (!series?.length) return "The chart has no series.";
  const clean: Series[] = [];
  for (const [i, s] of series.slice(0, 8).entries()) {
    if (!s || typeof s !== "object" || !Array.isArray((s as Series).data)) return "Each series needs a data array.";
    const name = typeof (s as Series).name === "string" ? (s as Series).name : `Series ${i + 1}`;
    const data = (s as Series).data.map((d: unknown) =>
      Array.isArray(d) ? [num(d[0]), num(d[1])] : num(d),
    ) as Series["data"];
    clean.push({ name, data });
  }
  return {
    type,
    title: str(o.title),
    subtitle: str(o.subtitle),
    source: str(o.source),
    x: Array.isArray(o.x) ? o.x.map((v) => (typeof v === "number" ? v : String(v))) : undefined,
    series: clean,
    format: fmtName(o.format),
    xFormat: fmtName(o.xFormat),
    decimals: typeof o.decimals === "number" ? Math.max(0, Math.min(4, o.decimals)) : undefined,
    yLabel: str(o.yLabel),
    xLabel: str(o.xLabel),
  };
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v : undefined;
}
function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[,$%]/g, "")) : NaN;
  return Number.isFinite(n) ? n : null;
}
function fmtName(v: unknown): ValueFormat | undefined {
  return ["number", "percent", "currency", "compact", "multiple"].includes(v as string) ? (v as ValueFormat) : undefined;
}

export function formatValue(v: number | null | undefined, format: ValueFormat = "number", decimals?: number): string {
  if (v == null || !Number.isFinite(v)) return "–";
  const d = decimals ?? (Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);
  const fixed = (n: number, dd = d, min = decimals ?? 0) =>
    n.toLocaleString("en-US", { minimumFractionDigits: Math.min(min, dd), maximumFractionDigits: dd });
  const compact = (n: number) => {
    const a = Math.abs(n);
    for (const [div, s] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
      if (a >= div) return `${fixed(n / div, decimals ?? (a / div >= 100 ? 0 : 1))}${s}`;
    }
    return fixed(n);
  };
  switch (format) {
    case "percent":
      return `${fixed(v)}%`;
    case "currency":
      return `${v < 0 ? "-" : ""}$${Math.abs(v) >= 1e4 ? compact(Math.abs(v)) : fixed(Math.abs(v), decimals ?? 2, decimals ?? (Math.abs(v) < 100 ? 2 : 0))}`;
    case "compact":
      return compact(v);
    case "multiple":
      return `${fixed(v, decimals ?? 1)}x`;
    default:
      return Math.abs(v) >= 1e6 ? compact(v) : fixed(v);
  }
}

/** Round axis ticks covering [min, max]. */
function niceTicks(min: number, max: number, count = 5): number[] {
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let t = start; t <= max + step * 0.5; t += step) ticks.push(Number(t.toPrecision(12)));
  if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
  return ticks;
}

type Hover = { title: string; rows: { name: string; value: string; color: string }[] } | null;

export function Chart({ spec }: { spec: ChartSpec }) {
  const [table, setTable] = useState(false);
  const [hover, setHover] = useState<Hover>(null);
  const box = useRef<HTMLDivElement>(null);
  const fmt = (v: number | null | undefined) => formatValue(v, spec.format, spec.decimals);
  const multi = spec.series.length > 1;

  const [pos, setPos] = useState({ x: 0, y: 0, w: 400 });
  const Part = spec.type === "pie" || spec.type === "donut" ? Pie : spec.type === "scatter" ? Scatter : spec.type === "hbar" ? HBars : Cartesian;
  const body = <Part spec={spec} fmt={fmt} onHover={setHover} />;

  const legend =
    spec.type === "pie" || spec.type === "donut"
      ? (spec.x ?? []).map((name, i) => ({ name: String(name), color: COLORS[i % COLORS.length] })).slice(0, 8)
      : multi
        ? spec.series.map((s, i) => ({ name: s.name, color: COLORS[i] }))
        : [];

  return (
    <figure className="chat-chart not-prose my-2 rounded border border-cyan-400/20 bg-[#061630]/80 p-3">
      <div className="mb-1 flex items-start justify-between gap-3">
        <div className="min-w-0">
          {spec.title && <figcaption className="text-[13px] font-semibold text-cyan-50">{spec.title}</figcaption>}
          {spec.subtitle && <p className="text-[11px] text-cyan-200/60">{spec.subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={() => setTable((t) => !t)}
          className="shrink-0 rounded border border-cyan-400/25 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-cyan-200/70 hover:bg-cyan-400/10"
        >
          {table ? "Chart" : "Table"}
        </button>
      </div>
      {legend.length > 0 && !table && (
        <ul className="mb-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-cyan-100/80">
          {legend.map((l) => (
            <li key={l.name} className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} aria-hidden />
              {l.name}
            </li>
          ))}
        </ul>
      )}
      {table ? (
        <DataTable spec={spec} fmt={fmt} />
      ) : (
        <div
          ref={box}
          className="relative"
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            if (!box.current) return;
            const r = box.current.getBoundingClientRect();
            setPos({ x: e.clientX - r.left, y: e.clientY - r.top, w: r.width });
          }}
        >
          {body}
          {hover && (
            <div
              className="pointer-events-none absolute z-10 min-w-[120px] rounded border border-cyan-300/30 bg-[#020a1c]/95 px-2 py-1.5 text-[11px] text-cyan-50 shadow-lg"
              style={{
                left: Math.max(0, Math.min(pos.x + 12, pos.w - 150)),
                top: Math.max(pos.y - 10, 0),
              }}
            >
              <div className="mb-0.5 font-semibold">{hover.title}</div>
              {hover.rows.map((r) => (
                <div key={r.name} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-cyan-100/80">
                    <span className="inline-block h-2 w-2 rounded-sm" style={{ background: r.color }} aria-hidden />
                    {r.name}
                  </span>
                  <span className="font-mono">{r.value}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {spec.source && <p className="mt-1 text-[10px] text-cyan-200/50">Source: {spec.source}</p>}
    </figure>
  );
}

type PartProps = { spec: ChartSpec; fmt: (v: number | null | undefined) => string; onHover: (h: Hover) => void };

function values(s: Series): (number | null)[] {
  return s.data.map((d) => (Array.isArray(d) ? d[1] : d));
}

function labelsFor(spec: ChartSpec): string[] {
  const n = Math.max(...spec.series.map((s) => s.data.length));
  return Array.from({ length: n }, (_, i) => {
    const v = spec.x?.[i];
    if (v == null) return String(i + 1);
    return typeof v === "number" && spec.xFormat ? formatValue(v, spec.xFormat) : String(v);
  });
}

/** Axis labels only carry the decimals the tick step needs ($200, not $200.00). */
function tickFmt(spec: ChartSpec, ticks: number[], format = spec.format): (v: number) => string {
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
  const big = Math.max(...ticks.map(Math.abs));
  const decimals = format === "compact" || (format !== "percent" && format !== "multiple" && big >= 1e6) ? undefined : Math.max(0, Math.min(3, -Math.floor(Math.log10(step) + 1e-9)));
  return (v) => formatValue(v, format, decimals);
}

function Axis({ ticks, y, fmt, label }: { ticks: number[]; y: (v: number) => number; fmt: (v: number) => string; label?: string }) {
  return (
    <g>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? "rgba(160,215,255,0.45)" : "rgba(76,201,255,0.12)"} />
          <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize="11" fill="rgba(190,230,255,0.65)">
            {fmt(t)}
          </text>
        </g>
      ))}
      {label && (
        <text transform={`translate(12 ${(PAD.top + H - PAD.bottom) / 2}) rotate(-90)`} textAnchor="middle" fontSize="11" fill="rgba(190,230,255,0.55)">
          {label}
        </text>
      )}
    </g>
  );
}

/** Line, area, grouped bar and stacked bar over shared categories. */
function Cartesian({ spec, fmt, onHover }: PartProps) {
  const [active, setActive] = useState<number | null>(null);
  const labels = labelsFor(spec);
  const n = labels.length;
  const series = spec.series.map(values);
  const isBar = spec.type === "bar" || spec.type === "stacked";
  const stacked = spec.type === "stacked";
  const all: number[] = [];
  if (stacked) {
    for (let i = 0; i < n; i++) {
      let pos = 0;
      let neg = 0;
      for (const s of series) {
        const v = s[i] ?? 0;
        if (v >= 0) pos += v;
        else neg += v;
      }
      all.push(pos, neg);
    }
  } else for (const s of series) for (const v of s) if (v != null) all.push(v);
  if (!all.length) return <p className="text-xs text-cyan-200/60">No data to plot.</p>;
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (isBar || spec.type === "area") {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }
  const ticks = niceTicks(lo, hi);
  const t0 = ticks[0];
  const t1 = ticks[ticks.length - 1];
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + plotH - ((v - t0) / (t1 - t0)) * plotH;
  const band = plotW / Math.max(n, 1);
  const cx = (i: number) => (isBar ? PAD.left + band * (i + 0.5) : PAD.left + (n === 1 ? plotW / 2 : (plotW * i) / (n - 1)));
  const every = Math.max(1, Math.ceil(n / 8));
  const base = y(Math.max(t0, Math.min(0, t1)));

  const hoverAt = (i: number) => {
    setActive(i);
    onHover({
      title: labels[i],
      rows: spec.series.map((s, k) => ({ name: s.name, value: fmt(series[k][i]), color: COLORS[k] })),
    });
  };

  const marks: React.ReactNode[] = [];
  if (isBar) {
    const groupW = band * 0.72;
    const barW = stacked ? groupW : Math.max(2, (groupW - 2 * (series.length - 1)) / series.length);
    for (let i = 0; i < n; i++) {
      let pos = 0;
      let neg = 0;
      series.forEach((s, k) => {
        const v = s[i];
        if (v == null) return;
        let top: number;
        let bottom: number;
        if (stacked) {
          const from = v >= 0 ? pos : neg;
          const to = from + v;
          if (v >= 0) pos = to;
          else neg = to;
          top = y(Math.max(from, to));
          bottom = y(Math.min(from, to));
        } else {
          top = y(Math.max(v, 0));
          bottom = y(Math.min(v, 0));
        }
        const x = stacked ? cx(i) - groupW / 2 : cx(i) - groupW / 2 + k * (barW + 2);
        const h = Math.max(1, bottom - top - (stacked ? 2 : 0));
        marks.push(
          <rect
            key={`${i}-${k}`}
            x={x}
            y={stacked && v >= 0 ? top + 2 : top}
            width={barW}
            height={h}
            rx={Math.min(3, barW / 3)}
            fill={COLORS[k]}
            opacity={active == null || active === i ? 1 : 0.55}
          />,
        );
      });
    }
  } else {
    series.forEach((s, k) => {
      const pts = s.map((v, i) => (v == null ? null : ([cx(i), y(v)] as const)));
      const segs: string[] = [];
      let cur = "";
      pts.forEach((p) => {
        if (!p) {
          if (cur) segs.push(cur);
          cur = "";
          return;
        }
        cur += `${cur ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`;
      });
      if (cur) segs.push(cur);
      if (spec.type === "area" && series.length <= 3) {
        const valid = pts.filter((p): p is readonly [number, number] => !!p);
        if (valid.length > 1) {
          const d = `M${valid[0][0]},${base}${valid.map((p) => `L${p[0]},${p[1]}`).join("")}L${valid[valid.length - 1][0]},${base}Z`;
          marks.push(<path key={`a${k}`} d={d} fill={COLORS[k]} opacity={0.18} />);
        }
      }
      segs.forEach((d, j) => marks.push(<path key={`l${k}-${j}`} d={d} fill="none" stroke={COLORS[k]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />));
      if (n <= 24) {
        pts.forEach((p, i) => p && marks.push(<circle key={`p${k}-${i}`} cx={p[0]} cy={p[1]} r={active === i ? 4.5 : 2.5} fill={COLORS[k]} stroke="#061630" strokeWidth={1.5} />));
      } else if (active != null && pts[active]) {
        marks.push(<circle key={`p${k}`} cx={pts[active]![0]} cy={pts[active]![1]} r={4.5} fill={COLORS[k]} stroke="#061630" strokeWidth={2} />);
      }
    });
  }

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={spec.title ?? "Chart"}>
      <Axis ticks={ticks} y={y} fmt={tickFmt(spec, ticks)} label={spec.yLabel} />
      {!isBar && active != null && <line x1={cx(active)} x2={cx(active)} y1={PAD.top} y2={H - PAD.bottom} stroke="rgba(190,230,255,0.35)" strokeDasharray="3 3" />}
      {marks}
      {labels.map((l, i) =>
        i % every === 0 || i === n - 1 ? (
          <text key={i} x={cx(i)} y={H - PAD.bottom + 16} textAnchor="middle" fontSize="11" fill="rgba(190,230,255,0.65)">
            {l.length > 12 ? `${l.slice(0, 11)}…` : l}
          </text>
        ) : null,
      )}
      {spec.xLabel && (
        <text x={(PAD.left + W - PAD.right) / 2} y={H - 3} textAnchor="middle" fontSize="11" fill="rgba(190,230,255,0.55)">
          {spec.xLabel}
        </text>
      )}
      {/* Hit targets: one full-height band per category, wider than the marks. */}
      {labels.map((_, i) => {
        const w = isBar ? band : n === 1 ? plotW : plotW / (n - 1);
        return (
          <rect
            key={`h${i}`}
            x={cx(i) - w / 2}
            y={PAD.top}
            width={w}
            height={plotH}
            fill="transparent"
            onMouseEnter={() => hoverAt(i)}
            onMouseLeave={() => {
              setActive(null);
              onHover(null);
            }}
          />
        );
      })}
    </svg>
  );
}

/** Horizontal bars: good for rankings and long category names. */
function HBars({ spec, fmt, onHover }: PartProps) {
  const [active, setActive] = useState<number | null>(null);
  const labels = labelsFor(spec);
  const series = spec.series.map(values);
  const all = series.flat().filter((v): v is number => v != null);
  if (!all.length) return <p className="text-xs text-cyan-200/60">No data to plot.</p>;
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all), 4);
  const t0 = ticks[0];
  const t1 = ticks[ticks.length - 1];
  const left = Math.min(200, 12 + Math.max(...labels.map((l) => Math.min(l.length, 26))) * 6.4);
  const rowH = Math.max(16, 8 + series.length * 12);
  const h = PAD.top + labels.length * rowH + 22;
  const plotW = W - left - PAD.right;
  const x = (v: number) => left + ((v - t0) / (t1 - t0)) * plotW;
  const barH = (rowH * 0.72 - 2 * (series.length - 1)) / series.length;
  return (
    <svg viewBox={`0 0 ${W} ${h}`} className="block h-auto w-full" role="img" aria-label={spec.title ?? "Chart"}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={PAD.top} y2={h - 22} stroke={t === 0 ? "rgba(160,215,255,0.45)" : "rgba(76,201,255,0.12)"} />
          <text x={x(t)} y={h - 8} textAnchor="middle" fontSize="11" fill="rgba(190,230,255,0.65)">
            {tickFmt(spec, ticks)(t)}
          </text>
        </g>
      ))}
      {labels.map((l, i) => {
        const top = PAD.top + i * rowH;
        return (
          <g key={i}>
            <text x={left - 8} y={top + rowH / 2} dy="0.32em" textAnchor="end" fontSize="11" fill="rgba(210,238,255,0.85)">
              {l.length > 26 ? `${l.slice(0, 25)}…` : l}
            </text>
            {series.map((s, k) => {
              const v = s[i];
              if (v == null) return null;
              const a = x(Math.min(v, 0));
              const b = x(Math.max(v, 0));
              return (
                <rect
                  key={k}
                  x={a}
                  y={top + rowH * 0.14 + k * (barH + 2)}
                  width={Math.max(1, b - a)}
                  height={barH}
                  rx={Math.min(3, barH / 3)}
                  fill={COLORS[k]}
                  opacity={active == null || active === i ? 1 : 0.55}
                />
              );
            })}
            {series.length === 1 && series[0][i] != null && (
              <text x={x(Math.max(series[0][i]!, 0)) + 4} y={top + rowH / 2} dy="0.32em" fontSize="10" fill="rgba(210,238,255,0.75)">
                {fmt(series[0][i])}
              </text>
            )}
            <rect
              x={0}
              y={top}
              width={W}
              height={rowH}
              fill="transparent"
              onMouseEnter={() => {
                setActive(i);
                onHover({ title: l, rows: spec.series.map((s, k) => ({ name: s.name, value: fmt(series[k][i]), color: COLORS[k] })) });
              }}
              onMouseLeave={() => {
                setActive(null);
                onHover(null);
              }}
            />
          </g>
        );
      })}
    </svg>
  );
}

/** Pie / donut of one series. Small slices past the 7th fold into "Other". */
function Pie({ spec, fmt, onHover }: PartProps) {
  const labels = labelsFor(spec);
  let items = values(spec.series[0])
    .map((v, i) => ({ name: labels[i], v: Math.max(0, v ?? 0) }))
    .filter((d) => d.v > 0);
  if (items.length > 8) {
    const rest = items.slice(7).reduce((a, d) => a + d.v, 0);
    items = [...items.slice(0, 7), { name: "Other", v: rest }];
  }
  const total = items.reduce((a, d) => a + d.v, 0);
  const [active, setActive] = useState<number | null>(null);
  if (!total) return <p className="text-xs text-cyan-200/60">No data to plot.</p>;
  const r = 105;
  const inner = spec.type === "donut" ? 62 : 0;
  const c = { x: W / 2, y: H / 2 };
  const starts = items.map((_, i) => -Math.PI / 2 + (items.slice(0, i).reduce((a, d) => a + d.v, 0) / total) * Math.PI * 2);
  const pt = (a: number, rad: number) => `${(c.x + rad * Math.cos(a)).toFixed(2)},${(c.y + rad * Math.sin(a)).toFixed(2)}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={spec.title ?? "Chart"}>
      {items.map((d, i) => {
        const sweep = (d.v / total) * Math.PI * 2;
        const a0 = starts[i];
        const a1 = a0 + sweep;
        const large = sweep > Math.PI ? 1 : 0;
        const rr = active === i ? r + 5 : r;
        const path =
          items.length === 1
            ? inner
              ? `M${pt(0, rr)}A${rr},${rr} 0 1 1 ${pt(Math.PI, rr)}A${rr},${rr} 0 1 1 ${pt(0, rr)}M${pt(0, inner)}A${inner},${inner} 0 1 0 ${pt(Math.PI, inner)}A${inner},${inner} 0 1 0 ${pt(0, inner)}Z`
              : `M${pt(0, rr)}A${rr},${rr} 0 1 1 ${pt(Math.PI, rr)}A${rr},${rr} 0 1 1 ${pt(0, rr)}Z`
            : inner
              ? `M${pt(a0, rr)}A${rr},${rr} 0 ${large} 1 ${pt(a1, rr)}L${pt(a1, inner)}A${inner},${inner} 0 ${large} 0 ${pt(a0, inner)}Z`
              : `M${c.x},${c.y}L${pt(a0, rr)}A${rr},${rr} 0 ${large} 1 ${pt(a1, rr)}Z`;
        const mid = (a0 + a1) / 2;
        const pct = (d.v / total) * 100;
        return (
          <g key={d.name}>
            <path
              d={path}
              fill={COLORS[i]}
              stroke="#061630"
              strokeWidth={2}
              fillRule="evenodd"
              onMouseEnter={() => {
                setActive(i);
                onHover({ title: d.name, rows: [{ name: `${pct.toFixed(1)}%`, value: fmt(d.v), color: COLORS[i] }] });
              }}
              onMouseLeave={() => {
                setActive(null);
                onHover(null);
              }}
            />
            {pct >= 6 && (
              <text
                x={c.x + (r + 14) * Math.cos(mid)}
                y={c.y + (r + 14) * Math.sin(mid)}
                dy="0.32em"
                textAnchor={Math.cos(mid) >= 0 ? "start" : "end"}
                fontSize="11"
                fill="rgba(210,238,255,0.85)"
                pointerEvents="none"
              >
                {d.name.length > 18 ? `${d.name.slice(0, 17)}…` : d.name} {pct.toFixed(0)}%
              </text>
            )}
          </g>
        );
      })}
      {inner > 0 && spec.format !== "percent" && (
        <text x={c.x} y={c.y} dy="0.32em" textAnchor="middle" fontSize="13" fontWeight="600" fill="#e6f6ff" pointerEvents="none">
          {fmt(total)}
        </text>
      )}
    </svg>
  );
}

/** Scatter of [x, y] points, up to three series. */
function Scatter({ spec, fmt, onHover }: PartProps) {
  const series = spec.series.slice(0, 3).map((s) => s.data.filter((d): d is [number, number] => Array.isArray(d) && d[0] != null && d[1] != null));
  const xs = series.flat().map((d) => d[0]);
  const ys = series.flat().map((d) => d[1]);
  const [active, setActive] = useState<string | null>(null);
  if (!xs.length) return <p className="text-xs text-cyan-200/60">No data to plot. Scatter points are [x, y] pairs.</p>;
  const padded = (v: number[]) => {
    const lo = Math.min(...v);
    const hi = Math.max(...v);
    const p = (hi - lo) * 0.06 || Math.abs(lo) * 0.1 || 1;
    return [lo - p, hi + p] as const;
  };
  const yt = niceTicks(...padded(ys));
  const xt = niceTicks(...padded(xs), 6);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + plotH - ((v - yt[0]) / (yt[yt.length - 1] - yt[0])) * plotH;
  const x = (v: number) => PAD.left + ((v - xt[0]) / (xt[xt.length - 1] - xt[0])) * plotW;
  const xf = (v: number) => formatValue(v, spec.xFormat ?? "number", spec.decimals);
  const xtf = tickFmt(spec, xt, spec.xFormat ?? "number");
  const names = spec.x;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={spec.title ?? "Chart"}>
      <Axis ticks={yt} y={y} fmt={tickFmt(spec, yt)} label={spec.yLabel} />
      {xt.map((t) => (
        <text key={t} x={x(t)} y={H - PAD.bottom + 16} textAnchor="middle" fontSize="11" fill="rgba(190,230,255,0.65)">
          {xtf(t)}
        </text>
      ))}
      {spec.xLabel && (
        <text x={(PAD.left + W - PAD.right) / 2} y={H - 3} textAnchor="middle" fontSize="11" fill="rgba(190,230,255,0.55)">
          {spec.xLabel}
        </text>
      )}
      {series.map((s, k) =>
        s.map((d, i) => {
          const id = `${k}-${i}`;
          const label = series.length === 1 && names?.[i] != null ? String(names[i]) : spec.series[k].name;
          return (
            <g key={id}>
              <circle cx={x(d[0])} cy={y(d[1])} r={active === id ? 6 : 4.5} fill={COLORS[k]} stroke="#061630" strokeWidth={2} />
              <circle
                cx={x(d[0])}
                cy={y(d[1])}
                r={10}
                fill="transparent"
                onMouseEnter={() => {
                  setActive(id);
                  onHover({
                    title: label,
                    rows: [
                      { name: spec.xLabel ?? "x", value: xf(d[0]), color: COLORS[k] },
                      { name: spec.yLabel ?? "y", value: fmt(d[1]), color: COLORS[k] },
                    ],
                  });
                }}
                onMouseLeave={() => {
                  setActive(null);
                  onHover(null);
                }}
              />
            </g>
          );
        }),
      )}
    </svg>
  );
}

function DataTable({ spec, fmt }: { spec: ChartSpec; fmt: (v: number | null | undefined) => string }) {
  if (spec.type === "scatter") {
    return (
      <table className="w-full text-[11px]">
        <thead>
          <tr>
            <th className="text-left">Series</th>
            <th className="text-right">{spec.xLabel ?? "x"}</th>
            <th className="text-right">{spec.yLabel ?? "y"}</th>
          </tr>
        </thead>
        <tbody>
          {spec.series.flatMap((s, k) =>
            s.data.map((d, i) =>
              Array.isArray(d) ? (
                <tr key={`${k}-${i}`}>
                  <td>{spec.series.length === 1 && spec.x?.[i] != null ? String(spec.x[i]) : s.name}</td>
                  <td className="text-right font-mono">{formatValue(d[0], spec.xFormat, spec.decimals)}</td>
                  <td className="text-right font-mono">{fmt(d[1])}</td>
                </tr>
              ) : null,
            ),
          )}
        </tbody>
      </table>
    );
  }
  const labels = labelsFor(spec);
  return (
    <div className="max-h-72 overflow-auto">
      <table className="w-full text-[11px]">
        <thead>
          <tr>
            <th className="text-left">{spec.xLabel ?? ""}</th>
            {spec.series.map((s) => (
              <th key={s.name} className="text-right">
                {s.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((l, i) => (
            <tr key={i}>
              <td>{l}</td>
              {spec.series.map((s) => (
                <td key={s.name} className="text-right font-mono">
                  {fmt(values(s)[i])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
