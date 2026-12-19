import fs from "node:fs";
import path from "node:path";
import { deepPrompt, quickPrompt, TICKER_RULES } from "../ticker/prompts";
import type { BriefKind, Company, CompanyDetail, CompanyView, TickerData, TickersState } from "../ticker/types";
import { log } from "./bus";
import { recordActivity, setAutoSection, shareFile } from "./hive";
import { jobUpdate } from "./updates";
import { agentDir, systemDir } from "./paths";
import { runOnce } from "./runner";
import { fetchTickerData, formatTickerData, secReady } from "./ticker-data";

export const TICKER_AGENT = "office-ticker";

/** Model and effort per brief: Sonnet for Quick, Opus for Go deep. */
const RUNS: Record<BriefKind, { model: string; effort: "medium"; label: string }> = {
  quick: { model: "sonnet", effort: "medium", label: "Quick brief" },
  deep: { model: "opus", effort: "medium", label: "Deep brief" },
};

export function isSymbol(s: string): boolean {
  return /^[A-Z0-9]{1,6}(?:-[A-Z0-9]{1,3})?$/.test(s);
}

/** Chat thread for a company, e.g. "t-BRK-B". */
export function threadFor(symbol: string): string {
  return `t-${symbol}`;
}

// ---------- Saved companies ----------

function listPath(): string {
  return path.join(systemDir(), "tickers.json");
}

function companyDir(symbol: string): string {
  return path.join(agentDir(TICKER_AGENT), "tickers", symbol);
}

function load(): Company[] {
  try {
    return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ listPath(), "utf8")) as Company[];
  } catch {
    return [];
  }
}

function save(list: Company[]): void {
  const target = listPath();
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(target), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ `${target}.tmp`, JSON.stringify(list, null, 2));
  fs.renameSync(/*turbopackIgnore: true*/ `${target}.tmp`, target);
}

function update(symbol: string, change: (c: Company) => void): Company | null {
  const list = load();
  const c = list.find((x) => x.symbol === symbol);
  if (!c) return null;
  change(c);
  save(list);
  return c;
}

export function getCompany(symbol: string): Company | null {
  return load().find((c) => c.symbol === symbol) ?? null;
}

/** Adds a company (or updates its angle) and starts its Quick brief. */
export function addCompany(input: { symbol: string; name: string; cik: number | null; angle: string | null }): Company {
  const list = load();
  const existing = list.find((c) => c.symbol === input.symbol);
  if (existing) {
    if (input.angle) existing.angle = input.angle;
    save([existing, ...list.filter((c) => c !== existing)]);
    if (input.angle || !existing.quick.at) enqueue(existing.symbol, "quick");
    return existing;
  }
  const company: Company = {
    symbol: input.symbol,
    name: input.name,
    cik: input.cik,
    angle: input.angle,
    addedAt: Date.now(),
    quick: { at: null, error: null },
    deep: { at: null, error: null },
  };
  save([company, ...list]);
  enqueue(company.symbol, "quick");
  return company;
}

export function setAngle(symbol: string, angle: string): Company | null {
  return update(symbol, (c) => {
    c.angle = angle.trim() || null;
  });
}

export function removeCompany(symbol: string): boolean {
  const list = load();
  const next = list.filter((c) => c.symbol !== symbol);
  if (next.length === list.length) return false;
  save(next);
  queue.waiting = queue.waiting.filter((w) => w.symbol !== symbol);
  fs.rmSync(/*turbopackIgnore: true*/ companyDir(symbol), { recursive: true, force: true });
  return true;
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8");
  } catch {
    return null;
  }
}

export function readData(symbol: string): TickerData | null {
  const text = readText(path.join(companyDir(symbol), "data.json"));
  try {
    return text ? (JSON.parse(text) as TickerData) : null;
  } catch {
    return null;
  }
}

export function readBrief(symbol: string, kind: BriefKind): string | null {
  return readText(path.join(companyDir(symbol), `${kind}.md`));
}

function view(c: Company): CompanyView {
  return {
    ...c,
    running: queue.current?.symbol === c.symbol ? queue.current.kind : null,
    queued: queue.waiting.filter((w) => w.symbol === c.symbol).map((w) => w.kind),
  };
}

