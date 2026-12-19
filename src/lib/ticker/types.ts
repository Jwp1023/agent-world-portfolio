/** Ticker Lookup: one saved company (one tab on the Ticker Lookup page). */

export type BriefKind = "quick" | "deep";

export interface BriefStatus {
  /** When the saved brief was written (ms). */
  at: number | null;
  /** Why the last run failed, if it did. */
  error: string | null;
}

export interface Company {
  symbol: string;
  name: string;
  /** SEC company id (CIK) when the company files with the SEC. */
  cik: number | null;
  /** Angle, thesis, time window, or question the user gave. */
  angle: string | null;
  addedAt: number;
  quick: BriefStatus;
  deep: BriefStatus;
}

export interface QuarterRow {
  /** Period end date, YYYY-MM-DD. */
  end: string;
  /** e.g. "Q3 FY2026". */
  label: string;
  revenue: number | null;
  revenueYoY: number | null;
  grossMargin: number | null;
  operatingMargin: number | null;
  netIncome: number | null;
  eps: number | null;
  epsYoY: number | null;
  /** True when Q4 was worked out as the full year minus Q1 to Q3. */
  derived: boolean;
}

export interface Filing {
  form: string;
  date: string;
  url: string;
  /** 8-K item numbers, e.g. "2.02,9.01". */
  items: string | null;
}

export interface PricePerf {
  symbol: string;
  price: number | null;
  asOf: string | null;
  m1: number | null;
  m3: number | null;
  ytd: number | null;
  y1: number | null;
}

/** Numbers gathered with plain code (no Claude) before a brief runs. */
export interface TickerData {
  fetchedAt: string;
  symbol: string;
  name: string;
  /** SEC industry, e.g. "Semiconductors & Related Devices". */
  industry: string | null;
  sectorEtf: { symbol: string; label: string } | null;
  stock: PricePerf;
  sector: PricePerf | null;
  spy: PricePerf;
  high52: number | null;
  low52: number | null;
  currency: string | null;
  sharesOutstanding: number | null;
  marketCap: number | null;
  quarters: QuarterRow[];
  filings: Filing[];
  /** Insider (Form 4) filings in the last 90 days. */
  insiderFilings90d: number | null;
  /** Problems worth knowing, e.g. "SEC data unavailable". */
  notes: string[];
}

export interface CompanyView extends Company {
  running: BriefKind | null;
  queued: BriefKind[];
}

export interface TickersState {
  companies: CompanyView[];
  /** False when SEC_USER_AGENT is missing from .env.local. */
  secReady: boolean;
}

export interface CompanyDetail extends CompanyView {
  data: TickerData | null;
  briefs: { quick: string | null; deep: string | null };
}
