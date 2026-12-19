"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { AGENTS, AREAS, getAgent } from "@/lib/agents/registry";
import type { FeedItem, HudState, LogEvent } from "@/lib/agents/events";
import HandoffBar from "./HandoffBar";
import Headlines from "./Headlines";
import Console from "./Console";
import Core from "./Core";
import { Radar, Waveform } from "./Instruments";

const ACCESS_LABEL: Record<string, string> = { standard: "STANDARD", auto: "AUTO", full: "FULL ACCESS" };
const ENGINE_LABEL: Record<string, string> = { auto: "CLAUDE CODE", "claude-code": "CLAUDE CODE", api: "CLAUDE API" };

export default function Hud() {
  const [state, setState] = useState<HudState | null>(null);
  const [log, setLog] = useState<LogEvent[]>([]);
  const [selected, setSelectedRaw] = useState<string | null>(null);
  const router = useRouter();
  const consoleRef = useRef<HTMLDivElement>(null);
  // Agents with their own workspace (like Assignments) open it instead of the console.
  const setSelected = useCallback(
    (id: string | null) => {
      const workspace = id ? getAgent(id)?.workspace : undefined;
      if (workspace) router.push(workspace);
      else {
        setSelectedRaw(id);
        // On a phone the console sits below the list: bring it into view.
        if (id && window.matchMedia("(max-width: 1023px)").matches) {
          setTimeout(() => consoleRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
        }
      }
    },
    [router],
  );
  const [chatting, setChatting] = useState<string | null>(null);
  const [openFeed, setOpenFeed] = useState<FeedItem | null>(null);
  const [online, setOnline] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const next = (await res.json()) as HudState;
      setState(next);
      setOnline(true);
      setLog((prev) => (prev.length ? prev : next.log));
    } catch {
      setOnline(false);
    }
  }, []);

  // Poll the overview, and listen to the live log.
  const refreshSoon = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, 5000);
    const source = new EventSource("/api/events");
    source.onmessage = (msg) => {
      const event = JSON.parse(msg.data) as LogEvent;
      setLog((prev) => [...prev.slice(-199), event]);
      if (refreshSoon.current) clearTimeout(refreshSoon.current);
      refreshSoon.current = setTimeout(refresh, 300);
    };
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      source.close();
    };
  }, [refresh]);

  const busy = useMemo(() => {
    const set = new Set(state?.agents.filter((a) => a.busy).map((a) => a.id) ?? []);
    if (chatting) set.add(chatting);
    return set;
  }, [state, chatting]);

  const agent = selected ? getAgent(selected) : undefined;

  async function automationAction(id: string, action: "run" | "pause" | "resume") {
    await fetch(`/api/automations/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    void refresh();
  }

  return (
    <div className="hud-bg flex min-h-screen flex-col text-cyan-50 lg:h-screen lg:overflow-hidden">
      <TopBar state={state} online={online} />
      <HandoffBar />

      <div className="grid grid-cols-[minmax(0,1fr)] min-h-0 flex-1 gap-3 p-3 lg:grid-cols-[270px_minmax(0,1fr)_330px]">
        {/* Left column */}
        <div className="flex min-h-0 flex-col gap-3">
          <Panel title="System status">
            <Stats state={state} busy={busy.size} />
          </Panel>
          {/* Decorative instruments: desktop only. */}
          <div className="hidden grid-cols-2 gap-3 lg:grid">
            <Panel title="Scan">
              <Radar busy={busy} />
            </Panel>
            <Panel title="Signal">
              <Waveform level={busy.size} />
              <p className="mt-1 font-mono text-[10px] text-cyan-300/70">
                {busy.size ? `${busy.size} ACTIVE · TRANSMITTING` : "IDLE · LISTENING"}
              </p>
            </Panel>
          </div>
          <Panel title="Agents" className="min-h-0 flex-1" scroll>
            <div className="space-y-3">
              {AREAS.map((area) => (
                <div key={area.id}>
                  <p className="hud-label mb-1.5">{area.name}</p>
                  <ul className="space-y-1">
                    {AGENTS.filter((a) => a.area === area.id).map((a) => {
                      const on = busy.has(a.id);
                      return (
                        <li key={a.id}>
                          <button
                            type="button"
                            onClick={() => setSelected(a.id)}
                            className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition hover:bg-cyan-400/10 ${
                              selected === a.id ? "bg-cyan-400/15 text-cyan-50" : "text-cyan-100/85"
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${on ? "blink bg-amber-300" : "bg-emerald-300/80"}`} />
                            <span className="w-9 font-mono text-[10px] text-cyan-300/80">{a.code}</span>
                            <span className="flex-1 truncate">{a.name}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </Panel>
        </div>

        {/* Center column */}
        <div className="flex min-h-0 flex-col gap-3">
          <div className="relative hidden min-h-[340px] flex-1 lg:block">
            <Core busy={busy} selected={selected} onSelect={setSelected} />
          </div>
          <div ref={consoleRef} className={`hud-panel h-[75svh] min-h-[320px] scroll-mt-3 lg:block lg:h-[46%] ${agent ? "" : "hidden"}`}>
            {agent ? (
              <Console
                key={agent.id}
                agent={agent}
                busyElsewhere={Boolean(state?.agents.find((a) => a.id === agent.id)?.busy) && chatting !== agent.id}
                onBusyChange={(on) => setChatting(on ? agent.id : null)}
              />
            ) : (
              <div className="grid h-full place-items-center p-6 text-center">
                <div>
                  <p className="hud-label mb-2">Console</p>
                  <p className="text-sm text-cyan-100/80">Select an agent on the ring or in the list to open its session.</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right column */}
        <div className="flex min-h-0 flex-col gap-3">
          <SideTabs log={log} />
          <Panel title="Automations" className="max-h-[42%] min-h-0" scroll>
            <ul className="space-y-2">
              {(state?.automations ?? []).map((a) => (
                <li key={a.id} className="rounded border border-cyan-400/15 bg-black/20 p-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${a.running ? "blink bg-amber-300" : a.paused ? "bg-slate-500" : "bg-emerald-300"}`}
                    />
                    <span className="flex-1 text-sm">{a.name}</span>
                    <button
                      type="button"
                      onClick={() => automationAction(a.id, "run")}
                      disabled={a.running}
                      className="hud-label rounded border border-cyan-400/30 px-1.5 py-0.5 hover:bg-cyan-400/10 disabled:opacity-40"
                    >
                      Run now
                    </button>
                    {a.schedule !== "On demand" && (
                      <button
                        type="button"
                        onClick={() => automationAction(a.id, a.paused ? "resume" : "pause")}
                        className="hud-label rounded border border-cyan-400/30 px-1.5 py-0.5 hover:bg-cyan-400/10"
                      >
                        {a.paused ? "Resume" : "Pause"}
                      </button>
                    )}
                  </div>
                  <p className="mt-1 font-mono text-[10px] text-cyan-300/70">
                    {getAgent(a.agentId)?.code} · {a.schedule}
                    {a.running ? " · RUNNING" : a.nextRun ? ` · NEXT ${formatWhen(a.nextRun)}` : a.paused ? " · PAUSED" : ""}
                  </p>
                </li>
              ))}
            </ul>
            <p className="hud-label mt-3 mb-1.5">Feed</p>
            <ul className="hud-scroll max-h-40 space-y-1 overflow-y-auto">
              {(state?.feed ?? []).length === 0 && <li className="text-xs text-cyan-200/50">No automation results yet.</li>}
              {(state?.feed ?? []).map((f) => (
                <li key={f.id}>
                  <button
                    type="button"
                    onClick={() => setOpenFeed(f)}
                    className="w-full rounded px-1.5 py-1 text-left hover:bg-cyan-400/10"
                  >
                    <span className={`font-mono text-[10px] ${f.ok ? "text-cyan-300/70" : "text-rose-300"}`}>
                      {formatWhen(f.at)} · {f.title}
                    </span>
                    <span className="block truncate text-xs text-cyan-100/80">{f.text.replace(/[#*_`>-]/g, "").slice(0, 120)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      {openFeed && <FeedModal item={openFeed} onClose={() => setOpenFeed(null)} />}
    </div>
  );
}

const LOG_COLOR: Record<LogEvent["level"], string> = {
  info: "text-cyan-100/80",
  tool: "text-sky-300",
  ok: "text-emerald-300",
  warn: "text-amber-300",
  error: "text-rose-300",
};

function TopBar({ state, online }: { state: HudState | null; online: boolean }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-cyan-400/20 bg-black/20 px-4 py-2">
      <div className="flex items-center gap-3">
        <span className="hud-glow font-mono text-lg font-bold tracking-[0.35em] text-cyan-100">AGENT·WORLD</span>
        <span className="hud-label hidden sm:inline">Personal operations core</span>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-[11px] text-cyan-200/80">
        <span>
          LINK <span className={online ? "text-emerald-300" : "blink text-rose-300"}>{online ? "● ONLINE" : "● OFFLINE"}</span>
        </span>
        <span>ENGINE {state ? ENGINE_LABEL[state.backend] : "—"}</span>
        <span>
          ACCESS <span className={state?.access === "full" ? "text-amber-300" : ""}>{state ? ACCESS_LABEL[state.access] : "—"}</span>
        </span>
        <span className="text-cyan-100">
          {now ? now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }).toUpperCase() : ""}{" "}
          {now ? now.toLocaleTimeString([], { hour12: false }) : ""}
        </span>
      </div>
    </header>
  );
}

function Stats({ state, busy }: { state: HudState | null; busy: number }) {
  const sessions = state?.agents.filter((a) => a.messages > 0).length ?? 0;
  const auto = state?.automations ?? [];
  const next = auto.map((a) => a.nextRun).filter((n): n is number => Boolean(n)).sort()[0];
  const rows: [string, ReactNode][] = [
    ["Agents online", `${AGENTS.length}`],
    ["Active now", busy ? <span className="text-amber-300">{busy}</span> : "0"],
    ["Open sessions", `${sessions}`],
    ["Automations", `${auto.filter((a) => !a.paused).length} / ${auto.length}`],
    ["Next run", next ? formatWhen(next) : "—"],
    ["Automations use", state ? (state.automationEngine === "api" ? "API credit" : "Claude plan") : "—"],
    ["Uptime", state ? uptime(state.startedAt) : "—"],
  ];
  return (
    <dl className="space-y-1.5 font-mono text-xs">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-2 border-b border-cyan-400/10 pb-1">
          <dt className="text-cyan-300/70">{k}</dt>
          <dd className="text-cyan-50">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The side tab: headlines (default) and the system log. */
function SideTabs({ log }: { log: LogEvent[] }) {
  const [tab, setTab] = useState<"headlines" | "log">("headlines");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab === "log" && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [tab, log.length]);
  return (
    <section className="hud-panel flex min-h-[360px] flex-1 flex-col p-3 lg:min-h-0">
      <div className="mb-2 flex gap-3" role="tablist">
        {(["headlines", "log"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`hud-label ${tab === t ? "text-cyan-50 underline decoration-cyan-300/70 underline-offset-4" : "opacity-60 hover:opacity-100"}`}>
            {t === "headlines" ? "Headlines" : "System log"}
          </button>
        ))}
      </div>
      {tab === "headlines" ? (
        <div className="min-h-0 flex-1">
          <Headlines />
        </div>
      ) : (
        <div ref={ref} className="hud-scroll min-h-0 flex-1 overflow-y-auto">
          <ul className="space-y-0.5 font-mono text-[10.5px] leading-relaxed">
            {log.map((e) => (
              <li key={e.id} className="flex gap-2">
                <span className="shrink-0 text-cyan-400/50">{new Date(e.at).toLocaleTimeString([], { hour12: false })}</span>
                <span className={LOG_COLOR[e.level]}>{e.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Panel({
  title,
  children,
  className = "",
  scroll,
  stickBottom,
  dep,
}: {
  title: string;
  children: ReactNode;
  className?: string;
  scroll?: boolean;
  stickBottom?: boolean;
  dep?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (stickBottom && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [stickBottom, dep]);
  return (
    <section className={`hud-panel flex flex-col p-3 ${className}`}>
      <h2 className="hud-label mb-2">{title}</h2>
      <div ref={ref} className={scroll ? "hud-scroll min-h-0 flex-1 overflow-y-auto" : ""}>
        {children}
      </div>
    </section>
  );
}

function FeedModal({ item, onClose }: { item: FeedItem; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={onClose} role="dialog" aria-modal>
      <div className="hud-panel max-h-[80vh] w-full max-w-2xl overflow-hidden p-0" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-cyan-400/20 px-4 py-3">
          <div className="flex-1">
            <p className="font-semibold">{item.title}</p>
            <p className="font-mono text-[10px] text-cyan-300/70">
              {getAgent(item.agentId)?.name} · {new Date(item.at).toLocaleString()}
            </p>
          </div>
          <button type="button" onClick={onClose} className="hud-label rounded border border-cyan-400/30 px-2 py-1 hover:bg-cyan-400/10">
            Close
          </button>
        </div>
        <div className="chat-md hud-scroll max-h-[65vh] overflow-y-auto px-4 py-3 text-sm">
          <ReactMarkdown>{item.text}</ReactMarkdown>
        </div>
      </div>
    </div>
  );
}

function formatWhen(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `TODAY ${time}`;
  if (d.toDateString() === tomorrow.toDateString()) return `TMRW ${time}`;
  return `${d.toLocaleDateString([], { weekday: "short" }).toUpperCase()} ${time}`;
}

function uptime(since: number): string {
  const s = Math.max(0, Math.floor((Date.now() - since) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}
