"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getAgent } from "@/lib/agents/registry";
import type { BriefKind, CompanyDetail, CompanyView, PricePerf, TickerData, TickersState } from "@/lib/ticker/types";
import Console from "@/components/hud/Console";

const AGENT_ID = "office-ticker";
const START = "__start";

/**
 * Ticker Lookup: a start tab where you give a ticker, then one tab per
 * company with its numbers, Quick and Deep briefs, and its own chat.
 */
export default function Tickers() {
  const agent = getAgent(AGENT_ID)!;
  const [state, setState] = useState<TickersState | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<string>(START);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/tickers", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setState((await res.json()) as TickersState);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  const busy = Boolean(state?.companies.some((c) => c.running || c.queued.length));

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, busy ? 5_000 : 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load, busy]);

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
          <span className="grid h-8 w-8 place-items-center rounded-full border border-cyan-300/60 font-mono text-[10px] font-bold">
            {agent.code}
          </span>
          <div>
            <h1 className="hud-glow font-mono text-sm font-bold tracking-[0.25em]">TICKER LOOKUP</h1>
            <p className="text-[11px] text-cyan-200/60">Quick brief first, Go deep when you want all 12 sections. Runs only when you ask.</p>
          </div>
        </div>
        <p className={`ml-auto font-mono text-[10px] ${running ? "blink text-amber-300" : "text-cyan-200/70"}`}>
          {running ? `● ${running.running === "deep" ? "DEEP" : "QUICK"} BRIEF ON ${running.symbol}` : `${companies.length} ${companies.length === 1 ? "COMPANY" : "COMPANIES"}`}
        </p>
      </header>

      {failed && (
        <p className="mx-4 mt-3 rounded border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
          Can&apos;t reach Agent World&apos;s server. Is it still running?
        </p>
      )}
      {state && !state.secReady && (
        <p className="mx-4 mt-3 rounded border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
          For SEC financials and filings, add <code>SEC_USER_AGENT=&quot;Your Name your@email.com&quot;</code> to <code>.env.local</code> (the SEC asks
          tools to say who they are), then restart Agent World.
        </p>
      )}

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
          <StartPanel
            companies={companies}
            loaded={Boolean(state)}
            onAdded={(symbol) => {
              void load().then(() => setTab(symbol));
            }}
            onOpen={setTab}
          />
          <div className="hud-panel min-h-[480px] xl:min-h-0">
            <Console
              agent={agent}
              busyElsewhere={false}
              onBusyChange={() => {}}
              title="General questions"
              subtitle="Comparisons, screens, anything across companies"
              intro="New companies go in the box on the left (each gets its own tab). Ask here for comparisons like 'JPM vs GS on credit quality'."
              starters={["Compare JPM and GS", "Which semis report earnings in the next two weeks?"]}
            />
          </div>
        </main>
      ) : (
        <CompanyTab key={open.symbol} company={open} onChanged={load} onRemoved={() => void load().then(() => setTab(START))} />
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

// ---------- Start tab ----------

function StartPanel({
  companies,
  loaded,
  onAdded,
  onOpen,
}: {
  companies: CompanyView[];
  loaded: boolean;
  onAdded: (symbol: string) => void;
  onOpen: (symbol: string) => void;
}) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [choices, setChoices] = useState<{ choices: { symbol: string; name: string }[]; angle: string | null } | null>(null);

  async function submit(body: Record<string, unknown>) {
    setSending(true);
    setError(null);
    setNote(null);
    try {
      const res = await fetch("/api/tickers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const out = await res.json();
      if (!res.ok) {
        setError(out.error ?? "Something went wrong.");
      } else if (out.choices) {
        setChoices({ choices: out.choices, angle: out.angle });
      } else {
        setChoices(null);
        setText("");
        setNote(out.note);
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
        <label htmlFor="ticker-input" className="hud-label block">
          Give me a ticker
        </label>
        <div className="flex gap-2">
          <input
            id="ticker-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="NVDA  is data center growth peaking into 2027?"
            className="min-w-0 flex-1 rounded border border-cyan-400/30 bg-[#04101f] px-3 py-2 text-sm placeholder:text-cyan-100/35 focus:border-cyan-300/70 focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            className="rounded border border-cyan-300/70 bg-cyan-400/15 px-4 py-2 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/25 disabled:opacity-40"
          >
            {sending ? "…" : "LOOK UP"}
          </button>
        </div>
        <p className="text-xs text-cyan-100/55">
          A ticker or company name, then any angle, thesis, time window, or question. It opens a tab for the company and writes a Quick brief.
        </p>
      </form>

      {error && (
        <p className="rounded border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
          {error}
        </p>
      )}
      {note && <p className="rounded border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">{note}</p>}
      {choices && (
        <div className="space-y-2 rounded border border-cyan-400/25 p-3">
          <p className="text-sm">Which one did you mean?</p>
          <div className="flex flex-wrap gap-2">
            {choices.choices.map((c) => (
              <button
                key={c.symbol}
                type="button"
                onClick={() => void submit({ symbol: c.symbol, angle: choices.angle ?? "" })}
                className="rounded border border-cyan-400/30 px-2.5 py-1 text-sm hover:bg-cyan-400/10"
              >
                <span className="font-mono font-bold">{c.symbol}</span> · {c.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <h2 className="hud-label mb-2">Your companies</h2>
        {!loaded ? (
          <p className="blink font-mono text-xs text-cyan-300/80">▸ Loading…</p>
        ) : companies.length === 0 ? (
          <p className="text-sm text-cyan-100/60">None yet. Look one up above.</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {companies.map((c) => (
              <li key={c.symbol}>
                <button
                  type="button"
                  onClick={() => onOpen(c.symbol)}
                  className="w-full rounded border border-cyan-400/20 bg-cyan-400/[0.03] p-3 text-left hover:bg-cyan-400/10"
                >
                  <p className="flex items-baseline gap-2">
                    <span className="font-mono text-sm font-bold">{c.symbol}</span>
                    <span className="truncate text-xs text-cyan-100/70">{c.name}</span>
                  </p>
                  {c.angle && <p className="mt-1 line-clamp-2 text-xs text-cyan-100/60">“{c.angle}”</p>}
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

function statusLine(c: CompanyView): string {
  if (c.running) return `● WRITING ${c.running.toUpperCase()} BRIEF`;
  if (c.queued.length) return `QUEUED: ${c.queued.join(", ").toUpperCase()}`;
  const parts = [c.quick.at ? `QUICK ${shortDate(c.quick.at)}` : "NO QUICK BRIEF", c.deep.at ? `DEEP ${shortDate(c.deep.at)}` : ""];
  return parts.filter(Boolean).join(" · ");
}

function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" }).toUpperCase();
}

// ---------- One company ----------

function CompanyTab({ company, onChanged, onRemoved }: { company: CompanyView; onChanged: () => Promise<void>; onRemoved: () => void }) {
  const agent = getAgent(AGENT_ID)!;
  const [detail, setDetail] = useState<CompanyDetail | null>(null);
  const [view, setView] = useState<BriefKind | null>(null);
  const [angle, setAngle] = useState(company.angle ?? "");
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const symbol = company.symbol;
  const working = Boolean(company.running || company.queued.length);
  const stamp = `${company.quick.at}-${company.deep.at}-${company.running}-${company.quick.error}-${company.deep.error}`;

  const load = useCallback(async () => {
    const res = await fetch(`/api/tickers/${encodeURIComponent(symbol)}`, { cache: "no-store" });
    if (res.ok) setDetail((await res.json()) as CompanyDetail);
  }, [symbol]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load, stamp]);

  async function act(body: Record<string, unknown>) {
    await fetch(`/api/tickers/${encodeURIComponent(symbol)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    await onChanged();
    await load();
  }

  async function remove() {
    await fetch(`/api/tickers/${encodeURIComponent(symbol)}`, { method: "DELETE" });
    onRemoved();
  }

  const shown: BriefKind = view ?? (detail?.briefs.deep ? "deep" : "quick");
  const text = detail?.briefs[shown] ?? null;
  const status = company[shown];
  const isRunning = (k: BriefKind) => company.running === k || company.queued.includes(k);

  return (
    <main className="grid grid-cols-[minmax(0,1fr)] min-h-0 flex-1 gap-3 p-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <section className="hud-panel flex min-h-[560px] flex-col xl:min-h-0">
        <div className="space-y-3 border-b border-cyan-400/15 p-4">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0">
              <h2 className="font-mono text-lg font-bold tracking-wider">{symbol}</h2>
              <p className="text-sm text-cyan-100/75">
                {detail?.data?.name ?? company.name}
                {detail?.data?.industry ? ` · ${titleCase(detail.data.industry)}` : ""}
              </p>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <ActionButton onClick={() => act({ action: "quick" })} disabled={isRunning("quick")}>
                {isRunning("quick") ? "QUICK…" : company.quick.at ? "REDO QUICK" : "QUICK BRIEF"}
              </ActionButton>
              <ActionButton primary onClick={() => act({ action: "deep" }).then(() => setView("deep"))} disabled={isRunning("deep")}>
                {isRunning("deep") ? "GOING DEEP…" : company.deep.at ? "REDO DEEP" : "GO DEEP"}
              </ActionButton>
              <ActionButton
                onClick={async () => {
                  setRefreshing(true);
                  await act({ action: "numbers" });
                  setRefreshing(false);
                }}
                disabled={refreshing}
                title="Prices and SEC numbers only. Free, no Claude."
              >
                {refreshing ? "UPDATING…" : "UPDATE NUMBERS"}
              </ActionButton>
              {company.cik !== null && (
                <Link
                  href={`/models?add=${encodeURIComponent(symbol)}`}
                  title="Hand this company to Model Builder"
                  className="rounded border border-cyan-400/30 px-3 py-1.5 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/10"
                >
                  BUILD MODEL →
                </Link>
              )}
              {confirmRemove ? (
                <span className="flex items-center gap-1">
                  <button type="button" onClick={remove} className="rounded border border-rose-400/60 bg-rose-500/15 px-2 py-1.5 text-xs text-rose-100">
                    Remove {symbol}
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

          <label className="block">
            <span className="hud-label">Angle or thesis</span>
            <textarea
              value={angle}
              onChange={(e) => setAngle(e.target.value)}
              onBlur={() => {
                if (angle.trim() !== (company.angle ?? "")) void act({ angle });
              }}
              rows={2}
              placeholder="Optional. Go deep tests it: evidence for and against, where you differ from the Street, what would prove you wrong."
              className="mt-1 w-full resize-y rounded border border-cyan-400/25 bg-[#04101f] px-3 py-2 text-sm placeholder:text-cyan-100/35 focus:border-cyan-300/70 focus:outline-none"
            />
          </label>

          {detail?.data ? <Numbers data={detail.data} /> : <p className="blink font-mono text-xs text-cyan-300/80">▸ Fetching numbers…</p>}
        </div>

        <div className="flex items-center gap-1 border-b border-cyan-400/15 px-3 pt-3" role="tablist">
          {(["quick", "deep"] as const).map((k) => (
            <TabButton key={k} active={shown === k} onClick={() => setView(k)}>
              {k === "quick" ? "Quick brief" : "Deep dive"}
              {isRunning(k) && <span className="blink ml-1.5 text-amber-300">●</span>}
            </TabButton>
          ))}
          {company[shown].at && <span className="ml-auto pb-1.5 font-mono text-[10px] text-cyan-300/70">{new Date(company[shown].at!).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>}
        </div>

        <div className="hud-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {status.error && (
            <p className="mb-3 rounded border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
              The last {shown} brief failed: {status.error}
            </p>
          )}
          {text ? (
            <article className="chat-md brief text-sm leading-relaxed text-cyan-50/95">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
            </article>
          ) : isRunning(shown) ? (
            <p className="blink font-mono text-xs text-amber-300">
              ▸ {shown === "quick" ? "Writing the Quick brief (a few minutes)…" : "Going deep: 15 to 25 searches on Opus, usually 5 to 15 minutes…"}
            </p>
          ) : shown === "deep" ? (
            <p className="text-sm text-cyan-100/70">
              No deep dive yet. Press <b>Go deep</b> for all 12 sections{company.angle ? ", including a test of your thesis" : ""}.
            </p>
          ) : (
            <p className="text-sm text-cyan-100/70">No Quick brief yet.</p>
          )}
          {working && text && <p className="blink mt-3 font-mono text-[10px] text-amber-300">▸ A new brief is being written. This one stays until it&apos;s done.</p>}
        </div>
      </section>

      <div className="hud-panel min-h-[480px] xl:min-h-0">
        <Console
          agent={agent}
          busyElsewhere={false}
          onBusyChange={() => {}}
          thread={`t-${symbol}`}
          title={`Ask about ${symbol}`}
          subtitle="Knows this company's briefs and numbers"
          intro={`Ask follow-ups on ${symbol}, pressure-test your thesis, or compare it with peers.`}
          starters={[`What would make the bear case right on ${symbol}?`, `How does ${symbol} compare with its closest peer?`]}
        />
      </div>
    </main>
  );
}

function ActionButton({
  children,
  onClick,
  disabled,
  primary,
  title,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`rounded border px-3 py-1.5 font-mono text-[11px] font-bold tracking-widest disabled:opacity-40 ${
        primary ? "border-cyan-300/70 bg-cyan-400/20 hover:bg-cyan-400/30" : "border-cyan-400/30 hover:bg-cyan-400/10"
      }`}
    >
      {children}
    </button>
  );
}

// ---------- Numbers (from plain code, free) ----------

const pct = (n: number | null) => (n === null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`);
const tone = (n: number | null) => (n === null ? "" : n >= 0 ? "text-emerald-300" : "text-rose-300");
const money = (n: number | null) => {
  if (n === null) return "—";
  const a = Math.abs(n);
  if (a >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(0)}M`;
  return `$${n.toFixed(0)}`;
};

function Numbers({ data }: { data: TickerData }) {
  const rows: [string, PricePerf | null][] = [
    [data.symbol, data.stock],
    [data.sectorEtf ? `${data.sectorEtf.symbol} sector` : "", data.sector],
    ["SPY", data.spy],
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-xs">
        <Stat label="PRICE" value={data.stock.price === null ? "—" : data.stock.price.toFixed(2)} />
        <Stat label="MKT CAP" value={money(data.marketCap)} />
        <Stat label="52W RANGE" value={data.low52 !== null && data.high52 !== null ? `${data.low52.toFixed(2)} – ${data.high52.toFixed(2)}` : "—"} />
        <Stat label="FORM 4s (90D)" value={data.insiderFilings90d === null ? "—" : String(data.insiderFilings90d)} />
        <span className="self-end text-[10px] text-cyan-300/50">as of {new Date(data.fetchedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <table className="w-full text-xs">
          <thead className="text-cyan-300/70">
            <tr>
              <th className="py-1 text-left font-normal" />
              {["1M", "3M", "YTD", "1Y"].map((h) => (
                <th key={h} className="py-1 text-right font-normal">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows
              .filter(([label, p]) => label && p)
              .map(([label, p]) => (
                <tr key={label} className="border-t border-cyan-400/10">
                  <td className="py-1 pr-2">{label}</td>
                  {[p!.m1, p!.m3, p!.ytd, p!.y1].map((v, i) => (
                    <td key={i} className={`py-1 text-right ${tone(v)}`}>
                      {pct(v)}
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
        {data.quarters.length > 0 ? (
          <table className="w-full text-xs">
            <thead className="text-cyan-300/70">
              <tr>
                {["Quarter", "Revenue", "YoY", "Op margin", "EPS", "YoY"].map((h, i) => (
                  <th key={i} className={`py-1 font-normal ${i ? "text-right" : "text-left"}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="font-mono">
              {data.quarters.map((q) => (
                <tr key={q.end} className="border-t border-cyan-400/10">
                  <td className="py-1 pr-2" title={`Period ended ${q.end}`}>
                    {q.label}
                    {q.derived ? "*" : ""}
                  </td>
                  <td className="py-1 text-right">{money(q.revenue)}</td>
                  <td className={`py-1 text-right ${tone(q.revenueYoY)}`}>{pct(q.revenueYoY)}</td>
                  <td className="py-1 text-right">{q.operatingMargin === null ? "—" : `${q.operatingMargin.toFixed(1)}%`}</td>
                  <td className="py-1 text-right">{q.eps === null ? "—" : `$${q.eps.toFixed(2)}`}</td>
                  <td className={`py-1 text-right ${tone(q.epsYoY)}`}>{pct(q.epsYoY)}</td>
                </tr>
              ))}
            </tbody>
            <caption className="caption-bottom pt-1 text-left text-[10px] text-cyan-300/50">
              GAAP, from SEC filings{data.quarters.some((q) => q.derived) ? "; *Q4 = full year minus Q1–Q3" : ""}
            </caption>
          </table>
        ) : (
          <p className="text-xs text-cyan-100/55">No quarterly SEC numbers for this company.</p>
        )}
      </div>
      {data.notes.length > 0 && <p className="text-[11px] text-amber-200/80">{data.notes.join(" ")}</p>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <span>
      <span className="block text-[9px] tracking-widest text-cyan-300/60">{label}</span>
      <span className="text-sm text-cyan-50">{value}</span>
    </span>
  );
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b[a-z]/g, (m) => m.toUpperCase());
}
