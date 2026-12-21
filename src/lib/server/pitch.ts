import fs from "node:fs";
import path from "node:path";
import { pitchCompanyNotes, PITCH_SPEC } from "../pitch/prompts";
import { catalysts, ensureDossier, readDossier, section, type Catalyst } from "./hive";
import { fetchQuote, type Quote } from "./market-data";
import { getModelCompany } from "./models";
import { systemDir } from "./paths";
import { getCompany as getTickerCompany } from "./tickers";

export const PITCH_AGENT = "office-thinker";

export interface PitchCompany {
  symbol: string;
  name: string;
  addedAt: number;
}

export interface WatchRow extends PitchCompany {
  price: number | null;
  changePct: number | null;
  asOf: string | null;
  thesis: string | null;
  next: Catalyst[];
  /** Days until the soonest upcoming catalyst. */
  dueInDays: number | null;
  hasBrief: boolean;
  model: "none" | "planned" | "built" | "thesis";
}

function listPath(): string {
  return path.join(systemDir(), "pitch.json");
}

function load(): PitchCompany[] {
  try {
    return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ listPath(), "utf8")) as PitchCompany[];
  } catch {
    return [];
  }
}

function save(list: PitchCompany[]): void {
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(listPath()), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ `${listPath()}.tmp`, JSON.stringify(list, null, 2));
  fs.renameSync(/*turbopackIgnore: true*/ `${listPath()}.tmp`, listPath());
}

/** Companies on the Pitch Thinker watchlist. */
export function pitchCompanies(): PitchCompany[] {
  return load();
}

export function getPitchCompany(symbol: string): PitchCompany | null {
  return load().find((c) => c.symbol === symbol) ?? null;
}

export function addPitchCompany(symbol: string, name: string): PitchCompany {
  const list = load();
  const existing = list.find((c) => c.symbol === symbol);
  if (existing) return existing;
  const c = { symbol, name, addedAt: Date.now() };
  save([c, ...list]);
  ensureDossier(symbol, name);
  return c;
}

export function removePitchCompany(symbol: string): boolean {
  const list = load();
  const next = list.filter((c) => c.symbol !== symbol);
  if (next.length === list.length) return false;
  save(next);
  return true;
}

// ---------- Watchlist (plain code: Yahoo prices + catalyst dates from the dossiers) ----------

const g = globalThis as typeof globalThis & { __agentWorldWatchQuotes?: Map<string, { at: number; q: Quote }> };
const quotes = (g.__agentWorldWatchQuotes ??= new Map());

async function quote(symbol: string): Promise<Quote> {
  const hit = quotes.get(symbol);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.q;
  const q = await fetchQuote(symbol, symbol);
  quotes.set(symbol, { at: Date.now(), q });
  return q;
}

function localDay(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Indianapolis" }).format(d);
}

export async function watchlist(): Promise<WatchRow[]> {
  const today = localDay();
  return Promise.all(
    load().map(async (c) => {
      const q = await quote(c.symbol);
      const upcoming = catalysts(c.symbol).filter((x) => x.date >= today);
      const m = getModelCompany(c.symbol);
      const t = getTickerCompany(c.symbol);
      const thesis = section(readDossier(c.symbol), "Thesis").replace(/^\(none yet\)$/, "").trim();
      return {
        ...c,
        price: q.price,
        changePct: q.changePct,
        asOf: q.asOf,
        thesis: thesis ? thesis.split("\n")[0].slice(0, 200) : null,
        next: upcoming.slice(0, 3),
        dueInDays: upcoming[0] ? Math.round((Date.parse(upcoming[0].date) - Date.parse(today)) / 86_400_000) : null,
        hasBrief: Boolean(t?.quick.at || t?.deep.at),
        model: m?.thesisAt ? "thesis" : m?.builtAt ? "built" : m?.plannedAt ? "planned" : "none",
      } satisfies WatchRow;
    }),
  );
}

// ---------- Chat context ----------

export function pitchCompanyContext(thread: string): string | null {
  if (!thread.startsWith("p-")) return null;
  const symbol = thread.slice(2);
  const c = getPitchCompany(symbol);
  if (!c) return null;
  const dossier = readDossier(symbol);
  return [
    `This chat is about one company: ${c.name} (${symbol}). Start with Round 1 cards for this company (long or short angles) unless Jack asks for something else, then develop what he picks (Round 2).`,
    dossier ? `Its shared dossier right now (companies/${symbol}.md; briefs and model files it names are in the shared folder's files/):\n${dossier.slice(0, 6000)}${dossier.length > 6000 ? "\n(cut here; read the file for the rest)" : ""}` : "",
    pitchCompanyNotes(symbol),
    PITCH_SPEC,
    `Putting a thesis or catalyst into the Excel model is an option Jack uses only when he asks (in any words, e.g. "add this to the model", "model this catalyst"). Never suggest doing it unprompted beyond a passing mention, and never do it yourself. When he asks, tell him to open the "Add to model" tab on this page: Model Builder handles it there with his catalyst-engine method (mechanism and questions first, then a new model version). Give him a short, paste-ready description of the catalyst to send there: which line it hits and the existing Revenue Build or P&L row its block feeds, the causal chain, the inputs it needs (with verifiable facts and sources, but no assumption values: Jack types those himself), and the timing. The finished model must show the thesis as visible blocks tied into the revenue build, like HSY (Jack's standing rule).`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function pitchStartContext(): string {
  const names = load().map((c) => c.symbol);
  return [
    "This is Pitch Thinker's brainstorm chat: themes, sectors, screens, and Round 1 idea lists across companies. When Jack wants to dig into one company, tell him to open it with the ticker box (it gets its own chat and goes on the watchlist).",
    names.length ? `Companies Jack is already working on: ${names.join(", ")}.` : "",
    PITCH_SPEC,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Brainstorming runs on Sonnet; a company's chat (developing a thesis) on Opus. */
export function pitchModel(thread?: string | null): string {
  return thread ? "opus" : "sonnet";
}
