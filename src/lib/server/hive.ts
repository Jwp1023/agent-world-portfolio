/**
 * The hive: memory every agent shares, in ~/AgentWorld/hive/.
 *   INDEX.md          one-page summary every agent sees on every turn (made by code)
 *   about-jack.md     who Jack is and how he likes things (agents keep it current)
 *   companies/SYM.md  one dossier per company: code fills the "auto" parts (Ticker
 *                     Lookup, Model Builder); agents write thesis, catalysts, notes
 *   activity.jsonl    what every agent finished, newest last
 *   requests/         handoff requests agents write for each other (see handoffs.ts)
 * Agents read full files only when a question needs them, so the cost per
 * turn is just the index.
 */
import fs from "node:fs";
import path from "node:path";
import { getAgent } from "../agents/registry";
import { homeDir } from "./paths";

export function hiveDir(): string {
  return path.join(homeDir(), "hive");
}

const companiesDir = () => path.join(hiveDir(), "companies");
export const requestsDir = () => path.join(hiveDir(), "requests");

function read(file: string): string | null {
  try {
    return fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8");
  } catch {
    return null;
  }
}

function write(file: string, text: string): void {
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(file), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ `${file}.tmp`, text);
  fs.renameSync(/*turbopackIgnore: true*/ `${file}.tmp`, file);
}

const ABOUT_SEED = `# About Jack
Durable preferences every agent should follow. Keep this short; edit instead of appending duplicates.
- Finance student at Indiana University (IMW). Interested in equity research, markets, long/short ideas.
- Wants concise, scannable bullets that lead with numbers. Push back when evidence is weak.
- Free sources only; flag paywalled data (FactSet/Bloomberg) instead of guessing.
- Keep Claude plan usage low: reuse what's already in this shared memory before searching again.
- Uses Outlook (IU) and Canvas. Never send emails or create Outlook drafts; drafts live only in Agent World.
- Curiosity-driven ideas, not a case format, unless he says otherwise in a company's chat.
`;

/** Creates the folder and seed files the first time. */
export function ensureHive(): void {
  for (const d of [companiesDir(), requestsDir()]) fs.mkdirSync(/*turbopackIgnore: true*/ d, { recursive: true });
  const about = path.join(hiveDir(), "about-jack.md");
  if (!fs.existsSync(/*turbopackIgnore: true*/ about)) write(about, ABOUT_SEED);
  if (!fs.existsSync(/*turbopackIgnore: true*/ path.join(hiveDir(), "INDEX.md"))) refreshIndex();
}

// ---------- Activity ----------

interface Activity {
  at: number;
  agentId: string;
  text: string;
  symbol?: string;
}

export function recordActivity(agentId: string, text: string, symbol?: string): void {
  try {
    ensureDirs();
    fs.appendFileSync(/*turbopackIgnore: true*/ path.join(hiveDir(), "activity.jsonl"), JSON.stringify({ at: Date.now(), agentId, text, symbol } satisfies Activity) + "\n");
    refreshIndex();
  } catch {
    // Memory is a convenience; never break a run over it.
  }
}

function ensureDirs(): void {
  fs.mkdirSync(/*turbopackIgnore: true*/ companiesDir(), { recursive: true });
}

function recentActivity(n: number): Activity[] {
  const text = read(path.join(hiveDir(), "activity.jsonl"));
  if (!text) return [];
  const lines = text.trim().split("\n");
  // Keep the file small.
  if (lines.length > 500) write(path.join(hiveDir(), "activity.jsonl"), lines.slice(-300).join("\n") + "\n");
  return lines
    .slice(-n)
    .map((l) => {
      try {
        return JSON.parse(l) as Activity;
      } catch {
        return null;
      }
    })
    .filter((a): a is Activity => a !== null);
}

// ---------- Company dossiers ----------

export function dossierPath(symbol: string): string {
  return path.join(companiesDir(), `${symbol}.md`);
}

export function readDossier(symbol: string): string | null {
  return read(dossierPath(symbol));
}

function dossierSeed(symbol: string, name: string): string {
  return `# ${symbol}: ${name}

## Thesis
(none yet)

## Catalysts
Format: - YYYY-MM-DD: event (source)

## Model inputs
Thesis legs for the model: the Revenue Build or P&L row each feeds, mechanism, inputs needed, sourced facts. Assumption values are Jack's to type.

## Notes
`;
}

/** Makes sure a dossier exists. */
export function ensureDossier(symbol: string, name: string): void {
  if (!fs.existsSync(/*turbopackIgnore: true*/ dossierPath(symbol))) {
    write(dossierPath(symbol), dossierSeed(symbol, name));
    refreshIndex();
  }
}

/**
 * Replaces a code-maintained block (between <!-- auto:key --> markers) at the
 * top of the dossier. Agents edit everything else.
 */
