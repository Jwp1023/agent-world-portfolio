"use client";

import { useCallback, useEffect, useState } from "react";
import { getAgent } from "@/lib/agents/registry";

interface Handoff {
  id: string;
  from: string;
  action: string;
  symbol: string;
  note: string | null;
  at: number;
}

/** Work one agent asked another for, waiting for Jack's OK. Hidden when there's none. */
export default function HandoffBar() {
  const [pending, setPending] = useState<Handoff[]>([]);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/handoffs", { cache: "no-store" });
      if (!res.ok) return;
      const out = await res.json();
      setPending(out.pending);
      setLabels(out.labels);
    } catch {
      // ignore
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

  async function decide(id: string, approve: boolean) {
    setBusy(id);
    await fetch(`/api/handoffs/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approve }) });
    setBusy(null);
    void load();
  }

  if (!pending.length) return null;
  return (
    <div className="mx-4 mt-3 space-y-1.5 rounded border border-violet-400/40 bg-violet-500/10 px-3 py-2" role="status">
      <p className="font-mono text-[10px] tracking-widest text-violet-200">AGENT REQUESTS · YOUR OK NEEDED</p>
      {pending.map((h) => (
        <div key={h.id} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-violet-50">
            <b>{getAgent(h.from)?.name ?? h.from}</b> asks for <b>{labels[h.action] ?? h.action}</b> on <span className="font-mono font-bold">{h.symbol}</span>
            {h.note ? <span className="text-violet-100/70">: {h.note}</span> : null}
          </span>
          <span className="ml-auto flex gap-1.5">
            <button type="button" disabled={busy === h.id} onClick={() => decide(h.id, true)} className="rounded border border-emerald-300/60 bg-emerald-400/15 px-2.5 py-1 text-xs hover:bg-emerald-400/25 disabled:opacity-40">
              Approve
            </button>
            <button type="button" disabled={busy === h.id} onClick={() => decide(h.id, false)} className="rounded border border-cyan-400/30 px-2.5 py-1 text-xs hover:bg-cyan-400/10 disabled:opacity-40">
              Decline
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}
