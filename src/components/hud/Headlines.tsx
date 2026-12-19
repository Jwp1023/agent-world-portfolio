"use client";

import { useCallback, useEffect, useState } from "react";
import type { Headline, HeadlinesState } from "@/lib/headlines/types";

type Filter = "all" | "yours" | "general";

function ago(ts: number): string {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
}

/** The headline side tab: newest on top, news tied to what the agents track plus general breaking news. */
export default function Headlines() {
  const [state, setState] = useState<HeadlinesState | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/headlines", { cache: "no-store" });
      if (res.ok) setState((await res.json()) as HeadlinesState);
    } catch {
      /* the HUD shows offline */
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  async function refresh() {
    const res = await fetch("/api/headlines", { method: "POST" });
    const out = await res.json().catch(() => ({}));
    setNote(res.ok ? "Refreshing…" : (out.error ?? "Couldn't refresh."));
    setTimeout(() => void load().then(() => setNote(null)), 8000);
  }

  const items = (state?.items ?? []).filter((i) => filter === "all" || i.kind === filter);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2 flex items-center gap-1">
        {(["all", "yours", "general"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className={`rounded px-2 py-0.5 font-mono text-[10px] tracking-widest ${filter === f ? "bg-cyan-400/20 text-cyan-50" : "text-cyan-300/70 hover:bg-cyan-400/10"}`}
          >
            {f === "all" ? "ALL" : f === "yours" ? "YOUR WORLD" : "GENERAL"}
          </button>
        ))}
        <button type="button" onClick={refresh} disabled={state?.running} className="ml-auto rounded px-1.5 py-0.5 font-mono text-[10px] text-cyan-300/70 hover:bg-cyan-400/10 disabled:opacity-40" title="Refresh now">
          ↻
        </button>
      </div>

      <ul className="hud-scroll min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
        {!state ? (
          <li className="blink font-mono text-xs text-cyan-300/80">▸ Loading…</li>
        ) : items.length === 0 ? (
          <li className="text-xs text-cyan-200/60">{state.lastRun ? "Nothing here yet." : "First headlines arrive within a minute of starting, then hourly 8 AM–7 PM, with an overnight update at 8 AM."}</li>
        ) : (
          items.map((h) => <Row key={h.id} h={h} />)
        )}
      </ul>

      {state && (
        <p className="mt-2 border-t border-cyan-400/10 pt-1.5 font-mono text-[9.5px] leading-snug text-cyan-300/60">
          {note ?? (state.running ? "Refreshing…" : state.lastRun ? `Updated ${ago(state.lastRun)} ago` : "Not run yet")}
          {state.nextRun && !state.running ? ` · next ${new Date(state.nextRun).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${new Date(state.nextRun).getHours() === 8 ? " (overnight update)" : ""}` : ""}
          {" · "}
          {state.mode === "haiku" ? `Haiku · $${state.spentThisMonth.toFixed(2)} of $${state.budget.toFixed(2)} this month` : "ranked by code (no API key or cap reached)"}
          {state.error && <span className="block text-amber-300/80">{state.error}</span>}
        </p>
      )}
    </div>
  );
}

function Row({ h }: { h: Headline }) {
  const body = (
    <>
      <span className="flex items-center gap-1.5 font-mono text-[9.5px] text-cyan-300/70">
        {h.breaking && <span className="rounded bg-rose-500/80 px-1 font-bold text-white">BREAKING</span>}
        {h.overnight && <span className="rounded border border-indigo-300/50 px-1 text-indigo-200">OVERNIGHT</span>}
        {h.tag && <span className={h.kind === "yours" ? "text-amber-200" : ""}>{h.tag}</span>}
        <span className="truncate text-cyan-300/50">
          · {h.source} · {ago(h.publishedAt)}
        </span>
      </span>
      <span className={`block text-[12.5px] leading-snug ${h.importance >= 4 ? "font-semibold text-cyan-50" : "text-cyan-100/85"}`}>{h.title}</span>
      {h.summary && <span className="block text-[11px] leading-snug text-cyan-100/60">{h.summary}</span>}
    </>
  );
  return (
    <li className={`rounded border-l-2 ${h.breaking ? "border-rose-400" : h.kind === "yours" ? "border-amber-300/60" : "border-cyan-400/20"}`}>
      {h.url ? (
        <a href={h.url} target="_blank" rel="noopener noreferrer" className="block px-2 py-1 hover:bg-cyan-400/10">
          {body}
        </a>
      ) : (
        <div className="px-2 py-1">{body}</div>
      )}
    </li>
  );
}
