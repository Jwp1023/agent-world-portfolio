"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getAgent } from "@/lib/agents/registry";
import type { ModelDetail, ModelsState, ModelStep, ModelView } from "@/lib/models/types";
import Console from "@/components/hud/Console";

const AGENT_ID = "office-model";
const START = "__start";

/**
 * Model Builder: a start tab where you give a ticker, then one tab per
 * company: filings gathered by code, a plan to approve, then the Excel model.
 */
export default function Models() {
  const agent = getAgent(AGENT_ID)!;
  const [state, setState] = useState<ModelsState | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<string>(START);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/models", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setState((await res.json()) as ModelsState);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  const busy = Boolean(state?.companies.some((c) => c.running || c.queued.length));

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, busy ? 4_000 : 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load, busy]);

  // Opened from Ticker Lookup's "Build model" link: /models?add=NVDA
  useEffect(() => {
    const add = new URLSearchParams(window.location.search).get("add");
    if (!add) return;
    window.history.replaceState(null, "", "/models");
    void fetch("/api/models", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbol: add }) })
      .then((r) => r.json())
      .then((out) => {
        if (out.company) void load().then(() => setTab(out.company.symbol));
      });
  }, [load]);

  const companies = state?.companies ?? [];
  const open = tab === START ? null : companies.find((c) => c.symbol === tab) ?? null;
  const running = companies.find((c) => c.running);

  return (
    <div className="hud-bg flex min-h-screen flex-col text-cyan-50 xl:h-screen xl:overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-cyan-400/20 px-4 py-2.5">
        <Link href="/" className="hud-label rounded border border-cyan-400/30 px-2.5 py-1.5 hover:bg-cyan-400/10">
          ← Core
        </Link>
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full border border-cyan-300/60 font-mono text-[10px] font-bold">{agent.code}</span>
          <div>
            <h1 className="hud-glow font-mono text-sm font-bold tracking-[0.25em]">MODEL BUILDER</h1>
            <p className="text-[11px] text-cyan-200/60">Filings → plan you approve → historical operating model in Excel. Runs only when you ask.</p>
          </div>
        </div>
        <p className={`ml-auto font-mono text-[10px] ${running ? "blink text-amber-300" : "text-cyan-200/70"}`}>
          {running ? `● ${STEP_LABEL[running.running!].toUpperCase()}: ${running.symbol}` : `${companies.length} ${companies.length === 1 ? "COMPANY" : "COMPANIES"}`}
        </p>
      </header>

      {failed && <Banner tone="error">Can&apos;t reach Agent World&apos;s server. Is it still running?</Banner>}
      {state && !state.secReady && (
        <Banner tone="warn">
          Add <code>SEC_USER_AGENT=&quot;Your Name your@email.com&quot;</code> to <code>.env.local</code> so filings can download (the SEC requires it), then restart Agent World.
        </Banner>
      )}
      {state && !state.engineReady && state.engineProblem && <Banner tone="warn">{state.engineProblem}</Banner>}

      <nav className="hud-scroll flex shrink-0 items-end gap-1 overflow-x-auto border-b border-cyan-400/15 px-3 pt-3" role="tablist">
        <TabButton active={tab === START} onClick={() => setTab(START)}>
          + Start
        </TabButton>
        {companies.map((c) => (
          <TabButton key={c.symbol} active={tab === c.symbol} onClick={() => setTab(c.symbol)}>
            <span className="font-mono">{c.symbol}</span>
            {(c.running || c.queued.length > 0) && <span className="blink ml-1.5 text-amber-300">●</span>}
          </TabButton>
        ))}
      </nav>

      {tab === START || !open ? (
        <main className="grid grid-cols-[minmax(0,1fr)] min-h-0 flex-1 gap-3 p-3 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <StartPanel companies={companies} loaded={Boolean(state)} onAdded={(s) => void load().then(() => setTab(s))} onOpen={setTab} />
          <div className="hud-panel min-h-[480px] xl:min-h-0">
            <Console
              agent={agent}
              busyElsewhere={false}
              onBusyChange={() => {}}
              title="General modeling questions"
              subtitle="Revenue builds, structure, accounting"
              intro="Start a model with the box on the left (each company gets its own tab). Ask here about modeling approach in general."
              starters={agent.starters}
            />
          </div>
        </main>
      ) : (
        <CompanyTab key={open.symbol} company={open} engineReady={Boolean(state?.engineReady)} onChanged={load} onRemoved={() => void load().then(() => setTab(START))} />
      )}
    </div>
  );
}

const STEP_LABEL: Record<ModelStep, string> = { gather: "Gathering filings", plan: "Writing the plan", build: "Building the model", thesis: "Writing the thesis into a copy" };

