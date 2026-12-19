import fs from "node:fs";
import path from "node:path";
import { getAgent } from "../agents/registry";
import { log } from "./bus";
import { loadSnapshot } from "./canvas";
import { loadEmails } from "./email";
import { notifyJack } from "./notify";
import { systemDir } from "./paths";

/**
 * Phone pushes (ntfy, the same app as sign-in alerts and Allow/Deny) for
 * agent updates, so Jack stays current away from the Mac: the market brief,
 * new email that needs him, Canvas work due within a day, and long jobs
 * finishing. Only new things push, never the same item twice.
 *
 * ntfy topics aren't private, so pushes carry public market news, counts,
 * and assignment titles, never email contents or senders.
 * NTFY_UPDATES=off in .env.local turns these off (alerts still come).
 */

interface PushState {
  emails: string[];
  due: string[];
  /** False until the first run, which only records what's already there (no burst of old news). */
  seeded?: boolean;
}

function statePath(): string {
  return path.join(systemDir(), "push-state.json");
}

function loadState(): PushState {
  try {
    const s = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ statePath(), "utf8")) as Partial<PushState>;
    return { emails: s.emails ?? [], due: s.due ?? [], seeded: true };
  } catch {
    return { emails: [], due: [], seeded: false };
  }
}

function saveState(s: PushState): void {
  fs.mkdirSync(/*turbopackIgnore: true*/ systemDir(), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ statePath(), JSON.stringify({ emails: s.emails.slice(-300), due: s.due.slice(-300) }));
}

export function updatesOn(): boolean {
  return Boolean(process.env.NTFY_TOPIC?.trim()) && process.env.NTFY_UPDATES?.trim().toLowerCase() !== "off";
}

function phoneHostPath(): string {
  return path.join(systemDir(), "phone-host.txt");
}

/** Remembers the Tailscale address the first time the HUD is opened through it. */
export function notePhoneHost(host: string | null): void {
  if (!host || !/^[a-z0-9.-]+\.ts\.net$/i.test(host)) return;
  try {
    if (fs.readFileSync(/*turbopackIgnore: true*/ phoneHostPath(), "utf8").trim() === host) return;
  } catch {
    /* first time */
  }
  fs.mkdirSync(/*turbopackIgnore: true*/ systemDir(), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ phoneHostPath(), host);
}

/** Agent World's address on the phone (AGENT_WORLD_URL, else the Tailscale address seen), so a tap opens the page. */
function pageUrl(page: string): string | null {
  let base = process.env.AGENT_WORLD_URL?.trim().replace(/\/$/, "") ?? "";
  if (!base) {
    try {
      const host = fs.readFileSync(/*turbopackIgnore: true*/ phoneHostPath(), "utf8").trim();
      if (/^[a-z0-9.-]+\.ts\.net$/i.test(host)) base = `https://${host}`;
    } catch {
      /* not opened on the phone yet */
    }
  }
  return base && /^https?:\/\//.test(base) ? `${base}${page}` : null;
}

export function pushUpdate(subtitle: string, body: string, page: string, tags = "bell"): void {
  if (!updatesOn()) return;
  notifyJack({ title: "Agent World", subtitle, body, tags, click: pageUrl(page), phoneOnly: true });
}

/** After a scheduled automation finishes. */
export function automationUpdate(automationId: string, name: string, ok: boolean, text: string): void {
  if (!updatesOn()) return;
  try {
    if (!ok) {
      // A pause for the usage limit has its own push; skipped runs aren't news.
      if (/usage limit|was busy/i.test(text)) return;
      pushUpdate(`${name} didn't finish`, text.slice(0, 160), "/");
      return;
    }
    if (automationId === "markets-briefing") marketsUpdate(text);
    else if (automationId === "email-check") emailUpdate();
    else if (automationId === "canvas-sync") canvasUpdate();
  } catch (err) {
    log("warn", `Couldn't build the phone update for ${name}: ${err instanceof Error ? err.message : err}`);
  }
}

function marketsUpdate(text: string): void {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Indianapolis", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const which = hour < 12 ? "Morning" : "Evening";
  // The brief ends with a numbered summary, one line per section; the first is the market snapshot.
  const summary = text.split(/\n##\s*Summary\s*\n/i)[1] ?? "";
  const first = summary.match(/^\s*1\.\s*(.+)$/m)?.[1] ?? text.match(/^[^#|\n-].{40,}$/m)?.[0] ?? "";
  pushUpdate(`${which} market brief`, first.replace(/\*\*/g, "").slice(0, 220) || "Your brief is ready.", "/markets", "chart_with_upwards_trend");
}

function emailUpdate(): void {
  const state = loadState();
  const { emails } = loadEmails();
  const fresh = emails.filter((e) => !e.done && (e.category === "reply" || e.category === "action" || e.important) && !state.emails.includes(e.key));
  if (!fresh.length) return;
  state.emails.push(...fresh.map((e) => e.key));
  saveState(state);
  if (!state.seeded) return;
  const replies = fresh.filter((e) => e.category === "reply").length;
  const actions = fresh.filter((e) => e.category === "action").length;
  const other = fresh.length - replies - actions;
  const parts = [
    replies && `${replies} need${replies === 1 ? "s" : ""} a reply (draft ready)`,
    actions && `${actions} need${actions === 1 ? "s" : ""} you to do something`,
    other && `${other} worth reading`,
  ].filter(Boolean);
  pushUpdate(`${fresh.length} new email${fresh.length === 1 ? "" : "s"} for you`, `${parts.join(", ")}. Open Email Helper for details.`, "/email", "email");
}

function canvasUpdate(): void {
  const { snapshot } = loadSnapshot();
  if (!snapshot) return;
  const state = loadState();
  const now = Date.now();
  const soon = snapshot.courses.flatMap((c) =>
    c.upcoming
      .filter((u) => u.due && Date.parse(u.due) > now && Date.parse(u.due) - now < 26 * 3_600_000 && !/\(submitted\)/i.test(u.title))
      .map((u) => ({ key: `${c.id}|${u.title}|${u.due}`, title: u.title, due: Date.parse(u.due!) })),
  );
  const fresh = soon.filter((s) => !state.due.includes(s.key)).sort((a, b) => a.due - b.due);
  if (!fresh.length) return;
  state.due.push(...fresh.map((s) => s.key));
  saveState(state);
  if (!state.seeded) return;
  const time = (ms: number) =>
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Indianapolis", weekday: "short", hour: "numeric", minute: "2-digit" }).format(ms);
  const lines = fresh.slice(0, 3).map((s) => `${s.title} (${time(s.due)})`);
  if (fresh.length > 3) lines.push(`and ${fresh.length - 3} more`);
  pushUpdate(`Due within a day: ${fresh.length}`, lines.join("; "), "/assignments", "books");
}

/** A long job finished, e.g. a model build or a deep brief. */
export function jobUpdate(agentId: string, text: string, page: string): void {
  pushUpdate(getAgent(agentId)?.name ?? "Agent World", text, page, "white_check_mark");
}
