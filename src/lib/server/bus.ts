import { randomUUID } from "node:crypto";
import type { LogEvent } from "../agents/events";

/**
 * The live system log. Keeps recent lines in memory and pushes new ones to
 * every open HUD. Stored on globalThis so it survives dev hot-reloads.
 */
interface Bus {
  recent: LogEvent[];
  listeners: Set<(e: LogEvent) => void>;
  busy: Set<string>;
  startedAt: number;
}

const g = globalThis as typeof globalThis & { __agentWorldBus?: Bus };
const bus: Bus = (g.__agentWorldBus ??= {
  recent: [],
  listeners: new Set(),
  busy: new Set(),
  startedAt: Date.now(),
});

const MAX_RECENT = 200;

export function log(level: LogEvent["level"], text: string, agentId?: string): void {
  const event: LogEvent = { id: randomUUID(), at: Date.now(), level, text, agentId };
  bus.recent.push(event);
  if (bus.recent.length > MAX_RECENT) bus.recent.shift();
  for (const listener of bus.listeners) listener(event);
}

export function recentLog(): LogEvent[] {
  return bus.recent.slice(-100);
}

export function subscribe(listener: (e: LogEvent) => void): () => void {
  bus.listeners.add(listener);
  return () => bus.listeners.delete(listener);
}

/**
 * Work slots. A key is an agent id ("school-assignments") or an agent id
 * plus a chat thread ("school-assignments#12345", one per class).
 */
export function workKey(agentId: string, thread?: string | null): string {
  return thread ? `${agentId}#${thread}` : agentId;
}

/** Marks a slot as working. Returns false if it was already busy. */
export function claim(key: string): boolean {
  if (bus.busy.has(key)) return false;
  bus.busy.add(key);
  return true;
}

export function release(key: string): void {
  bus.busy.delete(key);
}

/** True if this exact slot is working. */
export function isKeyBusy(key: string): boolean {
  return bus.busy.has(key);
}

/** True if the agent is working on anything, in any thread. */
export function isBusy(agentId: string): boolean {
  for (const key of bus.busy) if (key === agentId || key.startsWith(`${agentId}#`)) return true;
  return false;
}

export function startedAt(): number {
  return bus.startedAt;
}
