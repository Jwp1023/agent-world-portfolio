"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getAgent } from "@/lib/agents/registry";
import Console from "@/components/hud/Console";

const AGENT_ID = "office-markets";

interface ReportMeta {
  id: string;
  date: string;
  slot: "AM" | "PM";
  at: number;
}

interface MarketsState {
  reports: ReportMeta[];
  current: { id: string; text: string | null } | null;
  running: boolean;
  nextRun: number | null;
  paused: boolean;
  lastError: string | null;
}

/**
 * Market Watch: the latest brief, past briefs by day, and a chat for
 * questions and quiz practice.
 */
export default function Markets() {
  const agent = getAgent(AGENT_ID)!;
  const [state, setState] = useState<MarketsState | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<"latest" | "past">("latest");
  const [viewing, setViewing] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);

  const load = useCallback(async (id?: string | null) => {
    try {
      const res = await fetch(`/api/markets${id ? `?id=${encodeURIComponent(id)}` : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      setState((await res.json()) as MarketsState);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  const running = Boolean(state?.running) || asked;
  const shownId = tab === "latest" ? null : viewing;

  useEffect(() => {
    const first = setTimeout(() => load(shownId), 0);
    const timer = setInterval(() => load(shownId), running ? 10_000 : 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load, shownId, running]);

  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(() => setAsked(false), 10_000);
    return () => clearTimeout(t);
  }, [asked]);

  async function runNow() {
    setAsked(true);
    await fetch("/api/automations/markets-briefing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "run" }),
    });
    void load(shownId);
  }

  const days = useMemo(() => {
    const map = new Map<string, ReportMeta[]>();
    for (const r of state?.reports ?? []) map.set(r.date, [...(map.get(r.date) ?? []), r]);
    return [...map.entries()];
  }, [state]);

  const current = state?.current;
  const title = current ? label(current.id) : "";

  return (
    <div className="hud-bg flex min-h-screen flex-col text-cyan-50 xl:h-screen xl:overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-cyan-400/20 px-4 py-2.5">
        <Link href="/" className="hud-label rounded border border-cyan-400/30 px-2.5 py-1.5 hover:bg-cyan-400/10">
          ← Core
        </Link>
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full border border-cyan-300/60 font-mono text-[10px] font-bold">
            {agent.code}
          </span>
          <div>
            <h1 className="hud-glow font-mono text-sm font-bold tracking-[0.25em]">MARKET WATCH</h1>
            <p className="text-[11px] text-cyan-200/60">Briefs at 7 AM and 7 PM, every day</p>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <div className="text-right font-mono text-[10px] leading-relaxed text-cyan-200/70">
            <p className={running ? "blink text-amber-300" : ""}>
              {running ? "● RESEARCHING THE BRIEF" : `${state?.reports.length ?? 0} BRIEFS SAVED`}
            </p>
            <p>
              {state?.paused
                ? "PAUSED"
                : state?.nextRun
                  ? `NEXT ${new Date(state.nextRun).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }).toUpperCase()}`
                  : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={runNow}
            disabled={running}
            className="rounded border border-cyan-300/70 bg-cyan-400/15 px-3 py-1.5 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/25 disabled:opacity-40"
          >
            {running ? "WORKING…" : "BRIEF ME NOW"}
          </button>
        </div>
      </header>

      {(failed || state?.lastError) && (
        <p className="mx-4 mt-3 rounded border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
          {failed ? "Can't reach Agent World's server. Is it still running?" : `The last brief failed: ${state?.lastError}`}
        </p>
      )}

      <main className="grid grid-cols-[minmax(0,1fr)] min-h-0 flex-1 gap-3 p-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="hud-panel flex min-h-[520px] flex-col xl:min-h-0">
          <div className="flex items-center gap-1 border-b border-cyan-400/15 px-3 pt-3" role="tablist">
            {(
              [
                ["latest", "Latest"],
                ["past", "Past updates"],
              ] as const
            ).map(([id, text]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => {
                  setTab(id);
                  if (id === "latest") setViewing(null);
                }}
                className={`rounded-t border border-b-0 px-3 py-1.5 text-sm ${
                  tab === id ? "border-cyan-300/60 bg-cyan-400/15" : "border-cyan-400/15 text-cyan-100/70 hover:bg-cyan-400/10"
                }`}
              >
                {text}
              </button>
            ))}
            {current?.text && <span className="ml-auto pb-1.5 font-mono text-[10px] text-cyan-300/70">{title}</span>}
          </div>

          {tab === "past" && (
            <div className="hud-scroll max-h-44 space-y-1.5 overflow-y-auto border-b border-cyan-400/15 p-3">
              {days.length === 0 && <p className="text-sm text-cyan-100/60">No past briefs yet.</p>}
              {days.map(([date, reports]) => (
                <div key={date} className="flex flex-wrap items-center gap-2">
                  <span className="w-40 shrink-0 text-sm text-cyan-100/85">{dayLabel(date)}</span>
                  {[...reports]
                    .sort((a, b) => a.slot.localeCompare(b.slot))
                    .map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setViewing(r.id)}
                        aria-pressed={current?.id === r.id}
                        className={`rounded border px-2.5 py-1 font-mono text-[11px] tracking-widest ${
                          current?.id === r.id ? "border-cyan-300/70 bg-cyan-400/20" : "border-cyan-400/25 hover:bg-cyan-400/10"
                        }`}
                      >
                        {r.slot === "AM" ? "7 AM" : "7 PM"}
                      </button>
                    ))}
                </div>
              ))}
            </div>
          )}

          <div className="hud-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {!state ? (
              <p className="blink font-mono text-xs text-cyan-300/80">▸ Loading…</p>
            ) : current?.text ? (
              <article className="chat-md brief text-sm leading-relaxed text-cyan-50/95">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{current.text}</ReactMarkdown>
              </article>
            ) : tab === "past" && !viewing ? (
              <p className="text-sm text-cyan-100/60">Pick a day and time above.</p>
            ) : (
              <p className="text-sm text-cyan-100/70">
                No brief yet. The first one arrives at the next 7 AM or 7 PM, or press <b>Brief me now</b>.
              </p>
            )}
          </div>
        </section>

        <div className="hud-panel min-h-[480px] xl:min-h-0">
          <Console
            agent={agent}
            busyElsewhere={running}
            onBusyChange={() => {}}
            title="Ask or quiz me"
            subtitle="Knows every saved brief. Runs only when you ask."
            intro="Ask why something moved, or say 'quiz me' to practice for your markets quizzes with questions from the briefs."
          />
        </div>
      </main>
    </div>
  );
}

function label(id: string): string {
  const [y, m, d, slot] = id.split("-");
  return `${new Date(Number(y), Number(m) - 1, Number(d)).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })} · ${slot === "AM" ? "7 AM" : "7 PM"}`;
}

function dayLabel(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
}
