/**
 * Ticker Lookup numbers, fetched with plain code before Claude runs so the
 * brief doesn't spend searches (or plan usage) on them. Free sources, no keys:
 *  - Yahoo Finance's public chart endpoint: price, returns, 52-week range
 *  - SEC EDGAR: company list, industry, filings, quarterly XBRL financials
 * SEC asks automated tools to say who they are, so set SEC_USER_AGENT in
 * .env.local (your name and email). Anything that fails shows "unavailable".
 */
import fs from "node:fs";
import path from "node:path";
import type { Filing, PricePerf, QuarterRow, TickerData } from "../ticker/types";
import { systemDir } from "./paths";

const YAHOO_HEADERS = { "User-Agent": "Mozilla/5.0 (Macintosh) AgentWorld/1.0", Accept: "application/json" };

export function secReady(): boolean {
  return Boolean(process.env.SEC_USER_AGENT?.trim());
}

export function secHeaders(): Record<string, string> {
  return { "User-Agent": process.env.SEC_USER_AGENT?.trim() || "AgentWorld personal research tool", Accept: "application/json" };
}

export async function getJson(url: string, headers: Record<string, string>, timeout = 15_000): Promise<unknown> {
  const res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json();
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// ---------- SEC company list (cached on disk for a week) ----------

export interface SecCompany {
  cik: number;
  ticker: string;
  title: string;
}

const g = globalThis as typeof globalThis & { __agentWorldSecList?: { at: number; list: SecCompany[] } };

export async function secCompanies(): Promise<SecCompany[] | null> {
  const week = 7 * 86_400_000;
  if (g.__agentWorldSecList && Date.now() - g.__agentWorldSecList.at < week) return g.__agentWorldSecList.list;
  const file = path.join(systemDir(), "sec-tickers.json");
  try {
    const stat = fs.statSync(/*turbopackIgnore: true*/ file);
    if (Date.now() - stat.mtimeMs < week) {
      const list = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8")) as SecCompany[];
      g.__agentWorldSecList = { at: stat.mtimeMs, list };
      return list;
    }
  } catch {
    // No cache yet.
  }
  try {
    const raw = (await getJson("https://www.sec.gov/files/company_tickers.json", secHeaders())) as Record<string, { cik_str: number; ticker: string; title: string }>;
    const list = Object.values(raw).map((c) => ({ cik: c.cik_str, ticker: c.ticker.toUpperCase(), title: c.title }));
    fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
    fs.writeFileSync(/*turbopackIgnore: true*/ file, JSON.stringify(list));
    g.__agentWorldSecList = { at: Date.now(), list };
    return list;
  } catch {
    // Fall back to an old cache if there is one.
    try {
      return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8")) as SecCompany[];
    } catch {
      return null;
    }
  }
}

// ---------- Resolving what the user typed ----------

export type Resolution =
  | { kind: "found"; symbol: string; name: string; cik: number | null; angle: string | null; note?: string }
  | { kind: "choose"; choices: { symbol: string; name: string }[]; angle: string | null }
  | { kind: "none"; message: string };

const TICKER_LIKE = /^\$?[A-Za-z]{1,5}(?:[.-][A-Za-z]{1,2})?$/;

/** SEC writes class shares with a dash (BRK-B); people often type a dot. */
function normTicker(s: string): string {
  return s.replace(/^\$/, "").toUpperCase().replace(".", "-");
}

function normName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[.,&'’]/g, " ")
    .replace(/\b(inc|corp|corporation|co|company|ltd|plc|holdings?|group|the|class [a-c])\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Turns "NVDA is data center growth peaking?" or "Apple, services margins"
 * into a ticker plus the angle, without using Claude.
 */
export function resolveInput(text: string, list: SecCompany[] | null): Resolution {
  const clean = text.trim().replace(/\s+/g, " ");
  if (!clean) return { kind: "none", message: "Type a ticker or company name." };

  // Ticker first: "NVDA", "$nvda", "BRK.B", optionally followed by the angle.
  const [first, ...more] = clean.split(" ");
  const firstWord = first.replace(/[,:;—–-]+$/, "");
  const restAfterFirst = more.join(" ").replace(/^[,:;—–-]+\s*/, "").trim() || null;
  const looksLikeTicker = TICKER_LIKE.test(firstWord);
  const typedAsTicker = looksLikeTicker && /^\$|^[A-Z]{1,5}(?:[.-][A-Z]{1,2})?$/.test(firstWord);
  const tickerHit = looksLikeTicker ? list?.find((c) => c.ticker === normTicker(firstWord)) : undefined;
  const asTicker = (c: SecCompany): Resolution => ({ kind: "found", symbol: c.ticker, name: c.title, cik: c.cik, angle: restAfterFirst });
  if (tickerHit && typedAsTicker) return asTicker(tickerHit);

  const byName = list ? findByName(clean, list) : null;
  if (tickerHit) {
    // "Ford" could be Ford Motor (F) or the ticker FORD: ask.
    if (byName?.kind === "found" && byName.symbol !== tickerHit.ticker) {
      return { kind: "choose", choices: [{ symbol: byName.symbol, name: byName.name }, { symbol: tickerHit.ticker, name: tickerHit.title }], angle: byName.angle };
    }
    if (byName?.kind === "choose" && !byName.choices.some((c) => c.symbol === tickerHit.ticker)) {
      return { ...byName, choices: [...byName.choices.slice(0, 5), { symbol: tickerHit.ticker, name: tickerHit.title }] };
    }
    return asTicker(tickerHit);
  }
  if (byName && byName.kind !== "none") return byName;
  if (typedAsTicker) {
    // Typed like a ticker but not an SEC filer: still look it up with prices and the web.
    const t = normTicker(firstWord);
    return {
      kind: "found",
      symbol: t,
      name: t,
      cik: null,
      angle: restAfterFirst,
      note: list ? "Not on the SEC's list (an ETF or a foreign listing?), so the brief uses prices and the web only." : "The SEC list couldn't be loaded, so the brief uses prices and the web only.",
    };
  }
  if (!list) return { kind: "none", message: "Couldn't load the SEC company list. Try the ticker in capitals, like NVDA." };
  return byName ?? { kind: "none", message: "Type a ticker or company name." };
}

/** Company name: everything before the first comma, colon, dash, or question mark. */
function findByName(clean: string, list: SecCompany[]): Resolution {
  const sep = clean.search(/[,:;?—–]| - /);
  const head = (sep > 0 ? clean.slice(0, sep) : clean).trim();
  const angle = sep > 0 ? clean.slice(sep).replace(/^[,:;?—–\s-]+/, "").trim() || null : null;
  const want = normName(head);
  if (!want) return { kind: "none", message: "Type a ticker or company name." };

  const exact = list.filter((c) => normName(c.title) === want);
  const pool = exact.length ? exact : list.filter((c) => normName(c.title).startsWith(`${want} `));
  // The SEC list puts the main share class first for each company.
  const byCik = new Map<number, SecCompany>();
  for (const c of pool) if (!byCik.has(c.cik)) byCik.set(c.cik, c);
  const unique = [...byCik.values()];
  if (unique.length === 1) {
    const c = unique[0];
    return { kind: "found", symbol: c.ticker, name: c.title, cik: c.cik, angle };
  }
  if (unique.length > 1) {
    return { kind: "choose", choices: unique.slice(0, 6).map((c) => ({ symbol: c.ticker, name: c.title })), angle };
  }
  return { kind: "none", message: `Couldn't find "${head}". Try the ticker, like NVDA.` };
}

// ---------- Prices (Yahoo chart) ----------

interface Series {
  times: number[];
  closes: (number | null)[];
  highs: (number | null)[];
  lows: (number | null)[];
  price: number | null;
  asOf: string | null;
  currency: string | null;
  high52: number | null;
  low52: number | null;
}

export function parseYahooSeries(json: unknown): Series | null {
  const r = (json as { chart?: { result?: Record<string, unknown>[] } })?.chart?.result?.[0];
  if (!r) return null;
  const meta = (r.meta ?? {}) as Record<string, unknown>;
  const quote = ((r.indicators as { quote?: Record<string, (number | null)[]>[] })?.quote?.[0] ?? {}) as Record<string, (number | null)[]>;
  const times = ((r.timestamp as number[]) ?? []).map((t) => t * 1000);
  const closes = quote.close ?? [];
  const lastClose = [...closes].reverse().find((c) => typeof c === "number") ?? null;
  const price = num(meta.regularMarketPrice) ?? lastClose;
  const time = num(meta.regularMarketTime);
  return {
    times,
    closes,
    highs: quote.high ?? [],
    lows: quote.low ?? [],
    price,
    asOf: time ? new Date(time * 1000).toISOString() : null,
    currency: typeof meta.currency === "string" ? meta.currency : null,
    high52: num(meta.fiftyTwoWeekHigh),
    low52: num(meta.fiftyTwoWeekLow),
  };
}

/** The last close on or before a time. */
function closeAt(s: Series, at: number): number | null {
  let found: number | null = null;
  for (let i = 0; i < s.times.length; i++) {
    if (s.times[i] > at) break;
    if (typeof s.closes[i] === "number") found = s.closes[i];
  }
  return found;
}

export function performance(symbol: string, s: Series | null, now = new Date()): PricePerf {
  if (!s || s.price === null) return { symbol, price: null, asOf: null, m1: null, m3: null, ytd: null, y1: null };
  const ago = (months: number) => {
    const d = new Date(now);
    d.setMonth(d.getMonth() - months);
    return d.getTime();
  };
  const change = (base: number | null) => (base ? ((s.price! - base) / base) * 100 : null);
  const yearStart = new Date(now.getFullYear(), 0, 1).getTime() - 1;
  return {
    symbol,
    price: s.price,
    asOf: s.asOf,
    m1: change(closeAt(s, ago(1))),
    m3: change(closeAt(s, ago(3))),
    ytd: change(closeAt(s, yearStart)),
    y1: change(closeAt(s, ago(12))),
  };
}

async function fetchSeries(symbol: string): Promise<Series | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=2y&interval=1d`;
    return parseYahooSeries(await getJson(url, YAHOO_HEADERS, 10_000));
  } catch {
    return null;
  }
}

// ---------- Sector ETF from the SEC industry code ----------

/** A few big companies whose SEC code points at the wrong sector. */
const SECTOR_OVERRIDES: Record<string, string> = {
  GOOGL: "XLC", GOOG: "XLC", META: "XLC", NFLX: "XLC", DIS: "XLC",
  AMZN: "XLY", TSLA: "XLY", V: "XLF", MA: "XLF", PYPL: "XLF", AXP: "XLF",
  UBER: "XLI", BKNG: "XLY", ABNB: "XLY", CRM: "XLK", ORCL: "XLK", ADBE: "XLK",
};

const SECTOR_LABELS: Record<string, string> = {
  XLK: "Technology Select Sector SPDR",
  XLC: "Communication Services Select Sector SPDR",
  XLY: "Consumer Discretionary Select Sector SPDR",
  XLP: "Consumer Staples Select Sector SPDR",
  XLF: "Financial Select Sector SPDR",
  XLV: "Health Care Select Sector SPDR",
  XLI: "Industrial Select Sector SPDR",
  XLE: "Energy Select Sector SPDR",
  XLB: "Materials Select Sector SPDR",
  XLU: "Utilities Select Sector SPDR",
  XLRE: "Real Estate Select Sector SPDR",
};

/** Rough map from SEC SIC code to a sector SPDR. Claude is told it's a guess. */
export function sectorFor(symbol: string, sic: number | null): string | null {
  if (SECTOR_OVERRIDES[symbol]) return SECTOR_OVERRIDES[symbol];
  if (sic === null) return null;
  const inRange = (a: number, b: number) => sic >= a && sic <= b;
  if ([1311, 1381, 1382, 1389, 2911, 4922, 4923].includes(sic) || inRange(1300, 1399) || inRange(2900, 2999)) return "XLE";
  if (inRange(1000, 1499)) return "XLB";
  if (inRange(1500, 1799)) return "XLI";
  if (inRange(2000, 2199) || inRange(2840, 2844) || [5331, 5411, 5412, 5912, 5122, 5141].includes(sic)) return "XLP";
  if (inRange(2830, 2836)) return "XLV";
  if (inRange(2700, 2799)) return "XLC";
  if (inRange(2200, 2399) || inRange(2500, 2599) || inRange(3100, 3199) || [3630, 3651, 3711, 3713, 3714, 3716, 3751, 3790].includes(sic)) return "XLY";
  if (inRange(2400, 2499) || inRange(2600, 2699) || inRange(2800, 2899) || inRange(3000, 3099) || inRange(3200, 3399)) return "XLB";
  if (inRange(3840, 3851) || inRange(8000, 8099) || [3826, 8731].includes(sic)) return "XLV";
  if (inRange(3570, 3579) || inRange(3600, 3699) || inRange(3800, 3899) || inRange(7370, 7379)) return "XLK";
  if (inRange(3400, 3599) || inRange(3700, 3799) || inRange(4000, 4799) || inRange(5000, 5199) || inRange(8700, 8799) || sic === 4955) return "XLI";
  if (inRange(4800, 4899) || inRange(7800, 7989)) return "XLC";
  if (inRange(4900, 4999)) return "XLU";
  if (inRange(6500, 6599) || sic === 6798) return "XLRE";
  if (inRange(6000, 6799)) return "XLF";
  if (inRange(5200, 5999) || inRange(7000, 7099) || inRange(7200, 7299) || inRange(7990, 7999) || inRange(3900, 3999)) return "XLY";
  return null;
}

// ---------- SEC filings and XBRL financials ----------

const REVENUE = [
  "RevenueFromContractWithCustomerExcludingAssessedTax",
  "Revenues",
  "SalesRevenueNet",
  "RevenueFromContractWithCustomerIncludingAssessedTax",
  "RevenuesNetOfInterestExpense",
];

interface Fact {
  start?: string;
  end: string;
  val: number;
  fy?: number;
  fp?: string;
  form?: string;
  filed?: string;
}

const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

function factsFor(facts: Record<string, unknown>, concept: string, unit: string): Fact[] {
  const gaap = (facts as { facts?: { "us-gaap"?: Record<string, { units?: Record<string, Fact[]> }> } }).facts?.["us-gaap"];
  return gaap?.[concept]?.units?.[unit] ?? [];
}

/** Quarterly values by period end; Q4 is worked out from the full year when the 10-K only gives the year. */
export function quarterly(list: Fact[]): Map<string, { val: number; derived: boolean; fy?: number; fp?: string }> {
  // Value from the latest filing (picks up restatements); fiscal labels from the
  // first filing, because later filings repeat old quarters under their own fy.
  const latest = (rows: Fact[]) => {
    const byEnd = new Map<string, Fact>();
    const first = new Map<string, Fact>();
    for (const f of rows) {
      const prev = byEnd.get(f.end);
      if (!prev || (f.filed ?? "") > (prev.filed ?? "")) byEnd.set(f.end, f);
      const orig = first.get(f.end);
      if (!orig || (f.filed ?? "") < (orig.filed ?? "")) first.set(f.end, f);
    }
    for (const [end, f] of byEnd) byEnd.set(end, { ...f, fy: first.get(end)?.fy, fp: first.get(end)?.fp });
    return byEnd;
  };
  const quarters = latest(list.filter((f) => f.start && days(f.start, f.end) >= 80 && days(f.start, f.end) <= 100));
  const years = latest(list.filter((f) => f.start && days(f.start, f.end) >= 350 && days(f.start, f.end) <= 380));
  const out = new Map<string, { val: number; derived: boolean; fy?: number; fp?: string }>();
  for (const [end, f] of quarters) out.set(end, { val: f.val, derived: false, fy: f.fy, fp: f.fp });
  for (const [end, y] of years) {
    if (out.has(end)) continue;
    const inside = [...quarters.values()].filter((q) => q.start! >= y.start! && q.end < end);
    if (inside.length === 3) {
      out.set(end, { val: y.val - inside.reduce((s, q) => s + q.val, 0), derived: true, fy: y.fy, fp: "Q4" });
    }
  }
  return out;
}

/** Finds the matching quarter about a year earlier (period ends can drift a few days). */
function yearAgo<T>(map: Map<string, T>, end: string): T | undefined {
  const target = Date.parse(end) - 365 * 86_400_000;
  for (const [e, v] of map) if (Math.abs(Date.parse(e) - target) <= 10 * 86_400_000) return v;
  return undefined;
}

export function buildQuarters(facts: Record<string, unknown>, count = 4): QuarterRow[] {
  // Use whichever revenue tag the company reports most recently.
  let revenue = new Map<string, { val: number; derived: boolean; fy?: number; fp?: string }>();
  let newest = "";
  for (const concept of REVENUE) {
    const q = quarterly(factsFor(facts, concept, "USD"));
    const last = [...q.keys()].sort().at(-1) ?? "";
    if (last > newest) {
      newest = last;
      revenue = q;
    }
  }
  const eps = (() => {
    const diluted = quarterly(factsFor(facts, "EarningsPerShareDiluted", "USD/shares"));
    return diluted.size ? diluted : quarterly(factsFor(facts, "EarningsPerShareBasic", "USD/shares"));
  })();
  const gross = quarterly(factsFor(facts, "GrossProfit", "USD"));
  const operating = quarterly(factsFor(facts, "OperatingIncomeLoss", "USD"));
  const net = quarterly(factsFor(facts, "NetIncomeLoss", "USD"));

  const ends = [...new Set([...revenue.keys(), ...eps.keys()])].sort().reverse().slice(0, count);
  const growth = (now?: number, then?: number) => (now !== undefined && then ? ((now - then) / Math.abs(then)) * 100 : null);
  return ends.map((end) => {
    const r = revenue.get(end);
    const e = eps.get(end);
    const info = r ?? e;
    const margin = (m: Map<string, { val: number }>) => {
      const v = m.get(end)?.val;
      return v !== undefined && r?.val ? (v / r.val) * 100 : null;
    };
    return {
      end,
      label: info?.fp && info.fy ? `${info.fp} FY${info.fy}` : end,
      revenue: r?.val ?? null,
      revenueYoY: growth(r?.val, yearAgo(revenue, end)?.val),
      grossMargin: margin(gross),
      operatingMargin: margin(operating),
      netIncome: net.get(end)?.val ?? null,
      eps: e?.val ?? null,
      epsYoY: growth(e?.val, yearAgo(eps, end)?.val),
      derived: Boolean(r?.derived || e?.derived),
    };
  });
}

export function sharesOutstanding(facts: Record<string, unknown>): number | null {
  const dei = (facts as { facts?: { dei?: Record<string, { units?: Record<string, Fact[]> }> } }).facts?.dei;
  const rows = dei?.EntityCommonStockSharesOutstanding?.units?.shares ?? [];
  if (!rows.length) return null;
  const lastEnd = rows.map((r) => r.end).sort().at(-1)!;
  const lastFiled = rows.filter((r) => r.end === lastEnd).map((r) => r.filed ?? "").sort().at(-1);
  // Companies with several share classes report one row per class.
  return rows.filter((r) => r.end === lastEnd && (r.filed ?? "") === lastFiled).reduce((s, r) => s + r.val, 0) || null;
}

interface Submissions {
  name?: string;
  sic?: string;
  sicDescription?: string;
  filings?: { recent?: { form: string[]; filingDate: string[]; accessionNumber: string[]; primaryDocument: string[]; items?: string[] } };
}

const KEY_FORMS = new Set(["10-K", "10-Q", "8-K", "20-F", "6-K", "40-F", "DEF 14A", "S-1", "10-K/A", "10-Q/A"]);

export function recentFilings(cik: number, sub: Submissions, now = Date.now()): { filings: Filing[]; insider90d: number } {
  const r = sub.filings?.recent;
  if (!r) return { filings: [], insider90d: 0 };
  const filings: Filing[] = [];
  let insider90d = 0;
  for (let i = 0; i < r.form.length; i++) {
    const form = r.form[i];
    if (form === "4" && now - Date.parse(r.filingDate[i]) <= 90 * 86_400_000) insider90d++;
    if (KEY_FORMS.has(form) && filings.length < 12) {
      filings.push({
        form,
        date: r.filingDate[i],
        url: `https://www.sec.gov/Archives/edgar/data/${cik}/${r.accessionNumber[i].replace(/-/g, "")}/${r.primaryDocument[i]}`,
        items: r.items?.[i] || null,
      });
    }
  }
  return { filings, insider90d };
}

