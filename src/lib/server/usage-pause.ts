import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { getAgent } from "../agents/registry";
import { log } from "./bus";
import { notifyJack } from "./notify";
import { systemDir } from "./paths";
import { formatResume, limitName } from "./usage-limit";

/**
 * When Jack's Claude plan hits its 5-hour or weekly usage limit, work is
 * paused, not failed: each task keeps its Claude Code session (and any
 * files it already wrote) and picks up where it stopped once the limit
 * resets. Paused tasks are saved in .system/paused.json and shown in a
 * banner on every page.
 */

export interface PausedTask {
  id: string;
  /** "chat" resumes a chat thread; "run" wakes a background job that is waiting. */
  kind: "chat" | "run";
  agentId: string;
  thread: string | null;
  label: string;
  sessionId: string | null;
  /** Jack's message or the job's prompt, so the resumed turn knows the task. */
  text: string;
  automationId?: string;
  limit: string;
  resumeAt: number;
  pausedAt: number;
}

interface PauseFile {
  /** While set and in the future, plan runs wait instead of starting. */
  limitUntil: number | null;
  limit: string | null;
  tasks: PausedTask[];
}

/** Extra wait after the reset time, so the first resumed run isn't refused. */
const AFTER_RESET_MS = 90_000;
/** When Claude Code doesn't say when the limit resets, look again after this. */
const UNKNOWN_RESET_MS = 30 * 60_000;

const g = globalThis as typeof globalThis & {
  __agentWorldWaiters?: Map<string, (how: "resume" | "cancel") => void>;
  __agentWorldResumeChat?: (task: PausedTask) => Promise<void>;
};
const waiters: Map<string, (how: "resume" | "cancel") => void> = (g.__agentWorldWaiters ??= new Map());

function file(): string {
  return path.join(systemDir(), "paused.json");
}

function load(): PauseFile {
  try {
    const data = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file(), "utf8")) as PauseFile;
    return { limitUntil: data.limitUntil ?? null, limit: data.limit ?? null, tasks: Array.isArray(data.tasks) ? data.tasks : [] };
  } catch {
    return { limitUntil: null, limit: null, tasks: [] };
  }
}

function save(data: PauseFile): void {
  fs.mkdirSync(/*turbopackIgnore: true*/ systemDir(), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ file(), JSON.stringify(data, null, 2));
}

/** If the plan is at its limit, when work may start again (else null). */
export function planLimitUntil(): number | null {
  const d = load();
  return d.limitUntil && d.limitUntil > Date.now() ? d.limitUntil : null;
}

/**
 * Records that the plan hit its limit. Returns when to resume. Jack gets
 * one notification per limit, not one per paused task.
 */
export function notePlanLimit(resetsAt: number | null, kind?: string | null): number {
  const d = load();
  const resumeAt = (resetsAt && resetsAt > Date.now() ? resetsAt : Date.now() + UNKNOWN_RESET_MS) + AFTER_RESET_MS;
  const fresh = !d.limitUntil || d.limitUntil < Date.now();
  d.limitUntil = Math.max(resumeAt, fresh ? 0 : d.limitUntil ?? 0);
  d.limit = limitName(kind);
  for (const t of d.tasks) t.resumeAt = Math.max(t.resumeAt, d.limitUntil);
  save(d);
  if (fresh) {
    const when = resetsAt ? formatResume(d.limitUntil) : `about ${formatResume(d.limitUntil)} (reset time unknown, will check then)`;
    log("warn", `Claude ${d.limit} limit reached. Agent work is paused and resumes at ${when}.`);
    notifyJack({
      title: "Agent World",
      subtitle: `Paused: ${d.limit} limit reached`,
      body: `Agents paused their work and will pick up where they stopped at ${when}.`,
      tags: "pause_button",
    });
  }
  return d.limitUntil;
}

export function pausedTasks(): { limitUntil: number | null; limit: string | null; tasks: PausedTask[] } {
  const d = load();
  return { limitUntil: planLimitUntil(), limit: d.limit, tasks: d.tasks };
}