export function tickersState(): TickersState {
  return { companies: load().map(view), secReady: secReady() };
}

export function companyDetail(symbol: string): CompanyDetail | null {
  const c = getCompany(symbol);
  if (!c) return null;
  return { ...view(c), data: readData(symbol), briefs: { quick: readBrief(symbol, "quick"), deep: readBrief(symbol, "deep") } };
}

/** Refreshes the numbers only (plain code, no Claude). */
export async function refreshData(symbol: string): Promise<TickerData | null> {
  const c = getCompany(symbol);
  if (!c) return null;
  const data = await fetchTickerData(c.symbol, c.name, c.cik);
  const dir = companyDir(symbol);
  fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ path.join(dir, "data.json"), JSON.stringify(data, null, 2));
  if (data.name && data.name !== c.name && c.name === c.symbol) update(symbol, (x) => (x.name = data.name));
  return data;
}

// ---------- Brief queue (one run at a time) ----------

interface Job {
  symbol: string;
  kind: BriefKind;
}

interface Queue {
  current: Job | null;
  waiting: Job[];
}

const g = globalThis as typeof globalThis & { __agentWorldTickerQueue?: Queue };
const queue: Queue = (g.__agentWorldTickerQueue ??= { current: null, waiting: [] });

export function isRunning(): boolean {
  return queue.current !== null;
}

export function enqueue(symbol: string, kind: BriefKind): void {
  const same = (j: Job | null) => j?.symbol === symbol && j.kind === kind;
  if (same(queue.current) || queue.waiting.some(same)) return;
  queue.waiting.push({ symbol, kind });
  void pump();
}

async function pump(): Promise<void> {
  if (queue.current) return;
  const job = queue.waiting.shift();
  if (!job) return;
  queue.current = job;
  try {
    await runBrief(job);
  } catch (err) {
    update(job.symbol, (c) => (c[job.kind].error = err instanceof Error ? err.message : "Something went wrong."));
  } finally {
    queue.current = null;
    void pump();
  }
}

/** Keeps only the brief: drops any narration Claude wrote before "# SYMBOL". */
export function extractBrief(text: string, symbol: string): string {
  const marker = `# ${symbol}`;
  const at = text.lastIndexOf(`\n${marker}`);
  return (at >= 0 ? text.slice(at + 1) : text).trim();
}

async function runBrief({ symbol, kind }: Job): Promise<void> {
  const c = getCompany(symbol);
  if (!c) return;
  update(symbol, (x) => (x[kind].error = null));

  const data = await refreshData(symbol);
  const block = data ? formatTickerData(data) : "unavailable";
  const prompt = kind === "quick" ? quickPrompt(c.symbol, c.name, c.angle, block) : deepPrompt(c.symbol, c.name, c.angle, block, readBrief(symbol, "quick"));
  const run = RUNS[kind];
  const result = await runOnce(TICKER_AGENT, prompt, `${run.label}: ${symbol}`, { engine: "plan", model: run.model, effort: run.effort, chrome: false, slot: "brief" });

  // The company may have been removed while it ran.
  if (!getCompany(symbol)) return;
  if (!result.ok) {
    update(symbol, (x) => (x[kind].error = result.text));
    return;
  }
  const brief = extractBrief(result.text, symbol);
  fs.writeFileSync(/*turbopackIgnore: true*/ path.join(companyDir(symbol), `${kind}.md`), brief);
  update(symbol, (x) => (x[kind] = { at: Date.now(), error: null }));
  log("ok", `Ticker Lookup: ${kind === "quick" ? "Quick" : "Deep"} brief on ${symbol} saved`, TICKER_AGENT);
  shareBrief(symbol);
}

// ---------- Shared memory ----------

