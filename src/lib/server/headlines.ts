/**
 * The headline side tab. Every hour from 8 AM to 7 PM (Indianapolis time),
 * plus one overnight catch-up at 8 AM covering 8 PM to 8 AM, plain code pulls free news feeds and SEC
 * filings for everything the agents track (watchlist, ticker lookups, models,
 * networking contacts' firms, upcoming assignments) plus general top news.
 * Then Haiku, on the Claude API key (Console credit, never the Claude plan),
 * drops the noise, scores what's left, and writes one line per headline.
 * Spending is capped per month; with no key or over the cap, code ranks alone.
 */
import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Headline, HeadlinesState } from "../headlines/types";
import { log } from "./bus";
import { loadFeed } from "./canvas";
import { readDossier, section } from "./hive";
import { fetchQuote } from "./market-data";
import { modelsState } from "./models";
import { networkState } from "./network";
import { systemDir } from "./paths";
import { pitchCompanies } from "./pitch";
import { getJson, recentFilings, secHeaders, secReady } from "./ticker-data";
import { tickersState } from "./tickers";

const HOUR = 3_600_000;
const KEEP_MS = 7 * 24 * HOUR;
const MAX_ITEMS = 300;
const MAX_NEW_PER_RUN = 80;
/** Quiet hours, Indianapolis time: no hourly runs from 8 PM until the 8 AM overnight update. */
const DAY_START = 8;
const DAY_END = 19; // last hourly run at 7 PM

/** The hour (0-23) in Indianapolis. */
function localHour(t: number): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(new Date(t)));
}

/** True when a scheduled hourly run is allowed at this time. */
export function inActiveHours(t: number): boolean {
  const h = localHour(t);
  return h >= DAY_START && h <= DAY_END;
}

/** The next on-the-hour run time inside active hours. */
export function nextRunTime(now: number): number {
  let t = Math.ceil((now + 1000) / HOUR) * HOUR;
  for (let i = 0; i < 48 && !inActiveHours(t); i++) t += HOUR;
  return t;
}
export const HEADLINE_MODEL = "claude-haiku-5-5";
// Haiku 5.5 price per million tokens (prompts under 100K tokens).
const PRICE_IN = 0.1;
const PRICE_OUT = 0.5;
const TZ = "America/Indianapolis";
const UA = { "User-Agent": "Mozilla/5.0 (Macintosh) AgentWorld/1.0", Accept: "application/rss+xml, application/xml, text/xml" };

/** Monthly cap on Console credit for headlines, in dollars (HEADLINES_BUDGET in .env.local). */
export function budget(): number {
  const n = Number(process.env.HEADLINES_BUDGET);
  return Number.isFinite(n) && n >= 0 ? n : 3;
}

interface Store {
  items: Headline[];
  /** Ids already considered, so a story is ranked once. */
  seen: string[];
  lastRun: number | null;
  spend: { month: string; usd: number };
  error: string | null;
  mode: "haiku" | "plain";
}

function file(): string {
  return path.join(systemDir(), "headlines.json");
}

function month(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).format(d);
}

function load(): Store {
  try {
    const s = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file(), "utf8")) as Store;
    if (s.spend?.month !== month()) s.spend = { month: month(), usd: 0 };
    return s;
  } catch {
    return { items: [], seen: [], lastRun: null, spend: { month: month(), usd: 0 }, error: null, mode: "plain" };
  }
}

function save(s: Store): void {
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(file()), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ `${file()}.tmp`, JSON.stringify(s));
  fs.renameSync(/*turbopackIgnore: true*/ `${file()}.tmp`, file());
}

// ---------- Plain-code sources ----------

export interface Candidate {
  id: string;
  title: string;
  text: string | null;
  url: string | null;
  source: string;
  kind: "yours" | "general";
  tag: string | null;
  publishedAt: number;
  /** Set by code for things that are important by definition (big moves, 8-Ks). */
  importance?: number;
  breaking?: boolean;
}

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Normalized title, so the same story from two feeds counts once. */
export function storyKey(title: string): string {
  const t = title
    .replace(/\s+-\s+[^-]{2,40}$/, "") // Google News adds " - Publisher"
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return createHash("sha1").update(t).digest("hex").slice(0, 16);
}

