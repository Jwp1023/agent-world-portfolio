import fs from "node:fs";
import path from "node:path";
import { marketEmailsSince } from "./email";
import { fetchMarketData, formatMarketData } from "./market-data";
import { agentDir } from "./paths";

export const MARKETS_AGENT = "office-markets";
const TZ = "America/Indianapolis";

export interface ReportMeta {
  /** e.g. "2026-12-14-PM" */
  id: string;
  date: string;
  slot: "AM" | "PM";
  at: number;
}

function reportsDir(): string {
  return path.join(agentDir(MARKETS_AGENT), "reports");
}

function slotNow(at = new Date()): { date: string; slot: "AM" | "PM" } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, slot: Number(parts.hour) < 12 ? "AM" : "PM" };
}

export function listReports(): ReportMeta[] {
  let names: string[] = [];
  try {
    names = fs.readdirSync(/*turbopackIgnore: true*/ reportsDir());
  } catch {
    return [];
  }
  return names
    .map((n) => n.match(/^(\d{4}-\d{2}-\d{2})-(AM|PM)\.md$/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => ({
      id: `${m[1]}-${m[2]}`,
      date: m[1],
      slot: m[2] as "AM" | "PM",
      at: fs.statSync(/*turbopackIgnore: true*/ path.join(reportsDir(), m[0])).mtimeMs,
    }))
    .sort((a, b) => b.id.localeCompare(a.id));
}

export function readReport(id: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}-(AM|PM)$/.test(id)) return null;
  try {
    return fs.readFileSync(/*turbopackIgnore: true*/ path.join(reportsDir(), `${id}.md`), "utf8");
  } catch {
    return null;
  }
}

export function saveReport(text: string): ReportMeta {
  text = lastCopy(text);
  const { date, slot } = slotNow();
  fs.mkdirSync(/*turbopackIgnore: true*/ reportsDir(), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ path.join(reportsDir(), `${date}-${slot}.md`), text);
  return { id: `${date}-${slot}`, date, slot, at: Date.now() };
}

/**
 * Safety net: if the brief's text holds more than one copy (a reply that was
 * cut off and sent again), keep only the last, complete one.
 */
export function lastCopy(text: string): string {
  const starts = [...text.matchAll(/(^|\n|[^\n])## 1\. /g)].map((m) => (m.index ?? 0) + m[1].length);
  return starts.length > 1 ? text.slice(starts[starts.length - 1]).trim() : text;
}

/** Pulls the "What I'd memorize" and "Summary" parts of a brief, to avoid repeats next time. */
function recap(text: string): string {
  const pick = (heading: RegExp) => {
    const m = text.match(heading);
    if (!m || m.index === undefined) return "";
    const rest = text.slice(m.index + m[0].length);
    const end = rest.search(/\n##\s/);
    return (end >= 0 ? rest.slice(0, end) : rest).trim();
  };
  const memorize = pick(/##\s*What I'd memorize[^\n]*\n/i);
  const summary = pick(/##\s*Summary[^\n]*\n/i);
  return [summary && `Summary:\n${summary}`, memorize && `Facts already covered:\n${memorize}`].filter(Boolean).join("\n\n").slice(0, 4000);
}

/** The brief's prompt plus everything plain code can gather first. */
export async function buildMarketsPrompt(base: string): Promise<string> {
  const now = new Date();
  const { slot } = slotNow(now);
  const [data] = await Promise.all([fetchMarketData()]);
  const previous = listReports()[0];
  const prevText = previous ? readReport(previous.id) : null;
  const emails = marketEmailsSince(previous?.at ?? Date.now() - 36 * 3_600_000);
  const local = now.toLocaleString("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

  return `${base}

This is the ${slot === "AM" ? "MORNING" : "EVENING"} brief. It's ${local} Eastern.

Market data:
${formatMarketData(data)}

Previous brief (${previous ? `${previous.date} ${previous.slot}` : "none yet"}):
${prevText ? recap(prevText) || "(no recap found)" : "(none)"}

Market emails from the user's inbox since then:
${emails.length ? emails.map((e) => `- ${e.from ? `${e.from}: ` : ""}${e.subject}: ${e.summary}`).join("\n") : "(none)"}`;
}
