/**
 * Model Builder's filing pack, gathered with plain code (no Claude):
 *  - the last 3 10-Ks, every 10-Q since, each quarter's 8-K earnings release
 *    (Exhibit 99.1), and the latest proxy (DEF 14A), saved as HTML and text
 *  - every XBRL line from SEC companyfacts turned into quarterly values
 *    (3-month figures, YTD differenced, Q4 = FY - 9M) and quarter-end balances
 * Claude then spends its time on judgment, not downloading and parsing.
 */
import fs from "node:fs";
import { writeFilingIndex, writeXbrlCore } from "./filing-digest";
import path from "node:path";
import { getJson, secHeaders } from "./ticker-data";

export interface ManifestEntry {
  form: string;
  /** Period of report, YYYY-MM-DD. */
  period: string | null;
  filed: string;
  accession: string;
  url: string;
  /** Text version, relative to the company folder. */
  text: string | null;
  /** For 8-K earnings releases: the exhibit's URL. */
  exhibit?: string;
  error?: string;
}

export interface Manifest {
  symbol: string;
  cik: number;
  name: string;
  fiscalYearEnd: string | null;
  sic: string | null;
  industry: string | null;
  gatheredAt: string;
  filings: ManifestEntry[];
  /** XBRL concepts with quarterly data, written to xbrl_quarterly.json. */
  xbrlConcepts: number;
  notes: string[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The file name of an 8-K's Exhibit 99.1 (the earnings release). Reads the
 * filing index, whose Type column says "EX-99.1" whatever the file is
 * called (CAVA's newer ones don't have "ex99" in the name), then falls back
 * to guessing from file names.
 */
async function findExhibit991(base: string, acc: string, primary: string): Promise<string | null> {
  try {
    const page = await getText(`${base}/${acc}-index.htm`);
    await sleep(150);
    const rows: { name: string; type: string }[] = [];
    for (const row of page.match(/<tr[\s\S]*?<\/tr>/gi) ?? []) {
      const link = row.match(/href="[^"]*\/([^"/]+\.html?)"/i);
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => c[1].replace(/<[^>]+>/g, "").trim());
      const type = cells.find((c) => /^EX-\d/i.test(c));
      if (link && type) rows.push({ name: link[1], type: type.toUpperCase() });
    }
    const hit = rows.find((x) => /^EX-99\.0?1\b/.test(x.type)) ?? rows.find((x) => /^EX-99/.test(x.type));
    if (hit) return hit.name;
  } catch {
    /* fall back to the folder listing */
  }
  try {
    const index = (await getJson(`${base}/index.json`, secHeaders())) as { directory?: { item?: { name: string }[] } };
    await sleep(150);
    const names = (index.directory?.item ?? []).map((x) => x.name).filter((n) => /\.html?$/i.test(n) && n !== primary && !/index/i.test(n));
    return (
      names.find((n) => /(?:ex|exhibit)[-_ ]?99[._-]?0?1(?!\d)/i.test(n)) ??
      names.find((n) => /(?:ex|exhibit)[-_ ]?99/i.test(n)) ??
      names.find((n) => /earn|release|results/i.test(n)) ??
      null
    );
  } catch {
    return null;
  }
}

async function getText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { ...secHeaders(), Accept: "text/html,*/*" }, cache: "no-store", signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.text();
}

/** HTML to readable text; table cells joined with " | " so rows stay on one line. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<ix:header>[\s\S]*?<\/ix:header>/gi, "")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<\/(tr|p|div|h[1-6]|li|table)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#8217;|&rsquo;/g, "’")
    .replace(/&#8220;|&#8221;|&ldquo;|&rdquo;/g, '"')
    .replace(/&#8212;|&mdash;/g, "—")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+/g, " ")
    .replace(/( \| )+/g, " | ")
    .split("\n")
    .map((l) => l.trim().replace(/^\|\s*/, "").replace(/\s*\|$/, ""))
    .filter((l, i, a) => l || a[i - 1])
    .join("\n")
    .trim();
}

interface Recent {
  form: string[];
  filingDate: string[];
  reportDate: string[];
  accessionNumber: string[];
  primaryDocument: string[];
  items?: string[];
}

