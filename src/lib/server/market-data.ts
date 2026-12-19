/**
 * Market numbers fetched with plain code before the Markets brief runs, so
 * Claude doesn't spend searches (and your plan usage) looking them up.
 * Free sources, no keys:
 *  - Yahoo Finance's public chart endpoint for indexes, ETFs, oil, VIX, dollar
 *  - The U.S. Treasury's daily par yield curve CSV for 2Y/10Y/30Y yields
 * If a source is down, its rows say "unavailable" and Claude fills the gap.
 */

export interface Quote {
  label: string;
  symbol: string;
  price: number | null;
  prevClose: number | null;
  changePct: number | null;
  /** When the price is from (ISO). */
  asOf: string | null;
  note?: string;
}

export interface YieldRow {
  label: string;
  value: number | null;
  changeBp: number | null;
  date: string | null;
}

export const SNAPSHOT: { label: string; symbol: string }[] = [
  { label: "SPY", symbol: "SPY" },
  { label: "Nasdaq Composite", symbol: "^IXIC" },
  { label: "Russell 1000", symbol: "^RUI" },
  { label: "Russell 2000", symbol: "^RUT" },
  { label: "Dow Jones Industrial Average", symbol: "^DJI" },
  { label: "S&P 500 futures", symbol: "ES=F" },
  { label: "Nasdaq 100 futures", symbol: "NQ=F" },
  { label: "Brent crude", symbol: "BZ=F" },
  { label: "WTI crude", symbol: "CL=F" },
  { label: "VIX", symbol: "^VIX" },
  { label: "U.S. Dollar Index (DXY)", symbol: "DX-Y.NYB" },
];

/** Select Sector SPDR ETFs, used for S&P 500 sector returns. */
export const SECTORS: { label: string; symbol: string }[] = [
  { label: "Information Technology", symbol: "XLK" },
  { label: "Communication Services", symbol: "XLC" },
  { label: "Consumer Discretionary", symbol: "XLY" },
  { label: "Consumer Staples", symbol: "XLP" },
  { label: "Financials", symbol: "XLF" },
  { label: "Health Care", symbol: "XLV" },
  { label: "Industrials", symbol: "XLI" },
  { label: "Energy", symbol: "XLE" },
  { label: "Materials", symbol: "XLB" },
  { label: "Utilities", symbol: "XLU" },
  { label: "Real Estate", symbol: "XLRE" },
];

const HEADERS = { "User-Agent": "Mozilla/5.0 (Macintosh) AgentWorld/1.0", Accept: "application/json,text/csv,*/*" };

/** Pulls price, previous close and time out of a Yahoo chart response. */
export function parseYahooChart(json: unknown, label: string, symbol: string): Quote {
  const meta = (json as { chart?: { result?: { meta?: Record<string, unknown> }[] } })?.chart?.result?.[0]?.meta;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const price = num(meta?.regularMarketPrice);
  const prevClose = num(meta?.chartPreviousClose) ?? num(meta?.previousClose);
  const time = num(meta?.regularMarketTime);
  return {
    label,
    symbol,
    price,
    prevClose,
    changePct: price !== null && prevClose ? ((price - prevClose) / prevClose) * 100 : null,
    asOf: time ? new Date(time * 1000).toISOString() : null,
  };
}

