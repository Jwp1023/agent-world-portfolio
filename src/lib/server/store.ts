import fs from "node:fs";
import path from "node:path";
import type { ChatItem, FeedItem } from "../agents/events";
import { systemDir } from "./paths";

/** Small JSON files on disk, so history survives restarts. */

function file(name: string): string {
  return path.join(systemDir(), name);
}

function readJson<T>(name: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file(name), "utf8")) as T;
  } catch {
    return fallback;
  }
}

function writeJson(name: string, value: unknown): void {
  const target = file(name);
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp`;
  fs.writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(value, null, 2));
  fs.renameSync(/*turbopackIgnore: true*/ tmp, target);
}

// ---------- Conversations ----------

export interface Conversation {
  /** Claude Code session id, so the agent remembers earlier turns. */
  sessionId: string | null;
  items: ChatItem[];
  lastActive: number | null;
}

const MAX_ITEMS = 400;

/** Chat threads (one per class) are kept apart from the agent's main chat. */
export function isValidThread(thread: string): boolean {
  return /^[A-Za-z0-9_-]{1,64}$/.test(thread);
}

function chatFile(agentId: string, thread?: string | null): string {
  if (thread && !isValidThread(thread)) throw new Error("Invalid thread.");
  return thread ? `chats/${agentId}--${thread}.json` : `chats/${agentId}.json`;
}

export function loadConversation(agentId: string, thread?: string | null): Conversation {
  return readJson<Conversation>(chatFile(agentId, thread), {
    sessionId: null,
    items: [],
    lastActive: null,
  });
}

export function saveConversation(agentId: string, convo: Conversation, thread?: string | null): void {
  writeJson(chatFile(agentId, thread), { ...convo, items: convo.items.slice(-MAX_ITEMS) });
}

// ---------- Automation feed ----------

const MAX_FEED = 100;

export function loadFeed(): FeedItem[] {
  return readJson<FeedItem[]>("feed.json", []);
}

export function addFeedItem(item: FeedItem): void {
  writeJson("feed.json", [item, ...loadFeed()].slice(0, MAX_FEED));
}

// ---------- Automation schedule state ----------

export interface AutomationState {
  paused: Record<string, boolean>;
  /** Slots already run, e.g. "markets-briefing@2026-12-14 07:00". */
  ranSlots: Record<string, string[]>;
  lastRun: Record<string, number>;
}

export function loadAutomationState(): AutomationState {
  return readJson<AutomationState>("automations.json", { paused: {}, ranSlots: {}, lastRun: {} });
}

export function saveAutomationState(state: AutomationState): void {
  writeJson("automations.json", state);
}
