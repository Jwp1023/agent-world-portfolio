"use client";

import { useCallback, useEffect, useState } from "react";
import { getAgent } from "@/lib/agents/registry";

interface Approval {
  id: string;
  agentId: string;
  tool: string;
  kind: string;
  detail: string;
  at: number;
}

/**
 * Allow / Deny cards, shown on every page while an agent waits for Jack's OK
 * (like the permission prompts in a regular Claude chat).
 */
export default function ApprovalRequests() {
  const [items, setItems] = useState<Approval[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/approvals", { cache: "no-store" });
      if (res.ok) setItems((await res.json()).approvals);
      setNow(Date.now());
    } catch {
      /* server offline; the HUD says so */
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 3_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  const answer = async (id: string, allow: boolean) => {
    setBusy(id);
    try {
      await fetch(`/api/approvals/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allow }),
      });
    } finally {
      setBusy(null);
      void load();
    }
  };

  if (!items.length) return null;
  return (
    <div className="fixed right-4 top-4 z-[60] flex w-[min(460px,calc(100vw-2rem))] flex-col gap-2" role="alertdialog" aria-label="Agent permission requests">
      {items.map((a) => {
        const long = a.detail.length > 160;
        const shown = open[a.id] || !long ? a.detail : `${a.detail.slice(0, 157)}…`;
        const mins = now ? Math.max(0, Math.round((now - a.at) / 60_000)) : 0;
        return (
          <div key={a.id} className="rounded-lg border border-cyan-300/60 bg-[#04121c]/95 p-4 text-cyan-50 shadow-2xl backdrop-blur">
            <div className="flex items-start gap-3">
              <span className="text-xl" aria-hidden>
                🛡️
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">
                  {getAgent(a.agentId)?.name ?? a.agentId} wants to: {a.kind}
                </p>
                <p className="text-[11px] text-cyan-100/60">
                  {a.tool} · waiting {mins < 1 ? "just now" : `${mins} min`} · it pauses until you answer
                </p>
              </div>
            </div>
            <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded border border-cyan-300/20 bg-black/40 p-2 font-mono text-[11px] text-cyan-100/90">{shown}</pre>
            {long && (
              <button type="button" className="mt-1 text-[11px] text-cyan-200/70 hover:text-cyan-100" onClick={() => setOpen((o) => ({ ...o, [a.id]: !o[a.id] }))}>
                {open[a.id] ? "Show less" : "Show all"}
              </button>
            )}
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy === a.id}
                onClick={() => answer(a.id, false)}
                className="rounded border border-rose-300/60 px-4 py-1.5 font-mono text-[11px] font-bold tracking-widest text-rose-100 hover:bg-rose-300/15 disabled:opacity-50"
              >
                DENY
              </button>
              <button
                type="button"
                disabled={busy === a.id}
                onClick={() => answer(a.id, true)}
                className="rounded border border-emerald-300/70 bg-emerald-400/15 px-4 py-1.5 font-mono text-[11px] font-bold tracking-widest text-emerald-50 hover:bg-emerald-300/25 disabled:opacity-50"
              >
                ALLOW
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