export async function fetchQuote(label: string, symbol: string): Promise<Quote> {
  try {
    // range=1d makes chartPreviousClose the prior session's close.
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`;
    const res = await fetch(url, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(String(res.status));
    return parseYahooChart(await res.json(), label, symbol);
  } catch {
    return { label, symbol, price: null, prevClose: null, changePct: null, asOf: null, note: "unavailable" };
  }
}

/** Parses Treasury's daily par yield curve CSV (newest row first). */
export function parseTreasuryCsv(csv: string): YieldRow[] {
  const lines = csv.trim().split(/\r?\n/);
  const header = lines[0]?.split(",").map((h) => h.replace(/"/g, "").trim()) ?? [];
  const col = (name: string) => header.indexOf(name);
  const time = (r: string[]) => Date.parse(r[col("Date")] ?? "") || 0;
  // Newest first, whatever order the file uses.
  const rows = lines
    .slice(1)
    .map((l) => l.split(",").map((c) => c.replace(/"/g, "").trim()))
    .sort((a, b) => time(b) - time(a));
  const [latest, prior] = rows;
  return [
    ["2-year Treasury", "2 Yr"],
    ["10-year Treasury", "10 Yr"],
    ["30-year Treasury", "30 Yr"],
  ].map(([label, name]) => {
    const i = col(name);
    const value = latest && i >= 0 ? Number(latest[i]) : NaN;
    const before = prior && i >= 0 ? Number(prior[i]) : NaN;
    return {
      label,
      value: Number.isFinite(value) ? value : null,
      changeBp: Number.isFinite(value) && Number.isFinite(before) ? Math.round((value - before) * 100) : null,
      date: latest?.[col("Date")] ?? null,
    };
  });
}

async function fetchYields(): Promise<YieldRow[]> {
  const year = new Date().getFullYear();
  const url = `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${year}&page&_format=csv`;
  try {
    const res = await fetch(url, { headers: HEADERS, cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(String(res.status));
    const rows = parseTreasuryCsv(await res.text());
    // Early January has only a row or two this year; that's fine.
    return rows;
  } catch {
    return ["2-year Treasury", "10-year Treasury", "30-year Treasury"].map((label) => ({ label, value: null, changeBp: null, date: null }));
  }
}

export interface MarketData {
  fetchedAt: string;
  snapshot: Quote[];
  sectors: Quote[];
  yields: YieldRow[];
}

export async function fetchMarketData(): Promise<MarketData> {
  const [snapshot, sectors, yields] = await Promise.all([
    Promise.all(SNAPSHOT.map((s) => fetchQuote(s.label, s.symbol))),
    Promise.all(SECTORS.map((s) => fetchQuote(s.label, s.symbol))),
    fetchYields(),
  ]);
  return { fetchedAt: new Date().toISOString(), snapshot, sectors, yields };
}

const fmt = (n: number | null, digits = 2) => (n === null ? "unavailable" : n.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits }));
const pct = (n: number | null) => (n === null ? "unavailable" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`);
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET" : "—";

/** The data block handed to Claude, as Markdown tables. */
export function formatMarketData(d: MarketData): string {
  const yields = d.yields
    .map((y) => `| ${y.label} | ${y.value === null ? "unavailable" : `${y.value.toFixed(2)}%`} | ${y.changeBp === null ? "unavailable" : `${y.changeBp >= 0 ? "+" : ""}${y.changeBp} bp`} | ${y.date ?? "—"} (daily close, U.S. Treasury) |`)
    .join("\n");
  const quotes = d.snapshot.map((q) => `| ${q.label} | ${fmt(q.price)} | ${pct(q.changePct)} | ${when(q.asOf)} |`).join("\n");
  const sectors = [...d.sectors]
    .sort((a, b) => (b.changePct ?? -999) - (a.changePct ?? -999))
    .map((q, i) => `| ${i + 1} | ${q.label} (${q.symbol}) | ${pct(q.changePct)} | ${when(q.asOf)} |`)
    .join("\n");
  return `Fetched ${when(d.fetchedAt)} by Agent World from free public sources (Yahoo Finance quotes, U.S. Treasury yield curve). Changes are vs. the prior session's close; quotes may be delayed, and outside market hours they are the last close.

| Yield | Level | Daily change | As of |
|---|---|---|---|
${yields}

| Market | Last | Change | As of |
|---|---|---|---|
${quotes}

S&P 500 sectors via Select Sector SPDR ETFs, ranked:
| Rank | Sector | Change | As of |
|---|---|---|---|
${sectors}`;
}