export function setAutoSection(symbol: string, name: string, key: string, body: string): void {
  try {
    ensureDossier(symbol, name);
    const text = readDossier(symbol) ?? dossierSeed(symbol, name);
    const block = `<!-- auto:${key} -->\n${body.trim()}\n<!-- /auto:${key} -->`;
    const re = new RegExp(`<!-- auto:${key} -->[\\s\\S]*?<!-- /auto:${key} -->`);
    const next = re.test(text) ? text.replace(re, block) : text.replace(/\n## Thesis/, `\n${block}\n\n## Thesis`);
    write(dossierPath(symbol), next.includes(block) ? next : `${text.trim()}\n\n${block}\n`);
    refreshIndex();
  } catch {
    // Never break a run over memory.
  }
}

/** A dossier section's text (agent-written), e.g. "Thesis". */
export function section(text: string | null, heading: string): string {
  if (!text) return "";
  const m = text.match(new RegExp(`\\n##\\s*${heading}[^\\n]*\\n`, "i"));
  if (!m || m.index === undefined) return "";
  const rest = text.slice(m.index + m[0].length);
  const end = rest.search(/\n##\s|\n<!-- auto:/);
  return (end >= 0 ? rest.slice(0, end) : rest).trim();
}

export interface Catalyst {
  date: string;
  text: string;
}

/** Dated catalysts from a dossier ("- 2027-02-05: Q4 earnings"), soonest first. */
export function catalysts(symbol: string): Catalyst[] {
  const text = readDossier(symbol);
  const lines = [section(text, "Catalysts"), ...[...(text ?? "").matchAll(/<!-- auto:\w+ -->([\s\S]*?)<!-- \/auto/g)].map((m) => m[1])].join("\n").split("\n");
  const seen = new Set<string>();
  const out: Catalyst[] = [];
  for (const l of lines) {
    const m = l.match(/(\d{4}-\d{2}-\d{2})\)?\s*[:—–-]\s*(.+)/);
    if (!m) continue;
    const key = `${m[1]}|${m[2].trim().toLowerCase().slice(0, 30)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ date: m[1], text: m[2].trim() });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function listDossiers(): string[] {
  try {
    return fs
      .readdirSync(/*turbopackIgnore: true*/ companiesDir())
      .filter((f) => f.endsWith(".md"))
      .map((f) => f.slice(0, -3))
      .sort();
  } catch {
    return [];
  }
}

/** Saves a copy of another agent's output (a brief, a plan) where every agent can read it. */
export function shareFile(rel: string, text: string): void {
  try {
    write(path.join(hiveDir(), rel), text);
  } catch {
    // ignore
  }
}

// ---------- Index ----------

const today = () => new Date().toISOString().slice(0, 10);

function oneLine(s: string, n = 110): string {
  const t = s.replace(/\s+/g, " ").replace(/^\(none yet\)$/, "").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

/** Rewrites INDEX.md from the dossiers and activity. Plain code, no Claude. */
export function refreshIndex(): void {
  try {
    const companies = listDossiers().map((sym) => {
      const text = readDossier(sym) ?? "";
      const title = text.match(/^#\s*(.+)$/m)?.[1] ?? sym;
      const status = [...text.matchAll(/<!-- auto:\w+ -->\n?(.*)/g)].map((m) => oneLine(m[1], 60)).filter(Boolean);
      const thesis = oneLine(section(text, "Thesis"));
      const next = catalysts(sym).find((c) => c.date >= today());
      return `- ${title}${status.length ? ` · ${status.join(" · ")}` : ""}${thesis ? ` · thesis: ${thesis}` : ""}${next ? ` · next: ${next.date} ${oneLine(next.text, 50)}` : ""}`;
    });
    const activity = recentActivity(12).map((a) => {
      const when = new Date(a.at).toLocaleString("en-US", { timeZone: "America/Indianapolis", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      return `- ${when} · ${getAgent(a.agentId)?.name ?? a.agentId}: ${oneLine(a.text, 100)}`;
    });
    write(
      path.join(hiveDir(), "INDEX.md"),
      `# Shared memory index (updated ${new Date().toISOString()})
- about-jack.md: who Jack is and how he likes things
- companies/<TICKER>.md: one dossier per company (briefs, model, thesis, catalysts, notes)
- files/: full copies of briefs, model plans, and model delivery notes named in the dossiers

## Companies
${companies.join("\n") || "(none yet)"}

## Recent activity
${activity.join("\n") || "(none yet)"}
`,
    );
  } catch {
    // ignore
  }
}

/**
 * The index without its timestamp and activity list, so the text added to
 * every agent's system prompt only changes when the companies change. That
 * keeps Claude's prompt cache warm across turns (cheaper on the plan).
 */
function stableIndex(index: string): string {
  return index
    .replace(/^# Shared memory index \(updated [^)]*\)/m, "# Shared memory index")
    .replace(/\n## Recent activity[\s\S]*$/, "")
    .trim();
}

/** Added to every agent's instructions: how to use the hive, plus the index. */
export function hivePrompt(agentId: string): string {
  const index = read(path.join(hiveDir(), "INDEX.md")) ?? "";
  return `SHARED MEMORY ("hive"). All Agent World agents share the folder ${hiveDir()}. You can read and edit files there.
- Before working on a company, read its dossier (companies/<TICKER>.md) if one exists, and reuse what other agents found instead of searching again. If this chat's instructions already include the dossier, use that copy instead of reading the file again (re-read only after you or another agent changed it).
- When you learn something durable about a company (thesis, dated catalysts as "- YYYY-MM-DD: event (source)", key numbers, decisions Jack made), add it to that company's dossier under the right heading. Never edit the <!-- auto --> blocks; code maintains them. Create a dossier for a new company by copying the headings of an existing one.
- When you learn a durable preference of Jack's, update about-jack.md (short, no duplicates). Don't write private details from emails there.
- To ask another agent for work, write a JSON file in requests/ (any file name): {"from":"${agentId}","action":"ticker.quick|ticker.deep|model.start|model.build|model.thesis","symbol":"TICKER","note":"why"}. ticker.quick runs automatically; the others wait for Jack's OK. Tell Jack you asked.
- Don't read every file; open only what the task needs. Recent activity across agents is at the end of INDEX.md.

${stableIndex(index)}`;
}
