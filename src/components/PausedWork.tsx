"use client";

import { useCallback, useEffect, useState } from "react";
import { getAgent } from "@/lib/agents/registry";

interface Task {
  id: string;
  kind: "chat" | "run";
  agentId: string;
  label: string;
  limit: string;
  resumeAt: number;
}

interface Paused {
  limitUntil: number | null;
  limit: string | null;
  tasks: Task[];
}

function time(at: number): string {
  const d = new Date(at);
  const t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { weekday: "short" })} ${t}`;
}

/** Shows on every page while work is paused by the Claude usage limit. */
export default function PausedWork() {
  const [data, setData] = useState<Paused | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/paused", { cache: "no-store" });
      if (res.ok) setData(await res.json());
    } catch {
      /* server offline; the HUD says so */
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 20_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  const act = async (id: string, action: "resume" | "cancel") => {
    await fetch(`/api/paused/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
    void load();
  };

  if (!data || (!data.tasks.length && !data.limitUntil)) return null;
  const at = data.limitUntil ?? Math.min(...data.tasks.map((t) => t.resumeAt));
  const n = data.tasks.length;
  return (
    <div className="fixed left-1/2 top-3 z-50 w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 rounded-lg border border-sky-300/60 bg-[#04111f]/95 px-4 py-3 text-sky-50 shadow-2xl backdrop-blur" role="status">
      <div className="flex items-center gap-3">
        <span className="text-xl" aria-hidden>
          ⏸
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            Paused · resumes at {time(at)}
          </p>
          <p className="text-xs text-sky-100/75">
            Your Claude {data.limit ?? "usage"} limit was reached. {n ? n > 1 ? `${n} tasks will pick up where they stopped.` : "1 task will pick up where it stopped." : "New work waits until then."}
          </p>
        </div>
        {n > 0 && (
          <button type="button" onClick={() => setOpen(!open)} className="shrink-0 rounded border border-sky-300/70 px-3 py-1.5 font-mono text-[10px] font-bold tracking-widest hover:bg-sky-300/15">
            {open ? "HIDE" : "DETAILS"}
          </button>
        )}
      </div>
      {open && (
        <ul className="mt-3 space-y-2 border-t border-sky-300/20 pt-3">
          {data.tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 truncate">
                <span className="text-sky-200">{getAgent(t.agentId)?.name ?? t.agentId}</span> · {t.label}
              </span>
              <button type="button" onClick={() => act(t.id, "resume")} className="shrink-0 rounded px-2 py-1 font-mono text-[10px] tracking-widest text-sky-200 hover:bg-sky-300/15" title="Try now, if your limit has already reset">
                RESUME NOW
              </button>
              <button type="button" onClick={() => act(t.id, "cancel")} className="shrink-0 rounded px-2 py-1 font-mono text-[10px] tracking-widest text-sky-100/60 hover:text-sky-50">
                CANCEL
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