// ---------- Everything together ----------

export async function fetchTickerData(symbol: string, name: string, cik: number | null): Promise<TickerData> {
  const notes: string[] = [];
  const pad = cik !== null ? String(cik).padStart(10, "0") : null;
  const yahooSymbol = symbol; // Yahoo also uses BRK-B style.

  const [series, spySeries, sub, facts] = await Promise.all([
    fetchSeries(yahooSymbol),
    fetchSeries("SPY"),
    pad ? (getJson(`https://data.sec.gov/submissions/CIK${pad}.json`, secHeaders()).catch(() => null) as Promise<Submissions | null>) : Promise.resolve(null),
    pad ? (getJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${pad}.json`, secHeaders(), 25_000).catch(() => null) as Promise<Record<string, unknown> | null>) : Promise.resolve(null),
  ]);

  const sic = sub?.sic ? Number(sub.sic) : null;
  const etf = sectorFor(symbol, Number.isFinite(sic) ? sic : null);
  const sectorSeries = etf ? await fetchSeries(etf) : null;

  if (!series) notes.push("Price data unavailable (Yahoo didn't answer).");
  if (pad && !sub) notes.push(secReady() ? "SEC filings unavailable right now." : "SEC filings unavailable: add SEC_USER_AGENT to .env.local.");
  if (pad && !facts) notes.push("SEC financials unavailable (no XBRL data, or SEC didn't answer).");
  if (!pad) notes.push("Not an SEC filer, so no EDGAR financials or filings.");

  const quarters = facts ? buildQuarters(facts) : [];
  if (facts && !quarters.length) notes.push("SEC XBRL has no standard quarterly revenue/EPS for this company (it may report under IFRS).");
  const shares = facts ? sharesOutstanding(facts) : null;
  const { filings, insider90d } = sub && cik !== null ? recentFilings(cik, sub) : { filings: [], insider90d: 0 };

  // 52-week range: Yahoo's own numbers, or worked out from daily highs and lows.
  let high52 = series?.high52 ?? null;
  let low52 = series?.low52 ?? null;
  if (series && (high52 === null || low52 === null)) {
    const since = Date.now() - 365 * 86_400_000;
    const idx = series.times.map((t, i) => (t >= since ? i : -1)).filter((i) => i >= 0);
    const hs = idx.map((i) => series.highs[i]).filter((v): v is number => typeof v === "number");
    const ls = idx.map((i) => series.lows[i]).filter((v): v is number => typeof v === "number");
    high52 ??= hs.length ? Math.max(...hs) : null;
    low52 ??= ls.length ? Math.min(...ls) : null;
  }

  const stock = performance(symbol, series);
  return {
    fetchedAt: new Date().toISOString(),
    symbol,
    name: sub?.name || name,
    industry: sub?.sicDescription || null,
    sectorEtf: etf ? { symbol: etf, label: SECTOR_LABELS[etf] } : null,
    stock,
    sector: etf ? performance(etf, sectorSeries) : null,
    spy: performance("SPY", spySeries),
    high52,
    low52,
    currency: series?.currency ?? null,
    sharesOutstanding: shares,
    marketCap: shares && stock.price && (series?.currency ?? "USD") === "USD" ? shares * stock.price : null,
    quarters,
    filings,
    insiderFilings90d: sub ? insider90d : null,
    notes,
  };
}

// ---------- Formatting for Claude ----------

export const money = (n: number | null) => {
  if (n === null) return "unavailable";
  const a = Math.abs(n);
  if (a >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  return `$${n.toLocaleString("en-US")}`;
};
export const pctText = (n: number | null) => (n === null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`);
const price = (n: number | null) => (n === null ? "unavailable" : n.toFixed(2));
const etDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) + " ET" : "unknown time";

/** The data block handed to Claude, as Markdown. */
export function formatTickerData(d: TickerData): string {
  const perf = (p: PricePerf | null, label: string) =>
    p ? `| ${label} | ${price(p.price)} | ${pctText(p.m1)} | ${pctText(p.m3)} | ${pctText(p.ytd)} | ${pctText(p.y1)} |` : "";
  const q = d.quarters.length
    ? `| Quarter (period end) | Revenue | Rev YoY | Gross margin | Op margin | Net income | Diluted EPS | EPS YoY |
|---|---|---|---|---|---|---|---|
${d.quarters
  .map(
    (r) =>
      `| ${r.label} (${r.end})${r.derived ? "*" : ""} | ${money(r.revenue)} | ${pctText(r.revenueYoY)} | ${r.grossMargin === null ? "—" : `${r.grossMargin.toFixed(1)}%`} | ${r.operatingMargin === null ? "—" : `${r.operatingMargin.toFixed(1)}%`} | ${money(r.netIncome)} | ${r.eps === null ? "—" : `$${r.eps.toFixed(2)}`} | ${pctText(r.epsYoY)} |`,
  )
  .join("\n")}
GAAP figures from SEC XBRL (10-Q/10-K). *Q4 worked out as full year minus Q1 to Q3 (EPS approximate). Street compares to adjusted EPS, which differs.`
    : "Quarterly financials: unavailable from SEC; find them in the latest 10-Q/10-K or earnings release.";
  const filings = d.filings.length
    ? d.filings.map((f) => `- ${f.date} ${f.form}${f.items ? ` (items ${f.items}${f.items.includes("2.02") ? ", earnings release" : ""})` : ""}: ${f.url}`).join("\n")
    : "- unavailable";
  return `Fetched ${etDate(d.fetchedAt)} by Agent World from free public sources (Yahoo Finance prices, SEC EDGAR). Prices may be delayed; outside market hours they are the last close.

${d.name} (${d.symbol})${d.industry ? `, SEC industry: ${d.industry}` : ""}
- Price: ${price(d.stock.price)} ${d.currency ?? ""} as of ${etDate(d.stock.asOf)}
- 52-week range: ${price(d.low52)} to ${price(d.high52)}
- Shares outstanding (latest SEC cover page): ${d.sharesOutstanding ? `${(d.sharesOutstanding / 1e6).toFixed(1)}M` : "unavailable"}
- Market cap (price × shares): ${money(d.marketCap)}
- Insider (Form 4) filings in the last 90 days: ${d.insiderFilings90d ?? "unavailable"}

| | Price | 1M | 3M | YTD | 1Y |
|---|---|---|---|---|---|
${[perf(d.stock, d.symbol), perf(d.sector, d.sectorEtf ? `${d.sectorEtf.symbol} (sector ETF, guessed from SEC industry; swap if wrong)` : ""), perf(d.spy, "SPY (S&P 500)")].filter(Boolean).join("\n")}

${q}

Recent SEC filings:
${filings}
${d.notes.length ? `\nGaps: ${d.notes.join(" ")}` : ""}`;
}