/** Puts the latest brief's headline facts in the company's shared dossier. */
function shareBrief(symbol: string): void {
  const c = getCompany(symbol);
  if (!c) return;
  const quick = readBrief(symbol, "quick");
  const deep = readBrief(symbol, "deep");
  const top5 = section(deep, /##\s*Top 5[^\n]*\n/i) || section(quick, /##\s*Top 5[^\n]*\n/i);
  const catalysts = section(deep, /##\s*(10\. )?Catalyst[^\n]*\n/i) || section(quick, /##\s*Catalysts[^\n]*\n/i);
  const day = (ms: number | null) => (ms ? new Date(ms).toISOString().slice(0, 10) : null);
  // Copies of the briefs live in the shared folder so every agent can read them.
  const rel = (k: BriefKind) => `files/${symbol}-${k}-brief.md`;
  for (const [k, text] of [["quick", quick], ["deep", deep]] as const) if (text) shareFile(rel(k), text);
  setAutoSection(
    symbol,
    c.name,
    "ticker",
    `Ticker Lookup: ${[c.quick.at && `quick brief ${day(c.quick.at)}`, c.deep.at && `deep brief ${day(c.deep.at)}`].filter(Boolean).join(", ")}
Files: ${[c.quick.at && rel("quick"), c.deep.at && rel("deep")].filter(Boolean).join(", ")}${c.angle ? `\nJack's angle: ${c.angle}` : ""}
${top5 ? `Top 5:\n${top5.slice(0, 1500)}` : ""}
${catalysts ? `Catalysts from the brief:\n${catalysts.slice(0, 800)}` : ""}`,
  );
  const kind = c.deep.at && (c.deep.at ?? 0) >= (c.quick.at ?? 0) ? "Deep" : "Quick";
  recordActivity(TICKER_AGENT, `${kind} brief on ${symbol} saved`, symbol);
  // Deep briefs take a while, so say when one is ready; quick ones aren't worth a buzz.
  if (kind === "Deep") jobUpdate(TICKER_AGENT, `Deep brief on ${symbol} is ready.`, "/tickers");
}

// ---------- Chat context ----------

function section(text: string | null, heading: RegExp): string {
  if (!text) return "";
  const m = text.match(heading);
  if (!m || m.index === undefined) return "";
  const rest = text.slice(m.index + m[0].length);
  const end = rest.search(/\n##\s/);
  return (end >= 0 ? rest.slice(0, end) : rest).trim();
}

/** Background for one company's chat. Full briefs stay in files Claude can read. */
export function companyContext(thread: string): string | null {
  if (!thread.startsWith("t-")) return null;
  const symbol = thread.slice(2);
  const c = getCompany(symbol);
  if (!c) return null;
  const data = readData(symbol);
  const quick = readBrief(symbol, "quick");
  const deep = readBrief(symbol, "deep");
  const top5 = section(deep, /##\s*Top 5[^\n]*\n/i) || section(quick, /##\s*Top 5[^\n]*\n/i);
  const rel = (kind: BriefKind) => path.join("tickers", symbol, `${kind}.md`);
  return [
    `This chat is about one company: ${c.name} (${c.symbol}).`,
    c.angle ? `The user's angle or thesis: ${c.angle}` : "",
    `Saved briefs in your folder (read them with the Read tool when a question needs detail): ${quick ? rel("quick") : "(no Quick brief yet)"}${deep ? `, ${rel("deep")}` : ", (no Deep brief yet)"}.`,
    top5 ? `Top 5 from the latest brief:\n${top5}` : "",
    data ? `Numbers fetched ${data.fetchedAt}:\n${formatTickerData(data)}` : "",
    "Answer follow-ups, pressure-test the user's thesis, and compare with peers when asked. Search only when the briefs and numbers don't answer the question.",
    TICKER_RULES,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Added to the Ticker Lookup page's start chat. */
export function tickerStartContext(): string {
  const names = load().map((c) => `${c.symbol} (${c.name})`);
  return [
    "This is the Ticker Lookup start chat. New companies are added from the box on the page (each gets its own tab and a Quick brief). Here, answer general questions, comparisons across companies, and screens.",
    names.length ? `Companies with saved briefs (in tickers/<SYMBOL>/ in your folder): ${names.join(", ")}.` : "",
    TICKER_RULES,
  ]
    .filter(Boolean)
    .join("\n\n");
}
