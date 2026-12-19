"use client";

import { useCallback, useEffect, useState } from "react";
import { getAgent } from "@/lib/agents/registry";

interface Alert {
  id: string;
  site: string;
  url: string | null;
  agentId: string;
  task: string | null;
  at: number;
}

/** Shows on every page when an agent needs you to sign in to a site in Chrome. */
export default function LoginAlerts() {
  const [alerts, setAlerts] = useState<Alert[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/alerts", { cache: "no-store" });
      if (res.ok) setAlerts((await res.json()).alerts);
    } catch {
      /* server offline; the HUD says so */
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  if (!alerts.length) return null;
  return (
    <div className="fixed bottom-4 left-1/2 z-50 flex w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2" role="alert">
      {alerts.map((a) => (
        <div key={a.id} className="flex items-center gap-3 rounded-lg border border-amber-300/60 bg-[#1a1405]/95 px-4 py-3 text-amber-50 shadow-2xl backdrop-blur">
          <span className="text-xl" aria-hidden>
            🔐
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Sign in to {a.site} in Chrome</p>
            <p className="text-xs text-amber-100/75">
              {getAgent(a.agentId)?.name ?? a.agentId}
              {a.task ? ` · ${a.task}` : ""} stopped at a sign-in page. It never signs in for you.
            </p>
          </div>
          {a.url && (
            <a href={a.url} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded border border-amber-300/70 px-3 py-1.5 font-mono text-[10px] font-bold tracking-widest hover:bg-amber-300/15">
              OPEN
            </a>
          )}
          <button
            type="button"
            onClick={async () => {
              await fetch(`/api/alerts/${a.id}`, { method: "DELETE" });
              void load();
            }}
            className="shrink-0 rounded px-2 py-1.5 text-xs text-amber-100/70 hover:text-amber-50"
          >
            Done
          </button>
        </div>
      ))}
    </div>
  );
}