function addTask(task: Omit<PausedTask, "id" | "pausedAt">): PausedTask {
  const d = load();
  // One paused entry per chat thread.
  if (task.kind === "chat") d.tasks = d.tasks.filter((t) => !(t.kind === "chat" && t.agentId === task.agentId && t.thread === task.thread));
  const full: PausedTask = { ...task, id: randomUUID(), pausedAt: Date.now() };
  d.tasks.push(full);
  save(d);
  log("warn", `${getAgent(task.agentId)?.name ?? task.agentId}: "${task.label}" paused until ${formatResume(task.resumeAt)}`, task.agentId);
  return full;
}

function removeTask(id: string): PausedTask | null {
  const d = load();
  const t = d.tasks.find((x) => x.id === id) ?? null;
  d.tasks = d.tasks.filter((x) => x.id !== id);
  save(d);
  return t;
}

/** A chat turn hit the limit: remember the thread so it continues later. */
export function pauseChat(task: Omit<PausedTask, "id" | "pausedAt" | "kind" | "automationId">): PausedTask {
  return addTask({ ...task, kind: "chat" });
}

/** Jack wrote in a paused thread himself, so it no longer needs resuming. */
export function clearChatPause(agentId: string, thread: string | null): void {
  const d = load();
  const before = d.tasks.length;
  d.tasks = d.tasks.filter((t) => !(t.kind === "chat" && t.agentId === agentId && t.thread === thread));
  if (d.tasks.length !== before) save(d);
}

/**
 * A background job hit the limit: waits (without using any usage) until
 * the limit resets or Jack presses Resume now. Returns "cancel" if he
 * cancelled it.
 */
export function waitForReset(task: Omit<PausedTask, "id" | "pausedAt" | "kind">): Promise<"resume" | "cancel"> {
  const t = addTask({ ...task, kind: "run" });
  return new Promise((resolve) => {
    waiters.set(t.id, (how) => {
      waiters.delete(t.id);
      removeTask(t.id);
      resolve(how);
    });
  });
}

/** Lets runner.ts resume chats without a circular import. */
export function setChatResumer(fn: (task: PausedTask) => Promise<void>): void {
  g.__agentWorldResumeChat = fn;
}

/** Jack pressed Resume now (try right away) or Cancel on a paused task. */
export function actOnPaused(id: string, action: "resume" | "cancel"): boolean {
  const d = load();
  const t = d.tasks.find((x) => x.id === id);
  if (!t) return false;
  if (action === "resume") {
    d.limitUntil = null; // he believes the limit has reset; the run will find out
    save(d);
    void resumeTask(t);
  } else {
    const w = waiters.get(id);
    if (w) w("cancel");
    else removeTask(id);
    log("info", `${getAgent(t.agentId)?.name ?? t.agentId}: paused "${t.label}" cancelled`, t.agentId);
  }
  return true;
}

async function resumeTask(t: PausedTask): Promise<void> {
  if (t.kind === "run") {
    const w = waiters.get(t.id);
    if (w) return w("resume");
    // Agent World restarted while this job waited.
    removeTask(t.id);
    if (t.automationId) {
      const { runAutomation } = await import("./scheduler");
      void runAutomation(t.automationId, t.sessionId ?? undefined);
    } else {
      log("warn", `${t.label} was paused when Agent World restarted. Start it again from its page; files it already saved are kept.`, t.agentId);
    }
    return;
  }
  const resume = g.__agentWorldResumeChat;
  if (!resume) return;
  removeTask(t.id);
  await resume(t);
}

/** Called by the scheduler every 30 seconds: resumes tasks whose wait is over. */
export function resumeDue(): void {
  const d = load();
  if (!d.tasks.length) return;
  const now = Date.now();
  if (d.limitUntil && d.limitUntil > now) return;
  for (const t of d.tasks.filter((x) => x.resumeAt <= now)) void resumeTask(t);
}

/** Text sent to a session to carry on after a pause. */
export function continuePrompt(original: string, chat: boolean): string {
  const intro =
    "Your Claude usage limit has reset. Continue the task from exactly where you stopped: check what you already did " +
    "(your earlier turns and the files you saved) and don't redo finished steps or restart from the beginning.";
  return `${intro}\n\n${chat ? "Jack's request" : "The task"} was:\n${original}`;
}
