"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getAgent } from "@/lib/agents/registry";
import Console from "@/components/hud/Console";
import HandoffBar from "@/components/hud/HandoffBar";

const AGENT_ID = "office-thinker";
const START = "__start";

interface Catalyst {
  date: string;
  text: string;
}

interface WatchRow {
  symbol: string;
  name: string;
  addedAt: number;
  price: number | null;
  changePct: number | null;
  asOf: string | null;
  thesis: string | null;
  next: Catalyst[];
  dueInDays: number | null;
  hasBrief: boolean;
  model: "none" | "planned" | "built" | "thesis";
}

/**
 * Pitch Thinker: a brainstorm chat and watchlist, then one chat per company
 * (Round 1 ideas → Round 2 thesis), with the company's shared dossier beside it.
 */
export default function Pitch() {
  const agent = getAgent(AGENT_ID)!;
  const [rows, setRows] = useState<WatchRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<string>(START);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/pitch", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setRows((await res.json()).companies as WatchRow[]);
      setFailed(false);
    } catch {
      setFailed(true);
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

  const companies = rows ?? [];
  const open = tab === START ? null : companies.find((c) => c.symbol === tab) ?? null;
  const soon = companies.filter((c) => c.dueInDays !== null && c.dueInDays <= 3);

  return (
    <div className="hud-bg flex min-h-screen flex-col text-cyan-50 xl:h-screen xl:overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-cyan-400/20 px-4 py-2.5">
        <Link href="/" className="hud-label rounded border border-cyan-400/30 px-2.5 py-1.5 hover:bg-cyan-400/10">
          ← Core
        </Link>
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full border border-cyan-300/60 font-mono text-[10px] font-bold">{agent.code}</span>
          <div>
            <h1 className="hud-glow font-mono text-sm font-bold tracking-[0.25em]">PITCH THINKER</h1>
            <p className="text-[11px] text-cyan-200/60">Brainstorm on Sonnet, develop a company&apos;s thesis on Opus. Shares memory with every agent.</p>
          </div>
        </div>
        {soon.length > 0 && (
          <p className="ml-auto font-mono text-[10px] text-amber-300">
            ● {soon.map((c) => `${c.symbol} ${c.dueInDays === 0 ? "TODAY" : `IN ${c.dueInDays}D`}`).join(" · ")}
          </p>
        )}
      </header>

      {failed && (
        <p className="mx-4 mt-3 rounded border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
          Can&apos;t reach Agent World&apos;s server. Is it still running?
        </p>
      )}
      <HandoffBar />

      <nav className="hud-scroll flex shrink-0 items-end gap-1 overflow-x-auto border-b border-cyan-400/15 px-3 pt-3" role="tablist">
        <TabButton active={tab === START} onClick={() => setTab(START)}>
          + Brainstorm
        </TabButton>
        {companies.map((c) => (
          <TabButton key={c.symbol} active={tab === c.symbol} onClick={() => setTab(c.symbol)}>
            <span className="font-mono">{c.symbol}</span>
            {c.dueInDays !== null && c.dueInDays <= 3 && <span className="ml-1.5 text-amber-300">●</span>}
          </TabButton>
        ))}
      </nav>

      {!open ? (
        <main className="grid grid-cols-[minmax(0,1fr)] min-h-0 flex-1 gap-3 p-3 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <section className="hud-panel flex min-h-[480px] flex-col gap-4 overflow-y-auto p-4 xl:min-h-0">
            <OpenCompany onOpened={(s) => void load().then(() => setTab(s))} />
            <Watchlist rows={rows} onOpen={setTab} />
          </section>
          <div className="hud-panel min-h-[480px] xl:min-h-0">
            <Console
              agent={agent}
              busyElsewhere={false}
              onBusyChange={() => {}}
              title="Brainstorm"
              subtitle="Themes, sectors, screens · Sonnet"
              intro="Give a theme, a macro view, or a constraint, or nothing and I'll propose themes from current conditions. Open a company with the box on the left to dig in."
              starters={agent.starters}
            />
          </div>
        </main>
      ) : (
        <CompanyTab key={open.symbol} row={open} onRemoved={() => void load().then(() => setTab(START))} />
      )}
    </div>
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

function OpenCompany({ onOpened }: { onOpened: (symbol: string) => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<{ symbol: string; name: string }[] | null>(null);

  async function submit(body: Record<string, unknown>) {
    setError(null);
    const res = await fetch("/api/pitch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const out = await res.json();
    if (!res.ok) setError(out.error ?? "Something went wrong.");
    else if (out.choices) setChoices(out.choices);
    else {
      setChoices(null);
      setText("");
      onOpened(out.company.symbol);
    }
  }

  return (
    <div className="space-y-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) void submit({ text });
        }}
        className="space-y-2"
      >
        <label htmlFor="pitch-input" className="hud-label block">
          Dig into a company
        </label>
        <div className="flex gap-2">
          <input
            id="pitch-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="HSY"
            className="min-w-0 flex-1 rounded border border-cyan-400/30 bg-[#04101f] px-3 py-2 text-sm placeholder:text-cyan-100/35 focus:border-cyan-300/70 focus:outline-none"
          />
          <button type="submit" disabled={!text.trim()} className="rounded border border-cyan-300/70 bg-cyan-400/15 px-4 py-2 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/25 disabled:opacity-40">
            OPEN
          </button>
        </div>
        <p className="text-xs text-cyan-100/55">Opens a chat for the company and adds it to your watchlist.</p>
      </form>
      {error && <p className="rounded border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">{error}</p>}
      {choices && (
        <div className="flex flex-wrap gap-2">
          {choices.map((c) => (
            <button key={c.symbol} type="button" onClick={() => void submit({ symbol: c.symbol })} className="rounded border border-cyan-400/30 px-2.5 py-1 text-sm hover:bg-cyan-400/10">
              <span className="font-mono font-bold">{c.symbol}</span> · {c.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const MODEL_LABEL = { none: "—", planned: "plan", built: "built", thesis: "thesis" } as const;

function Watchlist({ rows, onOpen }: { rows: WatchRow[] | null; onOpen: (s: string) => void }) {
  return (
    <div>
      <h2 className="hud-label mb-2">Watchlist</h2>
      {!rows ? (
        <p className="blink font-mono text-xs text-cyan-300/80">▸ Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-cyan-100/60">Empty. Every company you open goes here with its price and catalyst dates.</p>
      ) : (
        <table className="w-full text-xs">
          <thead className="text-cyan-300/70">
            <tr>
              {["", "Price", "Day", "Next catalyst", "Brief", "Model"].map((h, i) => (
                <th key={i} className={`py-1 font-normal ${i === 1 || i === 2 ? "pl-3 text-right" : "text-left"} ${i >= 3 ? "pl-3" : ""}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.symbol} className="cursor-pointer border-t border-cyan-400/10 align-top hover:bg-cyan-400/5" onClick={() => onOpen(r.symbol)}>
                <td className="py-1.5 pr-2">
                  <span className="font-mono font-bold">{r.symbol}</span>
                  {r.thesis && <p className="line-clamp-2 max-w-xs text-[11px] text-cyan-100/60">{r.thesis}</p>}
                </td>
                <td className="py-1.5 pl-3 text-right font-mono">{r.price === null ? "—" : r.price.toFixed(2)}</td>
                <td className={`py-1.5 text-right font-mono ${r.changePct === null ? "" : r.changePct >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                  {r.changePct === null ? "—" : `${r.changePct >= 0 ? "+" : ""}${r.changePct.toFixed(1)}%`}
                </td>
                <td className="py-1.5 pl-3">
                  {r.next[0] ? (
                    <span className={r.dueInDays !== null && r.dueInDays <= 3 ? "text-amber-300" : ""}>
                      <span className="font-mono">{r.next[0].date}</span> {r.next[0].text}
                      {r.dueInDays !== null && r.dueInDays <= 3 && <b> · {r.dueInDays === 0 ? "today" : `in ${r.dueInDays}d`}</b>}
                    </span>
                  ) : (
                    <span className="text-cyan-100/40">none dated yet</span>
                  )}
                </td>
                <td className="py-1.5 pl-3">{r.hasBrief ? "✓" : "—"}</td>
                <td className="py-1.5 pl-3">{MODEL_LABEL[r.model]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function CompanyTab({ row, onRemoved }: { row: WatchRow; onRemoved: () => void }) {
  const agent = getAgent(AGENT_ID)!;
  const [dossier, setDossier] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [panel, setPanel] = useState<"ideas" | "model">("ideas");
  const [versions, setVersions] = useState<string[]>([]);
  const symbol = row.symbol;
  const modelAgent = getAgent("office-model")!;

  // Catalyst versions of the model (<SYM>_Model_vN.xlsx), for the download link.
  const loadVersions = useCallback(async () => {
    if (row.model === "none") return;
    const res = await fetch(`/api/models/${encodeURIComponent(symbol)}`, { cache: "no-store" });
    if (res.ok) setVersions(((await res.json()).versions as string[] | undefined) ?? []);
  }, [symbol, row.model]);

  useEffect(() => {
    if (panel !== "model") return;
    const first = setTimeout(loadVersions, 0);
    const timer = setInterval(loadVersions, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [panel, loadVersions]);

  const load = useCallback(async () => {
    const res = await fetch(`/api/pitch/${encodeURIComponent(symbol)}`, { cache: "no-store" });
    if (res.ok) setDossier((await res.json()).dossier);
  }, [symbol]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 20_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  async function quickBrief() {
    const res = await fetch("/api/tickers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbol }) });
    setNote(res.ok ? "Ticker Lookup is writing a Quick brief. Its Top 5 lands in the dossier when done." : "Couldn't start the brief.");
  }

  async function thesisToModel() {
    const res = await fetch(`/api/models/${encodeURIComponent(symbol)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "thesis" }) });
    setNote(res.ok ? "Model Builder is writing your thesis into a copy of the model (Opus). Download it from the Model Builder tab." : "Start and build the model first.");
  }

  // Keep the auto blocks' line breaks when rendered as Markdown.
  const shown = (dossier ?? "").replace(/<!-- \/?auto:\w+ -->/g, "").replace(/([^\n])\n(?!\n|- |\d+\. |#)/g, "$1  \n");

  return (
    <main className="grid grid-cols-[minmax(0,1fr)] min-h-0 flex-1 gap-3 p-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <section className="hud-panel flex min-h-[520px] flex-col xl:min-h-0">
        <div className="space-y-2 border-b border-cyan-400/15 p-4">
          <div className="flex flex-wrap items-start gap-2">
            <div>
              <h2 className="font-mono text-lg font-bold tracking-wider">{symbol}</h2>
              <p className="text-sm text-cyan-100/75">
                {row.name}
                {row.price !== null && (
                  <span className="ml-2 font-mono">
                    {row.price.toFixed(2)}{" "}
                    <span className={row.changePct !== null && row.changePct < 0 ? "text-rose-300" : "text-emerald-300"}>
                      {row.changePct === null ? "" : `${row.changePct >= 0 ? "+" : ""}${row.changePct.toFixed(1)}%`}
                    </span>
                  </span>
                )}
              </p>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              {!row.hasBrief && <SmallButton onClick={quickBrief}>QUICK BRIEF</SmallButton>}
              <Link href={`/tickers`} className="rounded border border-cyan-400/30 px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-widest hover:bg-cyan-400/10">
                TICKER LOOKUP
              </Link>
              {row.model === "none" ? (
                <Link href={`/models?add=${encodeURIComponent(symbol)}`} className="rounded border border-cyan-400/30 px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-widest hover:bg-cyan-400/10">
                  START MODEL →
                </Link>
              ) : row.model === "built" || row.model === "thesis" ? (
                <>
                  <SmallButton onClick={thesisToModel}>THESIS → MODEL</SmallButton>
                  <SmallButton onClick={() => setPanel("model")}>ADD CATALYST TO MODEL</SmallButton>
                </>
              ) : (
                <Link href="/models" className="rounded border border-cyan-400/30 px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-widest hover:bg-cyan-400/10">
                  MODEL PLAN
                </Link>
              )}
              {confirmRemove ? (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch(`/api/pitch/${encodeURIComponent(symbol)}`, { method: "DELETE" });
                      onRemoved();
                    }}
                    className="rounded border border-rose-400/60 bg-rose-500/15 px-2 py-1.5 text-xs text-rose-100"
                  >
                    Remove {symbol}
                  </button>
                  <button type="button" onClick={() => setConfirmRemove(false)} className="px-2 py-1.5 text-xs text-cyan-100/70">
                    Cancel
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setConfirmRemove(true)} className="px-2 py-1.5 text-xs text-cyan-100/50 hover:text-rose-200">
                  Remove
                </button>
              )}
            </div>
          </div>
          {note && <p className="text-xs text-amber-100">{note}</p>}
          <p className="hud-label">Shared memory: what every agent knows about {symbol}</p>
        </div>
        <div className="hud-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {dossier === null ? (
            <p className="blink font-mono text-xs text-cyan-300/80">▸ Loading…</p>
          ) : (
            <article className="chat-md brief text-sm leading-relaxed text-cyan-50/95">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{shown}</ReactMarkdown>
            </article>
          )}
        </div>
      </section>

      <div className="hud-panel flex min-h-[520px] flex-col xl:min-h-0">
        <div className="flex items-center gap-1 border-b border-cyan-400/15 px-3 pt-2" role="tablist">
          {(
            [
              ["ideas", "Ideas & thesis"],
              ["model", "Add to model"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={panel === id}
              onClick={() => setPanel(id)}
              className={`hud-label rounded-t px-3 py-1.5 ${panel === id ? "border-b-2 border-cyan-300 text-cyan-50" : "text-cyan-300/60 hover:text-cyan-100"}`}
            >
              {label}
            </button>
          ))}
          {panel === "model" && versions.length > 0 && (
            <a
              href={`/api/models/${encodeURIComponent(symbol)}/file?name=${encodeURIComponent(versions[versions.length - 1])}`}
              className="ml-auto rounded border border-cyan-400/30 px-2.5 py-1 font-mono text-[10px] font-bold tracking-widest hover:bg-cyan-400/10"
            >
              ⤓ {versions[versions.length - 1]}
            </a>
          )}
        </div>
        <div className="min-h-0 flex-1">
          {panel === "ideas" ? (
            <Console
              key="ideas"
              agent={agent}
              busyElsewhere={false}
              onBusyChange={() => {}}
              thread={`p-${symbol}`}
              title={`${symbol} ideas`}
              subtitle="Round 1 ideas → Round 2 thesis · Opus"
              intro={`Ask "anything in ${symbol}?" for Round 1 idea cards, then pick one to develop into a thesis. The thesis, dated catalysts and model inputs are saved to shared memory.`}
              starters={[`Anything in ${symbol}?`, `What's the best short case on ${symbol}?`]}
            />
          ) : (
            <Console
              key="model"
              agent={modelAgent}
              busyElsewhere={false}
              onBusyChange={() => {}}
              thread={`c-${symbol}`}
              title={`${symbol} → model`}
              subtitle="Catalyst engine · Model Builder · Opus"
              intro={
                row.model === "none"
                  ? `Build the ${symbol} model first (START MODEL →), then come back to add catalysts to it.`
                  : `Tell Model Builder which thesis or catalyst to add. It first explains the mechanism (which line it hits, the causal chain, the inputs and timing) and asks what's unclear; once you confirm, it builds a catalyst engine under Revenue Build, ties it into the model, checks it, and saves a new version (v2, v3…) with a Revision Log line and an EPS / price-target bridge.`
              }
              starters={[
                `Add the main catalyst from the ${symbol} thesis to the model`,
                `Which catalysts in the ${symbol} thesis could go into the model?`,
              ]}
            />
          )}
        </div>
      </div>
    </main>
  );
}

function SmallButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="rounded border border-cyan-400/30 px-2.5 py-1.5 font-mono text-[10px] font-bold tracking-widest hover:bg-cyan-400/10">
      {children}
    </button>
  );
}