/** Parses RSS 2.0 or Atom into items. Plain regex, no dependency. */
export function parseFeed(xml: string): { title: string; url: string | null; text: string | null; publishedAt: number; publisher: string | null }[] {
  const out: { title: string; url: string | null; text: string | null; publishedAt: number; publisher: string | null }[] = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/g) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/g) ?? [];
  const tag = (b: string, name: string) => {
    const m = b.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
    return m ? decode(m[1]) : null;
  };
  for (const b of blocks) {
    const title = tag(b, "title");
    if (!title) continue;
    const link = tag(b, "link") || b.match(/<link[^>]*href="([^"]+)"/i)?.[1] || null;
    const when = tag(b, "pubDate") || tag(b, "updated") || tag(b, "published") || tag(b, "dc:date");
    const ts = when ? Date.parse(when) : NaN;
    const text = tag(b, "description") || tag(b, "summary");
    out.push({
      title: title.slice(0, 300),
      url: link && /^https?:\/\//.test(link) ? link : null,
      text: text && text !== title ? text.slice(0, 400) : null,
      publishedAt: Number.isFinite(ts) ? ts : Date.now(),
      publisher: tag(b, "source"),
    });
  }
  return out;
}

async function feed(url: string): Promise<ReturnType<typeof parseFeed>> {
  try {
    const res = await fetch(url, { headers: UA, cache: "no-store", signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return [];
    return parseFeed(await res.text());
  } catch {
    return [];
  }
}

const gnews = (q: string) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;

/** General top news (free feeds). */
const GENERAL: { url: string; source: string; tag: string }[] = [
  { url: "https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-US&gl=US&ceid=US:en", source: "Google News", tag: "Business" },
  { url: "https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-US&gl=US&ceid=US:en", source: "Google News", tag: "World" },
  { url: "https://news.google.com/rss/headlines/section/topic/NATION?hl=en-US&gl=US&ceid=US:en", source: "Google News", tag: "US" },
  { url: "https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-US&gl=US&ceid=US:en", source: "Google News", tag: "Tech" },
  { url: "https://finance.yahoo.com/news/rssindex", source: "Yahoo Finance", tag: "Markets" },
  { url: "https://www.federalreserve.gov/feeds/press_all.xml", source: "Federal Reserve", tag: "Fed" },
];

interface Followed {
  symbol: string;
  name: string;
  cik: number | null;
  thesis: string | null;
}

/** Everything the agents track, gathered by plain code. */
export async function followed(): Promise<{ companies: Followed[]; firms: string[] }> {
  const map = new Map<string, Followed>();
  const add = (symbol: string, name: string, cik: number | null) => {
    const prev = map.get(symbol);
    if (!prev) map.set(symbol, { symbol, name, cik, thesis: null });
    else if (prev.cik === null && cik !== null) prev.cik = cik;
  };
  for (const c of pitchCompanies()) add(c.symbol, c.name, null);
  for (const c of tickersState().companies) add(c.symbol, c.name, c.cik);
  try {
    for (const c of (await modelsState()).companies) add(c.symbol, c.name, c.cik);
  } catch {
    /* models not set up */
  }
  for (const c of map.values()) {
    const t = section(readDossier(c.symbol), "Thesis").replace(/<!--[\s\S]*?-->/g, "").trim();
    c.thesis = t && !/^\(none/.test(t) ? t.slice(0, 200) : null;
  }
  const firms = [
    ...new Set(
      networkState()
        .contacts.filter((c) => c.firm)
        .map((c) => c.firm!.trim())
        .filter(Boolean),
    ),
  ].slice(0, 12);
  return { companies: [...map.values()].slice(0, 25), firms };
}

const NAME_STOP = new Set(["inc", "corp", "corporation", "company", "holdings", "group", "the", "ltd", "plc", "class", "common", "stock"]);

/** True when the text names the company by ticker or a distinctive word of its name. */
export function mentions(text: string, c: { symbol: string; name: string }): boolean {
  if (new RegExp(`(^|[^A-Za-z])\\$?${c.symbol.replace(/[.^$]/g, "\\$&")}([^A-Za-z]|$)`).test(text)) return true;
  const words = c.name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !NAME_STOP.has(w));
  const t = text.toLowerCase();
  return words.length > 0 && t.includes(words[0]);
}

export async function gather(now = Date.now()): Promise<Candidate[]> {
  const { companies, firms } = await followed();
  const out: Candidate[] = [];
  const push = (c: Omit<Candidate, "id">) => out.push({ ...c, id: storyKey(c.title) });

  const jobs: Promise<void>[] = [];

  // General top news.
  for (const g of GENERAL) {
    jobs.push(
      feed(g.url).then((items) => {
        for (const i of items.slice(0, 25)) {
          if (now - i.publishedAt > 24 * HOUR) continue;
          push({ title: i.title, text: i.text, url: i.url, source: i.publisher ? `${i.publisher} via ${g.source}` : g.source, kind: "general", tag: g.tag, publishedAt: i.publishedAt });
        }
      }),
    );
  }

  // News for each followed company.
  for (const c of companies) {
    jobs.push(
      feed(`https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(c.symbol)}&region=US&lang=en-US`).then((items) => {
        for (const i of items.slice(0, 10)) {
          if (now - i.publishedAt > 3 * 24 * HOUR) continue;
          // Yahoo's ticker feeds mix in general market stories: only tag the ones about this company.
          const about = mentions(`${i.title} ${i.text ?? ""}`, c);
          if (!about && now - i.publishedAt > 24 * HOUR) continue;
          push({ title: i.title, text: i.text, url: i.url, source: "Yahoo Finance", kind: about ? "yours" : "general", tag: about ? c.symbol : "Markets", publishedAt: i.publishedAt });
        }
      }),
    );
    // Big price moves (plain code).
    jobs.push(
      fetchQuote(c.symbol, c.symbol)
        .then((q) => {
          if (q.changePct === null || Math.abs(q.changePct) < 5) return;
          const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(now));
          const title = `${c.symbol} ${q.changePct > 0 ? "up" : "down"} ${Math.abs(q.changePct).toFixed(1)}% today`;
          out.push({
            id: `move-${c.symbol}-${day}`,
            title,
            text: q.price !== null ? `${c.name} at ${q.price.toFixed(2)}.` : null,
            url: `https://finance.yahoo.com/quote/${encodeURIComponent(c.symbol)}`,
            source: "Yahoo Finance quote",
            kind: "yours",
            tag: c.symbol,
            publishedAt: now,
            importance: 5,
            breaking: true,
          });
        })
        .catch(() => {}),
    );
    // New SEC filings (needs SEC_USER_AGENT).
    if (c.cik !== null && secReady()) {
      jobs.push(
        (getJson(`https://data.sec.gov/submissions/CIK${String(c.cik).padStart(10, "0")}.json`, secHeaders()) as Promise<Parameters<typeof recentFilings>[1]>)
          .then((sub) => {
            for (const f of recentFilings(c.cik!, sub, now).filings) {
              const at = Date.parse(`${f.date}T12:00:00Z`);
              if (now - at > 3 * 24 * HOUR) continue;
              const earnings = f.form === "8-K" && f.items?.includes("2.02");
              out.push({
                id: `sec-${f.url}`,
                title: `${c.symbol} filed ${f.form}${earnings ? " (earnings results)" : f.items ? ` (items ${f.items})` : ""}`,
                text: c.name,
                url: f.url,
                source: "SEC EDGAR",
                kind: "yours",
                tag: c.symbol,
                publishedAt: at,
                importance: f.form === "8-K" || f.form.startsWith("10-") ? 4 : 3,
                breaking: f.form === "8-K",
              });
            }
          })
          .catch(() => {}),
      );
    }
  }

  // Networking contacts' firms (firm names only, never people).
  for (const firm of firms) {
    jobs.push(
      feed(gnews(`"${firm}" when:3d`)).then((items) => {
        for (const i of items.slice(0, 5)) push({ title: i.title, text: i.text, url: i.url, source: i.publisher ? `${i.publisher} via Google News` : "Google News", kind: "yours", tag: firm, publishedAt: i.publishedAt });
      }),
    );
  }

  // Assignments due in the next 24 hours (from the Canvas feed, if set up).
  jobs.push(
    loadFeed()
      .then((f) => {
        for (const i of f.items) {
          if (!i.due) continue;
          const due = Date.parse(i.due);
          if (due < now || due - now > 24 * HOUR) continue;
          out.push({
            id: `due-${storyKey(`${i.course} ${i.title}`)}-${i.due}`,
            title: `Due ${new Date(due).toLocaleString("en-US", { timeZone: TZ, weekday: "short", hour: "numeric", minute: "2-digit" })}: ${i.title}`,
            text: i.course,
            url: i.url ?? null,
            source: "Canvas",
            kind: "yours",
            tag: "School",
            publishedAt: now,
            importance: 4,
          });
        }
      })
      .catch(() => {}),
  );

  await Promise.all(jobs);
  // One copy per story; a company-specific copy beats a general one.
  const byId = new Map<string, Candidate>();
  for (const c of out) {
    const prev = byId.get(c.id);
    if (!prev || (prev.kind === "general" && c.kind === "yours")) byId.set(c.id, c);
  }
  return [...byId.values()];
}

// ---------- Ranking ----------

interface Ranked {
  id: string;
  keep: boolean;
  importance: number;
  breaking: boolean;
  summary: string;
}

const SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          keep: { type: "boolean" },
          importance: { type: "integer" },
          breaking: { type: "boolean" },
          summary: { type: "string" },
        },
        required: ["id", "keep", "importance", "breaking", "summary"],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
};