/** Which filings to download, per Jack's spec. */
export function pickFilings(r: Recent): { i: number; form: string }[] {
  const rows = r.form.map((form, i) => ({ i, form, filed: r.filingDate[i] }));
  const tenKs = rows.filter((x) => x.form === "10-K" || x.form === "20-F" || x.form === "40-F").slice(0, 3);
  if (!tenKs.length) return [];
  // 10-Qs from the fiscal year covered by the oldest 10-K onward.
  const oldest = tenKs[tenKs.length - 1].filed;
  const since = new Date(Date.parse(oldest) - 400 * 86_400_000).toISOString().slice(0, 10);
  const tenQs = rows.filter((x) => x.form === "10-Q" && x.filed >= since);
  const releases = rows.filter((x) => x.form === "8-K" && x.filed >= since && (r.items?.[x.i] ?? "").includes("2.02"));
  const proxy = rows.find((x) => x.form === "DEF 14A");
  return [...tenKs, ...tenQs, ...releases, ...(proxy ? [proxy] : [])].map(({ i, form }) => ({ i, form }));
}

// ---------- XBRL to quarters ----------

interface Fact {
  start?: string;
  end: string;
  val: number;
  fy?: number;
  fp?: string;
  form?: string;
  filed?: string;
}

export interface Series {
  label: string;
  unit: string;
  kind: "duration" | "instant";
  /** By period end date. derived = worked out from YTD or full-year figures. */
  values: Record<string, { v: number; derived?: boolean }>;
}

const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000;

/** Latest-filed value per key (restatements win). */
function latestBy(facts: Fact[], key: (f: Fact) => string): Map<string, Fact> {
  const m = new Map<string, Fact>();
  for (const f of facts) {
    const k = key(f);
    const prev = m.get(k);
    if (!prev || (f.filed ?? "") > (prev.filed ?? "")) m.set(k, f);
  }
  return m;
}

export function toQuarterly(facts: Fact[]): Record<string, { v: number; derived?: boolean }> {
  const durations = [...latestBy(facts.filter((f) => f.start), (f) => `${f.start}|${f.end}`).values()];
  const out: Record<string, { v: number; derived?: boolean }> = {};
  for (const f of durations) if (days(f.start!, f.end) >= 80 && days(f.start!, f.end) <= 100) out[f.end] = { v: f.val };
  // Year-to-date chains (same start): each step's difference is one quarter (cash flows, Q4 = FY - 9M).
  const byStart = new Map<string, Fact[]>();
  for (const f of durations) if (days(f.start!, f.end) > 100 && days(f.start!, f.end) <= 380) byStart.set(f.start!, [...(byStart.get(f.start!) ?? []), f]);
  for (const [start, list] of byStart) {
    const chain = list.sort((a, b) => a.end.localeCompare(b.end));
    // First quarter of the chain: a 3-month fact with the same start.
    let prev = durations.find((f) => f.start === start && days(f.start!, f.end) >= 80 && days(f.start!, f.end) <= 100) ?? null;
    for (const f of chain) {
      if (prev && days(prev.end, f.end) >= 80 && days(prev.end, f.end) <= 100 && !out[f.end]) out[f.end] = { v: f.val - prev.val, derived: true };
      prev = f;
    }
  }
  return out;
}

export function buildXbrl(facts: Record<string, unknown>, sinceEnd: string): { series: Record<string, Series>; periods: Record<string, { fy?: number; fp?: string }> } {
  const series: Record<string, Series> = {};
  const periods: Record<string, { fy?: number; fp?: string }> = {};
  const taxonomies = (facts as { facts?: Record<string, Record<string, { label?: string; units?: Record<string, Fact[]> }>> }).facts ?? {};
  for (const tax of ["us-gaap", "ifrs-full", "dei"]) {
    for (const [concept, body] of Object.entries(taxonomies[tax] ?? {})) {
      for (const [unit, raw] of Object.entries(body.units ?? {})) {
        if (!/^(USD|USD\/shares|shares|pure)$/.test(unit)) continue;
        const list = raw.filter((f) => /^(10-K|10-Q|20-F|40-F)/.test(f.form ?? "") && f.end >= sinceEnd);
        if (!list.length) continue;
        // Fiscal labels from each period's first filing (later filings repeat old periods under their own fy).
        for (const f of [...list].sort((a, b) => (a.filed ?? "").localeCompare(b.filed ?? ""))) {
          if (f.fp && !periods[f.end] && (!f.start || days(f.start, f.end) <= 100 || f.fp === "FY")) periods[f.end] = { fy: f.fy, fp: f.fp };
        }
        const instant = list.every((f) => !f.start);
        const values = instant
          ? Object.fromEntries([...latestBy(list, (f) => f.end).values()].map((f) => [f.end, { v: f.val }]))
          : toQuarterly(list);
        if (!Object.keys(values).length) continue;
        series[`${tax}:${concept}${unit === "USD" ? "" : `[${unit}]`}`] = { label: body.label ?? concept, unit, kind: instant ? "instant" : "duration", values };
      }
    }
  }
  return { series, periods };
}