function Banner({ tone, children }: { tone: "warn" | "error"; children: React.ReactNode }) {
  return (
    <p
      className={`mx-4 mt-3 rounded border px-3 py-2 text-sm ${tone === "error" ? "border-rose-400/40 bg-rose-500/10 text-rose-200" : "border-amber-400/40 bg-amber-500/10 text-amber-100"}`}
      role={tone === "error" ? "alert" : undefined}
    >
      {children}
    </p>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`shrink-0 whitespace-nowrap rounded-t border border-b-0 px-3 py-1.5 text-sm ${
        active ? "border-cyan-300/60 bg-cyan-400/15" : "border-cyan-400/15 text-cyan-100/70 hover:bg-cyan-400/10"
      }`}
    >
      {children}
    </button>
  );
}

// ---------- Start tab ----------

function StartPanel({ companies, loaded, onAdded, onOpen }: { companies: ModelView[]; loaded: boolean; onAdded: (s: string) => void; onOpen: (s: string) => void }) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<{ symbol: string; name: string }[] | null>(null);

  async function submit(body: Record<string, unknown>) {
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/models", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const out = await res.json();
      if (!res.ok) setError(out.error ?? "Something went wrong.");
      else if (out.choices) setChoices(out.choices);
      else {
        setChoices(null);
        setText("");
        onAdded(out.company.symbol);
      }
    } catch {
      setError("Can't reach Agent World's server.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="hud-panel flex min-h-[480px] flex-col gap-4 overflow-y-auto p-4 xl:min-h-0">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) void submit({ text });
        }}
        className="space-y-2"
      >
        <label htmlFor="model-input" className="hud-label block">
          Build a model for
        </label>
        <div className="flex gap-2">
          <input
            id="model-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="HSY"
            className="min-w-0 flex-1 rounded border border-cyan-400/30 bg-[#04101f] px-3 py-2 text-sm placeholder:text-cyan-100/35 focus:border-cyan-300/70 focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="rounded border border-cyan-300/70 bg-cyan-400/15 px-4 py-2 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/25 disabled:opacity-40"
          >
            {sending ? "…" : "START"}
          </button>
        </div>
        <p className="text-xs text-cyan-100/55">
          A ticker or company name. It downloads the filings (free), then proposes a plan and asks its questions. The model builds when you press Build model.
        </p>
      </form>

      {error && <p className="rounded border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">{error}</p>}
      {choices && (
        <div className="space-y-2 rounded border border-cyan-400/25 p-3">
          <p className="text-sm">Which one did you mean?</p>
          <div className="flex flex-wrap gap-2">
            {choices.map((c) => (
              <button key={c.symbol} type="button" onClick={() => void submit({ symbol: c.symbol })} className="rounded border border-cyan-400/30 px-2.5 py-1 text-sm hover:bg-cyan-400/10">
                <span className="font-mono font-bold">{c.symbol}</span> · {c.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <h2 className="hud-label mb-2">Your models</h2>
        {!loaded ? (
          <p className="blink font-mono text-xs text-cyan-300/80">▸ Loading…</p>
        ) : companies.length === 0 ? (
          <p className="text-sm text-cyan-100/60">None yet. Start one above, or press Build model on a Ticker Lookup tab.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {companies.map((c) => (
              <li key={c.symbol}>
                <button type="button" onClick={() => onOpen(c.symbol)} className="w-full rounded border border-cyan-400/20 bg-cyan-400/[0.03] p-3 text-left hover:bg-cyan-400/10">
                  <p className="flex items-baseline gap-2">
                    <span className="font-mono text-sm font-bold">{c.symbol}</span>
                    <span className="truncate text-xs text-cyan-100/70">{c.name}</span>
                  </p>
                  <p className="mt-1.5 font-mono text-[10px] text-cyan-300/70">{statusLine(c)}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function statusLine(c: ModelView): string {
  if (c.running) return `● ${STEP_LABEL[c.running].toUpperCase()}`;
  if (c.error) return `${STEP_LABEL[c.error.step].toUpperCase()} FAILED`;
  if (c.builtAt) return `MODEL BUILT ${shortDate(c.builtAt)}`;
  if (c.plannedAt) return "PLAN READY: YOUR REVIEW";
  if (c.gatheredAt) return "FILINGS GATHERED";
  return c.queued.length ? "QUEUED" : "NOT STARTED";
}

function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" }).toUpperCase();
}

// ---------- One company ----------

function CompanyTab({ company, engineReady, onChanged, onRemoved }: { company: ModelView; engineReady: boolean; onChanged: () => Promise<void>; onRemoved: () => void }) {
  const agent = getAgent(AGENT_ID)!;
  const [detail, setDetail] = useState<ModelDetail | null>(null);
  const [view, setView] = useState<"plan" | "delivery" | "filings" | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const symbol = company.symbol;
  const stamp = `${company.gatheredAt}-${company.plannedAt}-${company.builtAt}-${company.running}-${company.error?.text}`;

  const load = useCallback(async () => {
    const res = await fetch(`/api/models/${encodeURIComponent(symbol)}`, { cache: "no-store" });
    if (res.ok) setDetail((await res.json()) as ModelDetail);
  }, [symbol]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load, stamp]);

  async function act(action: ModelStep) {
    await fetch(`/api/models/${encodeURIComponent(symbol)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    await onChanged();
  }

  const busy = (s: ModelStep) => company.running === s || company.queued.includes(s);
  const anyBusy = Boolean(company.running || company.queued.length);
  const shown = view ?? (detail?.delivery ? "delivery" : detail?.plan ? "plan" : "filings");

  const steps: { id: ModelStep; label: string; done: number | null }[] = [
    { id: "gather", label: "Filings (free)", done: company.gatheredAt },
    { id: "plan", label: "Plan + questions", done: company.plannedAt },
    { id: "build", label: "Excel model", done: company.builtAt },
  ];

  return (
    <main className="grid grid-cols-[minmax(0,1fr)] min-h-0 flex-1 gap-3 p-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <section className="hud-panel flex min-h-[560px] flex-col xl:min-h-0">
        <div className="space-y-3 border-b border-cyan-400/15 p-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0">
              <h2 className="font-mono text-lg font-bold tracking-wider">{symbol}</h2>
              <p className="text-sm text-cyan-100/75">{company.name}</p>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {detail?.file && (
                <a
                  href={`/api/models/${encodeURIComponent(symbol)}/file`}
                  className="rounded border border-emerald-300/70 bg-emerald-400/15 px-3 py-1.5 font-mono text-[11px] font-bold tracking-widest text-emerald-100 hover:bg-emerald-400/25"
                >
                  ↓ DOWNLOAD .XLSX
                </a>
              )}
              {detail?.thesisFile && (
                <a
                  href={`/api/models/${encodeURIComponent(symbol)}/file?kind=thesis`}
                  className="rounded border border-violet-300/70 bg-violet-400/15 px-3 py-1.5 font-mono text-[11px] font-bold tracking-widest text-violet-100 hover:bg-violet-400/25"
                >
                  ↓ THESIS .XLSX
                </a>
              )}
              {company.builtAt && (
                <button
                  type="button"
                  onClick={() => act("thesis")}
                  disabled={anyBusy || !engineReady}
                  title="Fills the yellow inputs from Pitch Thinker's model inputs, in a copy"
                  className="rounded border border-cyan-400/30 px-3 py-1.5 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/10 disabled:opacity-40"
                >
                  {busy("thesis") ? "WRITING THESIS…" : "THESIS → MODEL"}
                </button>
              )}
              <button
                type="button"
                onClick={() => act("build")}
                disabled={!company.plannedAt || anyBusy || !engineReady}
                title={!engineReady ? "Run npm run model:setup first" : !company.plannedAt ? "Waiting for the plan" : "Builds with your answers from the chat"}
                className="rounded border border-cyan-300/70 bg-cyan-400/20 px-3 py-1.5 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/30 disabled:opacity-40"
              >
                {busy("build") ? "BUILDING…" : company.builtAt ? "REBUILD MODEL" : "BUILD MODEL"}
              </button>
              {confirmRemove ? (
                <span className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch(`/api/models/${encodeURIComponent(symbol)}`, { method: "DELETE" });
                      onRemoved();
                    }}
                    className="rounded border border-rose-400/60 bg-rose-500/15 px-2 py-1.5 text-xs text-rose-100"
                  >
                    Remove tab
                  </button>
                  <button type="button" onClick={() => setConfirmRemove(false)} className="px-2 py-1.5 text-xs text-cyan-100/70">
                    Cancel
                  </button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirmRemove(true)} className="px-2 py-1.5 text-xs text-cyan-100/50 hover:text-rose-200">
                  Remove
                </button>
              )}
            </div>
          </div>

          <ol className="grid gap-2 sm:grid-cols-3">
            {steps.map((s, i) => (
              <li key={s.id} className={`rounded border px-3 py-2 ${busy(s.id) ? "border-amber-300/60 bg-amber-400/10" : s.done ? "border-emerald-400/40 bg-emerald-400/[0.06]" : "border-cyan-400/20"}`}>
                <p className="font-mono text-[10px] tracking-widest text-cyan-300/70">STEP {i + 1}</p>
                <p className="text-sm">{s.label}</p>
                <p className={`mt-0.5 font-mono text-[10px] ${busy(s.id) ? "blink text-amber-300" : "text-cyan-100/55"}`}>
                  {company.running === s.id
                    ? (company.progress ?? STEP_LABEL[s.id]).toUpperCase()
                    : company.queued.includes(s.id)
                      ? "QUEUED"
                      : s.done
                        ? `DONE ${shortDate(s.done)}`
                        : "—"}
                </p>
                {s.id !== "build" && s.done && !anyBusy && (
                  <button type="button" onClick={() => act(s.id)} className="mt-1 text-[11px] text-cyan-200/60 underline-offset-2 hover:underline">
                    {s.id === "gather" ? "Re-gather" : "Redo plan"}
                  </button>
                )}
              </li>
            ))}
          </ol>

          {company.error && (
            <div className="rounded border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
              <p>
                {STEP_LABEL[company.error.step]} failed: {company.error.text.slice(0, 800)}
              </p>
              {!anyBusy && (
                <button type="button" onClick={() => act(company.error!.step)} className="mt-1 text-xs underline">
                  Try again
                </button>
              )}
            </div>
          )}
          {company.plannedAt && !company.builtAt && !anyBusy && (
            <p className="text-sm text-cyan-100/80">
              Read the plan, answer its questions in the chat on the right, then press <b>Build model</b>. The build is the expensive step (Opus, often an hour).
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 border-b border-cyan-400/15 px-3 pt-3" role="tablist">
          {(
            [
              ["plan", "Plan"],
              ["delivery", "Delivery notes"],
              ["filings", `Filings${detail ? ` (${detail.filings.length})` : ""}`],
            ] as const
          ).map(([id, text]) => (
            <TabButton key={id} active={shown === id} onClick={() => setView(id)}>
              {text}
            </TabButton>
          ))}
        </div>

        <div className="hud-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {shown === "filings" ? (
            <Filings detail={detail} />
          ) : detail?.[shown] ? (
            <article className="chat-md brief text-sm leading-relaxed text-cyan-50/95">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{shown === "delivery" && detail.thesisNotes ? `${detail.thesisNotes}\n\n---\n\n${detail.delivery}` : detail[shown]!}</ReactMarkdown>
            </article>
          ) : (
            <p className="text-sm text-cyan-100/70">
              {shown === "plan"
                ? busy("plan") || busy("gather")
                  ? "The plan comes after the filings are gathered (a few minutes)."
                  : "No plan yet."
                : "Delivery notes (what was built, checks passed, sources) appear after the build."}
            </p>
          )}
        </div>
      </section>

      <div className="hud-panel min-h-[480px] xl:min-h-0">
        <Console
          agent={agent}
          busyElsewhere={busy("build")}
          onBusyChange={() => {}}
          thread={`m-${symbol}`}
          title={`${symbol} model chat`}
          subtitle="Answer the plan's questions; ask for changes after the build"
          intro="Answer the plan's questions here (the build reads this chat). After the build, ask for changes and it will rebuild."
        />
      </div>
    </main>
  );
}

function Filings({ detail }: { detail: ModelDetail | null }) {
  if (!detail) return <p className="blink font-mono text-xs text-cyan-300/80">▸ Loading…</p>;
  if (!detail.filings.length) return <p className="text-sm text-cyan-100/70">No filings gathered yet.</p>;
  return (
    <div className="space-y-3">
      <table className="w-full text-xs">
        <thead className="text-cyan-300/70">
          <tr>
            {["Form", "Period", "Filed", ""].map((h) => (
              <th key={h} className="py-1 text-left font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="font-mono">
          {detail.filings.map((f) => (
            <tr key={`${f.form}-${f.url}`} className="border-t border-cyan-400/10">
              <td className="py-1 pr-3">{f.form === "8-K" ? "8-K Ex. 99.1" : f.form}</td>
              <td className="py-1 pr-3">{f.period ?? "—"}</td>
              <td className="py-1 pr-3">{f.filed}</td>
              <td className="py-1">
                {f.ok ? (
                  <a href={f.url} target="_blank" rel="noreferrer" className="text-cyan-200 underline-offset-2 hover:underline">
                    EDGAR ↗
                  </a>
                ) : (
                  <span className="text-rose-300">not downloaded</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {detail.notes.length > 0 && <p className="text-[11px] text-amber-200/80">{detail.notes.join(" ")}</p>}
    </div>
  );
}
