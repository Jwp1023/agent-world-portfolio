/**
 * Sign-in alerts. When an agent using Chrome hits a sign-in page (Canvas,
 * Outlook, X…), it adds a line like
 *   [[LOGIN NEEDED: Canvas | https://iu.instructure.com]]
 * to its reply. Code spots it, shows a banner on every Agent World page,
 * sends a Mac notification, and (if NTFY_TOPIC is set) a phone push via the
 * free ntfy app. Agents never sign in themselves.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getAgent } from "../agents/registry";
import { log } from "./bus";
import { notifyJack } from "./notify";
import { systemDir } from "./paths";

export interface LoginAlert {
  id: string;
  site: string;
  url: string | null;
  agentId: string;
  /** What the agent was doing, e.g. "Canvas sync". */
  task: string | null;
  at: number;
}

/** Added to the instructions of every agent that uses Chrome. */
export const LOGIN_RULE =
  "If a website shows a sign-in page, a sign-in error, an expired session, or a two-factor prompt, don't try to sign in or get around it. Stop that part of the task, tell Jack, and include this line exactly once in your reply so Agent World can alert him: [[LOGIN NEEDED: <site name> | <the site's sign-in or home URL>]]. Skip the line for sites your instructions say not to sign in to (like LinkedIn for research): just use other public sources.";

const MARKER = /\[\[LOGIN NEEDED:\s*([^|\]]{1,60}?)\s*(?:\|\s*(https?:\/\/[^\s\]]{1,300}))?\s*\]\]/gi;
const EXPIRE_MS = 24 * 3_600_000;

function file(): string {
  return path.join(systemDir(), "alerts.json");
}

function load(): LoginAlert[] {
  try {
    const list = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file(), "utf8")) as LoginAlert[];
    return list.filter((a) => Date.now() - a.at < EXPIRE_MS);
  } catch {
    return [];
  }
}

function save(list: LoginAlert[]): void {
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(file()), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ `${file()}.tmp`, JSON.stringify(list, null, 2));
  fs.renameSync(/*turbopackIgnore: true*/ `${file()}.tmp`, file());
}

export function loginAlerts(): LoginAlert[] {
  return load();
}

export function dismissAlert(id: string): void {
  save(load().filter((a) => a.id !== id));
}

/** Finds sign-in markers in a reply. */
export function findLoginMarkers(text: string): { site: string; url: string | null }[] {
  return [...text.matchAll(MARKER)].map((m) => ({ site: m[1].trim(), url: m[2] ?? null }));
}

/** Replaces markers with a readable line for the chat and feed. */
export function stripLoginMarkers(text: string): string {
  return text.replace(MARKER, (_, site: string) => `🔐 Sign-in needed: ${site.trim()}`);
}

/**
 * Checks an agent's reply. Raises an alert per site it flags; when a run
 * that used Chrome finishes without flagging anything, that agent's old
 * alerts clear (it got through, so you must have signed in).
 */
export function checkReply(agentId: string, text: string, task: string | null, usedChrome: boolean): void {
  const found = findLoginMarkers(text);
  let list = load();
  if (!found.length) {
    if (!usedChrome) return;
    const before = list.length;
    list = list.filter((a) => a.agentId !== agentId);
    if (list.length !== before) save(list);
    return;
  }
  for (const f of found) {
    if (list.some((a) => a.site.toLowerCase() === f.site.toLowerCase())) continue;
    const alert: LoginAlert = { id: randomUUID(), site: f.site, url: f.url, agentId, task, at: Date.now() };
    list.push(alert);
    notify(alert);
  }
  save(list);
}

function notify(a: LoginAlert): void {
  const agent = getAgent(a.agentId)?.name ?? a.agentId;
  const body = `${agent} needs you to sign in to ${a.site} in Chrome${a.task ? ` (${a.task})` : ""}.`;
  log("warn", `🔐 ${body}`, a.agentId);
  notifyJack({ title: "Agent World", subtitle: `Sign-in needed: ${a.site}`, body, tags: "lock", click: a.url, agentId: a.agentId });
}