// ---------- Everything together ----------

export async function gatherFilings(
  symbol: string,
  cik: number,
  dir: string,
  progress: (text: string) => void = () => {},
): Promise<Manifest> {
  const pad = String(cik).padStart(10, "0");
  const notes: string[] = [];
  fs.mkdirSync(/*turbopackIgnore: true*/ path.join(dir, "filings"), { recursive: true });

  progress("Reading the SEC filing list");
  const sub = (await getJson(`https://data.sec.gov/submissions/CIK${pad}.json`, secHeaders())) as {
    name?: string;
    fiscalYearEnd?: string;
    sic?: string;
    sicDescription?: string;
    filings?: { recent?: Recent };
  };
  const r = sub.filings?.recent;
  if (!r) throw new Error("The SEC filing list was empty.");
  const picks = pickFilings(r);
  if (!picks.length) throw new Error("No 10-K or 20-F found for this company.");

  const filings: ManifestEntry[] = [];
  for (const [n, { i, form }] of picks.entries()) {
    const acc = r.accessionNumber[i];
    const base = `https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, "")}`;
    const entry: ManifestEntry = { form, period: r.reportDate[i] || null, filed: r.filingDate[i], accession: acc, url: `${base}/${r.primaryDocument[i]}`, text: null };
    progress(`Downloading ${form} filed ${entry.filed} (${n + 1} of ${picks.length})`);
    try {
      let docUrl = entry.url;
      if (form === "8-K") {
        // The earnings release is Exhibit 99.1.
        const ex = await findExhibit991(base, acc, r.primaryDocument[i]);
        if (ex) docUrl = entry.exhibit = `${base}/${ex}`;
        else notes.push(`No Exhibit 99.1 found in the 8-K filed ${entry.filed}; used the 8-K itself.`);
      }
      const html = await getText(docUrl);
      const stem = `${entry.filed}_${form.replace(/[^A-Za-z0-9]/g, "")}_${acc}`;
      const textRel = path.join("filings", `${stem}.txt`);
      fs.writeFileSync(/*turbopackIgnore: true*/ path.join(dir, "filings", `${stem}.htm`), html);
      fs.writeFileSync(/*turbopackIgnore: true*/ path.join(dir, textRel), htmlToText(html));
      entry.text = textRel;
    } catch (err) {
      entry.error = err instanceof Error ? err.message : "download failed";
      notes.push(`Couldn't download the ${form} filed ${entry.filed}.`);
    }
    filings.push(entry);
    await sleep(150); // SEC asks for at most 10 requests a second.
  }

  progress("Reading XBRL financial data");
  let xbrlConcepts = 0;
  try {
    const facts = (await getJson(`https://data.sec.gov/api/xbrl/companyfacts/CIK${pad}.json`, secHeaders(), 60_000)) as Record<string, unknown>;
    const oldest10K = filings.filter((f) => /10-K|20-F|40-F/.test(f.form)).map((f) => f.period ?? f.filed).sort()[0];
    const since = new Date(Date.parse(oldest10K) - 800 * 86_400_000).toISOString().slice(0, 10);
    const { series, periods } = buildXbrl(facts, since);
    xbrlConcepts = Object.keys(series).length;
    fs.writeFileSync(/*turbopackIgnore: true*/ path.join(dir, "xbrl_quarterly.json"), JSON.stringify({ note: "Quarterly values by period end. derived = from YTD or full-year differences (Q4 = FY - 9M). Balance sheet items are quarter-end balances. Filing documents are the source of record.", periods, series }));
  } catch {
    notes.push("XBRL data unavailable; work from the filing documents.");
  }

  const manifest: Manifest = {
    symbol,
    cik,
    name: sub.name ?? symbol,
    fiscalYearEnd: sub.fiscalYearEnd ?? null,
    sic: sub.sic ?? null,
    industry: sub.sicDescription ?? null,
    gatheredAt: new Date().toISOString(),
    filings,
    xbrlConcepts,
    notes,
  };
  fs.writeFileSync(/*turbopackIgnore: true*/ path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
  // Plain-code maps so Model Builder reads only the parts it needs.
  progress("Indexing the filings");
  writeFilingIndex(dir, manifest);
  writeXbrlCore(dir);
  return manifest;
}
