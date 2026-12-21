import { randomUUID } from "node:crypto";
import { AUTOMATIONS, getAutomation } from "../agents/registry";
import type { AutomationConfig } from "../agents/types";
import type { AutomationStatus } from "../agents/events";
import { isBusy, log } from "./bus";
import { runOnce } from "./runner";
import { resumeDue } from "./usage-pause";
import { automationUpdate } from "./updates";
import { buildEmailCheckPrompt, ensureStyleGuide } from "./email";
import { buildMarketsPrompt, lastCopy, saveReport } from "./markets";
import { addFeedItem, loadAutomationState, saveAutomationState } from "./store";

/**
 * Runs automations at their scheduled times while Agent World is running
 * (the auto-start service keeps it running in the background). A run that
 * was missed by up to 3 hours, e.g. while the Mac was asleep, still runs
 * once (only the latest missed time, so a late start never runs twice).
 */

const CHECK_EVERY_MS = 30_000;
const CATCH_UP_MINUTES = 180;

const g = globalThis as typeof globalThis & {
  __agentWorldScheduler?: ReturnType<typeof setInterval>;
  __agentWorldRunning?: Set<string>;
};
const running: Set<string> = (g.__agentWorldRunning ??= new Set());

interface Local {
  date: string; // YYYY-MM-DD
  minutes: number; // minutes since midnight
  weekday: number; // 0 = Sunday
}

function localNow(tz: string, at = new Date()): Local {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    weekday: days.indexOf(parts.weekday),
  };
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function runsOn(a: AutomationConfig, weekday: number): boolean {
  return a.days === "daily" || (weekday >= 1 && weekday <= 5);
}

function isPaused(a: AutomationConfig, paused: Record<string, boolean>): boolean {
  return paused[a.id] ?? Boolean(a.startPaused);
}

export function startScheduler(): void {
  if (g.__agentWorldScheduler) return;
  ensureStyleGuide();
  g.__agentWorldScheduler = setInterval(tick, CHECK_EVERY_MS);
  log("info", `Scheduler online · ${AUTOMATIONS.length} automation(s)`);
  setTimeout(tick, 5_000);
}

function tick(): void {
  resumeDue();
  const state = loadAutomationState();
  for (const a of AUTOMATIONS) {
    if (isPaused(a, state.paused) || running.has(a.id)) continue;
    const now = localNow(a.timezone);
    if (!runsOn(a, now.weekday)) continue;
    // The latest time that's due (within the catch-up window) and hasn't run.
    const due = a.times
      .filter((t) => {
        const late = now.minutes - toMinutes(t);
        return late >= 0 && late <= CATCH_UP_MINUTES;
      })
      .sort()
      .at(-1);
    if (!due) continue;
    const slot = `${now.date} ${due}`;
    if (state.ranSlots[a.id]?.includes(slot)) continue;
    if (isBusy(a.agentId)) continue; // try again on the next tick
    // Mark every earlier due time today as handled too.
    const handled = a.times.filter((t) => toMinutes(t) <= toMinutes(due)).map((t) => `${now.date} ${t}`);
    state.ranSlots[a.id] = [...new Set([...(state.ranSlots[a.id] ?? []), ...handled])].slice(-20);
    saveAutomationState(state);
    void runAutomation(a.id);
  }
}

/** Runs an automation now and posts its result to the feed. */
export async function runAutomation(id: string, resumeSessionId?: string): Promise<boolean> {
  const a = getAutomation(id);
  if (!a || running.has(id)) return false;
  running.add(id);
  try {
    const prompt =
      a.id === "markets-briefing" ? await buildMarketsPrompt(a.prompt) : a.id === "email-check" ? buildEmailCheckPrompt() : a.prompt;
    const { ok, text } = await runOnce(a.agentId, prompt, a.name, {
      engine: a.engine,
      model: a.model,
      effort: a.effort,
      automationId: a.id,
      resumeSessionId,
    });
    const shown = ok && a.id === "markets-briefing" ? lastCopy(text) : text;
    if (ok && a.id === "markets-briefing") saveReport(shown);
    addFeedItem({ id: randomUUID(), automationId: a.id, agentId: a.agentId, title: a.name, text: shown, ok, at: Date.now() });
    automationUpdate(a.id, a.name, ok, shown);
    const state = loadAutomationState();
    state.lastRun[a.id] = Date.now();
    saveAutomationState(state);
    return ok;
  } finally {
    running.delete(id);
  }
}

export function setPaused(id: string, paused: boolean): void {
  const state = loadAutomationState();
  state.paused[id] = paused;
  saveAutomationState(state);
  log("info", `${getAutomation(id)?.name ?? id} ${paused ? "paused" : "resumed"}`);
}

/** Next scheduled time as a timestamp, looking up to 8 days ahead. */
function nextRun(a: AutomationConfig): number | null {
  const start = Date.now();
  const sorted = [...a.times].sort();
  // Step through each minute boundary of each upcoming day in the zone.
  for (let day = 0; day < 8; day++) {
    for (const time of sorted) {
      // Find the instant whose local date/time in the zone matches.
      const probe = new Date(start + day * 86_400_000);
      const local = localNow(a.timezone, probe);
      if (!runsOn(a, local.weekday)) continue;
      const diff = toMinutes(time) - local.minutes;
      const candidate = probe.getTime() + diff * 60_000;
      const rounded = candidate - (candidate % 60_000);
      if (rounded > start) return rounded;
    }
  }
  return null;
}

function scheduleText(a: AutomationConfig): string {
  if (a.times.length === 0) return "On demand";
  const times = a.times
    .map((t) => {
      const [h, m] = t.split(":").map(Number);
      const hour = ((h + 11) % 12) + 1;
      return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
    })
    .join(" & ");
  return `${a.days === "weekdays" ? "Weekdays" : "Daily"} · ${times}`;
}

export function automationStatuses(): AutomationStatus[] {
  const state = loadAutomationState();
  return AUTOMATIONS.map((a) => ({
    id: a.id,
    name: a.name,
    agentId: a.agentId,
    schedule: scheduleText(a),
    paused: isPaused(a, state.paused),
    running: running.has(a.id),
    nextRun: isPaused(a, state.paused) ? null : nextRun(a),
    lastRun: state.lastRun[a.id] ?? null,
  }));
}