function interests(companies: Followed[], firms: string[]): string {
  return [
    "Reader: a finance student at Indiana University in a student investment fund; follows markets, macro, the Fed, AI and semiconductors closely, and long/short equity ideas.",
    companies.length ? `Companies he follows: ${companies.map((c) => `${c.symbol} (${c.name})${c.thesis ? ` thesis: ${c.thesis}` : ""}`).join("; ")}` : "",
    firms.length ? `Firms where he has networking contacts: ${firms.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Haiku ranks and summarizes. Returns cost in dollars. */
async function rankWithHaiku(cands: Candidate[], about: string): Promise<{ ranked: Map<string, Ranked>; cost: number }> {
  const client = new Anthropic();
  const list = cands.map((c) => ({ id: c.id, kind: c.kind, tag: c.tag, source: c.source, title: c.title, text: c.text?.slice(0, 240) ?? null }));
  const msg = await client.messages.create({
    model: HEADLINE_MODEL,
    max_tokens: 8000,
    system:
      "You edit a personal headline feed. For each item decide keep (true only if it is real news worth a glance: skip listicles, ads, opinion fluff, stock-promo spam, duplicates of another item, and stale or trivial stories), " +
      "importance 1-5 for this reader (5 = he must know now: market-moving, his companies' material news, major world events), breaking (true only for fresh, major, fast-moving events), " +
      "and a factual summary of at most 18 words that adds what the title doesn't say. Never invent facts beyond the title and text. Answer for every id.",
    messages: [{ role: "user", content: `${about}\n\nItems:\n${JSON.stringify(list)}` }],
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
  });
  const cost = (msg.usage.input_tokens * PRICE_IN + msg.usage.output_tokens * PRICE_OUT) / 1_000_000;
  const ranked = new Map<string, Ranked>();
  if (msg.stop_reason === "refusal") return { ranked, cost };
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  try {
    for (const r of (JSON.parse(text) as { items: Ranked[] }).items) ranked.set(r.id, r);
  } catch {
    /* cut off: rank the rest by code */
  }
  return { ranked, cost };
}

/** Free fallback: company news and code-flagged items first, then a few top general stories. */
function rankPlain(c: Candidate): Ranked {
  const importance = c.importance ?? (c.kind === "yours" ? 3 : 2);
  return { id: c.id, keep: true, importance, breaking: Boolean(c.breaking), summary: c.text && c.text.length < 200 ? c.text : "" };
}

// ---------- Running ----------

const g = globalThis as typeof globalThis & { __agentWorldHeadlines?: { running: boolean; timer: ReturnType<typeof setTimeout> | null; nextRun: number | null } };
const run = (g.__agentWorldHeadlines ??= { running: false, timer: null, nextRun: null });

export async function refreshHeadlines(now = Date.now(), opts: { overnight?: boolean } = {}): Promise<{ added: number }> {
  if (run.running) return { added: 0 };
  run.running = true;
  try {
    const store = load();
    const seen = new Set(store.seen);
    const fresh = (await gather(now)).filter((c) => !seen.has(c.id));
    // Newest and company-specific first, capped so a run stays cheap.
    fresh.sort((a, b) => (a.kind === b.kind ? b.publishedAt - a.publishedAt : a.kind === "yours" ? -1 : 1));
    // The overnight update covers 12 hours, so it may take more.
    const batch = fresh.slice(0, opts.overnight ? MAX_NEW_PER_RUN * 2 : MAX_NEW_PER_RUN);

    let ranked = new Map<string, Ranked>();
    let mode: "haiku" | "plain" = "plain";
    store.error = null;
    const hasKey = Boolean(process.env.ANTHROPIC_API_KEY?.trim());
    if (batch.length && hasKey && store.spend.usd < budget()) {
      try {
        const { companies, firms } = await followed();
        const r = await rankWithHaiku(batch, interests(companies, firms));
        ranked = r.ranked;
        store.spend.usd = Math.round((store.spend.usd + r.cost) * 1e6) / 1e6;
        mode = "haiku";
      } catch (err) {
        store.error = err instanceof Error ? `Haiku ranking failed (${err.message.slice(0, 160)}); ranked by code this time.` : "Haiku ranking failed.";
      }
    } else if (hasKey && store.spend.usd >= budget()) {
      store.error = `Monthly cap of $${budget().toFixed(2)} reached; ranking by code until next month.`;
    }
    store.mode = mode;

    // General news only makes the cut with importance 3+; plain mode keeps the 8 newest.
    let generalLeft = opts.overnight ? 15 : 8;
    const added: Headline[] = [];
    for (const c of batch) {
      const r = ranked.get(c.id) ?? rankPlain(c);
      if (!r.keep && c.importance === undefined) continue;
      const importance = Math.max(1, Math.min(5, Math.max(r.importance, c.importance ?? 0)));
      if (c.kind === "general") {
        if (mode === "haiku" ? importance < 3 : generalLeft-- <= 0) continue;
      }
      added.push({
        id: c.id,
        title: c.title,
        summary: r.summary?.trim() || null,
        url: c.url,
        source: c.source,
        kind: c.kind,
        tag: c.tag,
        importance,
        breaking: Boolean(c.breaking || (r.breaking && importance >= 4)),
        publishedAt: Math.min(c.publishedAt, now),
        addedAt: now,
        ...(opts.overnight ? { overnight: true } : {}),
      });
    }
    for (const c of batch) seen.add(c.id);
    store.seen = [...seen].slice(-3000);
    store.items = [...added, ...store.items.filter((i) => now - i.publishedAt < KEEP_MS)]
      .sort((a, b) => b.publishedAt - a.publishedAt)
      .slice(0, MAX_ITEMS);
    store.lastRun = now;
    save(store);
    if (added.length) log("ok", `Headlines${opts.overnight ? " (overnight update)" : ""}: ${added.length} new${mode === "haiku" ? " (ranked by Haiku)" : ""}`);
    return { added: added.length };
  } finally {
    run.running = false;
  }
}

export function headlinesState(): HeadlinesState {
  const s = load();
  return {
    items: s.items,
    lastRun: s.lastRun,
    nextRun: run.nextRun,
    running: run.running,
    mode: process.env.ANTHROPIC_API_KEY?.trim() && s.spend.usd < budget() ? "haiku" : "plain",
    spentThisMonth: s.spend.usd,
    budget: budget(),
    error: s.error,
  };
}

/**
 * Hourly on the hour from 8 AM to 7 PM, Indianapolis time. Quiet from 8 PM;
 * the 8 AM run is the overnight update covering everything since the 7 PM
 * run. After a restart it catches up only during active hours.
 */
export function startHeadlines(): void {
  if (run.timer) return;
  const schedule = () => {
    const now = Date.now();
    const next = nextRunTime(now);
    run.nextRun = next;
    run.timer = setTimeout(async () => {
      const overnight = localHour(next) === DAY_START;
      await refreshHeadlines(Date.now(), { overnight }).catch((e) => log("warn", `Headlines refresh failed: ${e instanceof Error ? e.message : e}`));
      schedule();
    }, next - now);
  };
  schedule();
  const last = load().lastRun;
  const now = Date.now();
  if (!last || (now - last > HOUR && inActiveHours(now))) {
    // If quiet hours passed since the last run, this catch-up is the overnight update.
    let overnight = false;
    for (let t = (last ?? now) + HOUR; last && t < now; t += HOUR) if (!inActiveHours(t)) overnight = true;
    setTimeout(() => void refreshHeadlines(Date.now(), { overnight }).catch(() => {}), 20_000);
  }
}
