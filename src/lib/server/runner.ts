import { randomUUID } from "node:crypto";
import { getAgent } from "../agents/registry";
import type { AgentConfig } from "../agents/types";
import { prettyToolName, type ChatItem, type StreamEvent } from "../agents/events";
import { apiErrorText, runWithApi } from "./api-engine";
import { claim, log, release, workKey } from "./bus";
import { coachContext } from "./canvas";
import { COMPOSE_CONTEXT, draftContext } from "./email";
import { networkingContext, personContext } from "./network";
import { companyContext, tickerStartContext } from "./tickers";
import { catalystContext, modelCompanyContext, modelStartContext } from "./models";
import { recordActivity } from "./hive";
import { pitchCompanyContext, pitchModel, pitchStartContext } from "./pitch";
import { HEALTH_AGENT, healthRules, healthSnapshot } from "./health";
import { ClaudeCodeNotFoundError, describeInput, runClaudeCode, type EngineEvent } from "./claude-code";
import { loadConversation, saveConversation } from "./store";
import { checkReply, findLoginMarkers, stripLoginMarkers } from "./alerts";
import { approvalsOn } from "./approvals";
import { attachmentNote, type Attachment } from "./uploads";
import { foldersNamed } from "./privacy-check";
import { formatResume, limitName } from "./usage-limit";
import {
  clearChatPause,
  continuePrompt,
  notePlanLimit,
  pauseChat,
  planLimitUntil,
  setChatResumer,
  waitForReset,
  type PausedTask,
} from "./usage-pause";

/** Which engine runs agents: auto (default), claude-code, or api. */
export function backendSetting(): "auto" | "claude-code" | "api" {
  const v = process.env.BOT_BACKEND?.trim().toLowerCase();
  return v === "claude-code" || v === "api" ? v : "auto";
}

export class AgentBusyError extends Error {
  constructor(name: string) {
    super(`${name} is already working on something. Wait for it to finish.`);
  }
}

/**
 * Which engine runs scheduled automations: "auto" (default) uses the API
 * key when one is set, so your Console credit gets used, and your Claude
 * plan otherwise. Set AUTOMATION_ENGINE to "plan" or "api" to force one.
 */
export function automationEngine(): "api" | "plan" {
  const v = process.env.AUTOMATION_ENGINE?.trim().toLowerCase();
  if (v === "plan") return "plan";
  if (v === "api") return "api";
  return process.env.ANTHROPIC_API_KEY ? "api" : "plan";
}

/**
 * Picks the engine and yields its events. Claude Code is used when it's
 * installed; otherwise, if there's an API key, the API is used instead.
 */
async function* engine(
  agent: AgentConfig,
  prompt: string,
  session: { id: string; resume: boolean },
  history: { role: "user" | "assistant"; content: string }[],
  signal?: AbortSignal,
  extraPrompt?: string,
  overrides: { model?: string; effort?: AgentConfig["effort"]; chrome?: boolean; kind?: "chat" | "job"; openFolders?: string[] } = {},
): AsyncGenerator<EngineEvent> {
  const backend = backendSetting();
  const hasKey = Boolean(process.env.ANTHROPIC_API_KEY);
  if (backend === "api") {
    if (!hasKey) throw new Error('BOT_BACKEND is "api" but ANTHROPIC_API_KEY is missing from .env.local.');
    yield* runWithApi(agent, history, extraPrompt);
    return;
  }
  try {
    yield* runClaudeCode({ agent, prompt, sessionId: session.id, resume: session.resume, signal, extraPrompt, ...overrides });
  } catch (err) {
    if (backend === "auto" && err instanceof ClaudeCodeNotFoundError && hasKey) {
      yield* runWithApi(agent, history, extraPrompt);
      return;
    }
    throw err;
  }
}

const SESSION_LOST = "This agent's earlier session";

/**
 * Runs one chat message for an agent, saving the conversation and logging
 * activity to the HUD. Yields events for the browser as they happen.
 */
export async function* chatTurn(
  agentId: string,
  text: string,
  signal?: AbortSignal,
  thread?: string | null,
  options: { resumed?: PausedTask; files?: Attachment[] } = {},
): AsyncGenerator<StreamEvent> {
  const agent = getAgent(agentId);
  if (!agent) throw new Error("Unknown agent.");
  const key = workKey(agent.id, thread);
  if (!claim(key)) throw new AgentBusyError(agent.name);

  const resumed = options.resumed;
  // The request this turn works on: Jack's message, or the paused one it continues.
  let request = resumed ? resumed.text : text;
  if (!resumed) clearChatPause(agent.id, thread ?? null);
  const convo = loadConversation(agent.id, thread);
  const now = Date.now();
  if (resumed) {
    convo.items.push({ id: randomUUID(), kind: "notice", level: "warn", text: "▶ Usage limit reset. Picking up where it stopped.", at: now });
    text = continuePrompt(resumed.text, true);
  } else {
    const files = options.files ?? [];
    convo.items.push({ id: randomUUID(), kind: "user", text, at: now, ...(files.length ? { files } : {}) });
    // The agent sees where the files are; the chat shows them as chips.
    if (files.length) text = `${text}\n\n${attachmentNote(files)}`;
    request = text; // a paused turn resumes with the files named too
  }
  convo.lastActive = now;
  saveConversation(agent.id, convo, thread);
  const extraPrompt = threadContext(agent.id, thread);
  // Protected Mac folders (Downloads, Desktop…) Jack named in his last few messages are open for this turn.
  const openFolders = foldersNamed([
    request,
    ...convo.items.filter((i) => i.kind === "user").slice(-3).map((i) => (i as { text: string }).text),
  ]);
  const turnStart = convo.items.length;
  log("info", `${agent.name}${thread ? ` (${threadLabel(thread)})` : ""} ← "${clip(text)}"`, agent.id);

  const history = convo.items
    .filter((i): i is Extract<ChatItem, { kind: "user" | "assistant" }> => i.kind === "user" || i.kind === "assistant")
    .map((i) => ({ role: i.kind, content: i.text }));

  let reply: Extract<ChatItem, { kind: "assistant" }> | null = null;
  const tools = new Map<string, Extract<ChatItem, { kind: "tool" }>>();
  // Set when the plan's usage limit stops this turn.
  let limited: { resetsAt: number | null; kind: string | null } | null = null;
  const onPlan = backendSetting() !== "api";

  try {
    yield { type: "started" };
    // Already at the limit: don't start a run that would only be refused.
    const until = onPlan ? planLimitUntil() : null;
    if (until) limited = { resetsAt: until, kind: null };
    for (let attempt = 0; attempt < 2 && !limited; attempt++) {
      const resume = Boolean(convo.sessionId);
      const sessionId = convo.sessionId ?? randomUUID();
      convo.sessionId = sessionId;
      let retry = false;

      for await (const ev of engine(agent, withLiveContext(agent.id, text), { id: sessionId, resume }, history, signal, extraPrompt, { ...chatOverrides(agent.id, thread), kind: "chat", openFolders })) {
        if (ev.type === "text") {
          if (!reply) {
            reply = { id: randomUUID(), kind: "assistant", text: "", at: Date.now() };
            convo.items.push(reply);
          }
          reply.text += ev.text;
          yield { type: "text", text: ev.text };
        } else if (ev.type === "tool") {
          const item: Extract<ChatItem, { kind: "tool" }> = {
            id: ev.id,
            kind: "tool",
            name: ev.name,
            detail: describeInput(ev.input),
            status: "running",
            at: Date.now(),
          };
          tools.set(ev.id, item);
          convo.items.push(item);
          reply = null; // text after a tool starts a new bubble
          log("tool", `${agent.name} ▸ ${prettyToolName(ev.name)}${item.detail ? `: ${item.detail}` : ""}`, agent.id);
          yield { type: "tool", id: ev.id, name: ev.name, detail: item.detail };
        } else if (ev.type === "tool_done") {
          const item = tools.get(ev.id);
          if (item) item.status = ev.ok ? "done" : "error";
          yield { type: "tool_done", id: ev.id, ok: ev.ok };
        } else if (ev.type === "denied") {
          const names = ev.tools.map(prettyToolName).join(", ");
          const msg = approvalsOn()
            ? `Not run: ${names} (denied, no answer in time, or pointed to a safer tool).`
            : `Blocked by your access setting: ${names}. Allow it in .env.local (see docs/SETUP.md) if you want ${agent.name} to use it.`;
          convo.items.push({ id: randomUUID(), kind: "notice", level: "warn", text: msg, at: Date.now() });
          log("warn", `${agent.name}: ${msg}`, agent.id);
          yield { type: "notice", level: "warn", text: msg };
        } else if (ev.type === "rollback") {
          if (reply) {
            const keep = Math.max(0, reply.text.length - ev.chars);
            reply.text = reply.text.slice(0, keep);
            yield { type: "rollback", chars: ev.chars };
          }
        } else if (ev.type === "limit") {
          limited = { resetsAt: ev.resetsAt, kind: ev.kind };
          break;
        } else if (ev.type === "error") {
          if (ev.message.startsWith(SESSION_LOST) && attempt === 0) {
            convo.sessionId = null; // start fresh and try once more
            retry = true;
            continue;
          }
          throw new Error(ev.message);
        }
      }
      if (!retry) break;
    }
    if (limited) {
      const resumeAt = notePlanLimit(limited.resetsAt, limited.kind);
      pauseChat({
        agentId: agent.id,
        thread: thread ?? null,
        label: `${agent.name} chat${thread ? ` (${threadLabel(thread)})` : ""}`,
        sessionId: convo.sessionId,
        text: request,
        limit: limitName(limited.kind),
        resumeAt,
      });
      const msg = `⏸ Paused: your Claude ${limitName(limited.kind)} limit was reached. ${agent.name} will pick this up where it stopped at ${formatResume(resumeAt)}. Work done so far is kept.`;
      convo.items.push({ id: randomUUID(), kind: "notice", level: "warn", text: msg, at: Date.now() });
      yield { type: "notice", level: "warn", text: msg };
    } else {
      // Sign-in alerts: the agent flags a site that needs Jack to sign in.
      const turnItems = convo.items.slice(turnStart);
      const said = turnItems.map((i) => (i.kind === "assistant" ? i.text : "")).join("\n");
      const usedChrome = turnItems.some((i) => i.kind === "tool" && i.name.startsWith("mcp__claude-in-chrome"));
      checkReply(agent.id, said, null, usedChrome);
      if (findLoginMarkers(said).length) {
        for (const i of turnItems) if (i.kind === "assistant") i.text = stripLoginMarkers(i.text);
        const sites = findLoginMarkers(said).map((m) => m.site).join(", ");
        const msg = `🔐 ${agent.name} needs you to sign in to ${sites} in Chrome. Sign in there, then ask again.`;
        convo.items.push({ id: randomUUID(), kind: "notice", level: "warn", text: msg, at: Date.now() });
        yield { type: "notice", level: "warn", text: msg };
      }
      log("ok", `${agent.name} finished`, agent.id);
    }
  } catch (err) {
    const message = apiErrorText(err) ?? (err instanceof Error ? err.message : "Something went wrong.");
    convo.items.push({ id: randomUUID(), kind: "notice", level: "error", text: message, at: Date.now() });
    log("error", `${agent.name}: ${message}`, agent.id);
    yield { type: "notice", level: "error", text: message };
  } finally {
    for (const item of tools.values()) if (item.status === "running") item.status = "error";
    convo.lastActive = Date.now();
    saveConversation(agent.id, convo, thread);
    release(key);
  }
  yield { type: "done" };
}

/** Extra instructions for a chat thread (each class has its own coaching chat). */
/** Per-chat model choices, e.g. Pitch Thinker brainstorms on Sonnet and develops on Opus. */
/**
 * Numbers that change every turn (like today's macros) ride along with the
 * message instead of the system prompt, so the conversation's prompt cache
 * survives between turns and each reply costs less.
 */
function withLiveContext(agentId: string, text: string): string {
  if (agentId === HEALTH_AGENT) return `[Health log right now]\n${healthSnapshot()}\n\n[Jack's message]\n${text}`;
  return text;
}

function chatOverrides(agentId: string, thread?: string | null): { model?: string } {
  const agent = getAgent(agentId);
  if (agentId === "office-thinker") return { model: pitchModel(thread) };
  // Logging meals and answering nutrition questions doesn't need Opus.
  if (agentId === HEALTH_AGENT) return { model: "sonnet" };
  // Building a catalyst engine into the model is careful spreadsheet work.
  if (agentId === "office-model" && thread?.startsWith("c-")) return { model: "opus" };
  return agent?.model ? { model: agent.model } : {};
}

function threadContext(agentId: string, thread?: string | null): string | undefined {
  if (agentId === HEALTH_AGENT) return healthRules();
  if (agentId === "office-thinker") {
    return thread ? (pitchCompanyContext(thread) ?? pitchStartContext()) : pitchStartContext();
  }
  if (agentId === "school-network") {
    return thread ? (personContext(thread) ?? networkingContext()) : networkingContext();
  }
  if (agentId === "school-email") {
    return thread ? (draftContext(thread) ?? COMPOSE_CONTEXT) : COMPOSE_CONTEXT;
  }
  if (agentId === "office-model") {
    return thread ? (catalystContext(thread) ?? modelCompanyContext(thread) ?? modelStartContext()) : modelStartContext();
  }
  if (agentId === "office-ticker") {
    return thread ? (companyContext(thread) ?? tickerStartContext()) : tickerStartContext();
  }
  if (!thread) return undefined;
  if (agentId === "school-assignments") {
    return coachContext(thread) ?? "This is a coaching chat for one of the user's classes. Check canvas.json in your folder for its details.";
  }
  return undefined;
}

function threadLabel(thread: string): string {
  return thread.length > 12 ? `${thread.slice(0, 12)}…` : thread;
}

/** Runs a one-off prompt (used by automations). Returns the final text. */
export async function runOnce(
  agentId: string,
  prompt: string,
  label: string,
  options: {
    engine?: "plan";
    model?: string;
    effort?: AgentConfig["effort"];
    chrome?: boolean;
    slot?: string;
    /** Continue this paused session instead of starting over (after a restart). */
    resumeSessionId?: string;
    /** The automation this run belongs to, so it can resume after a restart. */
    automationId?: string;
  } = {},
): Promise<{ ok: boolean; text: string }> {
  const agent = getAgent(agentId);
  if (!agent) return { ok: false, text: "Unknown agent." };
  // A slot (e.g. "brief") lets a background job run alongside the agent's chats.
  const key = workKey(agent.id, options.slot);
  if (!claim(key)) return { ok: false, text: `${agent.name} was busy, so this run was skipped.` };

  const useApi = options.engine !== "plan" && automationEngine() === "api";
  log("info", `${label} started (${agent.name} · ${useApi ? "API credit" : "Claude plan"})`, agent.id);
  let text = "";
  let usedChrome = false;
  try {
    if (useApi && !process.env.ANTHROPIC_API_KEY) throw new Error('AUTOMATION_ENGINE is "api" but ANTHROPIC_API_KEY is missing from .env.local.');
    const history = [{ role: "user" as const, content: prompt }];
    // A usage limit pauses the run: it waits for the reset, then continues
    // the same Claude Code session, so finished steps aren't redone.
    let sessionId = options.resumeSessionId ?? randomUUID();
    let resume = Boolean(options.resumeSessionId);
    while (true) {
      let limited: { resetsAt: number | null; kind: string | null } | null = null;
      let lost = false;
      const until = useApi ? null : planLimitUntil();
      if (until) limited = { resetsAt: until, kind: null };
      else {
        const runPrompt = resume ? continuePrompt(prompt, false) : prompt;
        const events = useApi ? runWithApi(agent, history) : engine(agent, runPrompt, { id: sessionId, resume }, history, undefined, undefined, {
              model: options.model,
              effort: options.effort,
              chrome: options.chrome,
            });
        const started = resume;
        resume = true; // the session exists from here on
        for await (const ev of events) {
          if (ev.type === "text") text += ev.text;
          else if (ev.type === "rollback") text = text.slice(0, Math.max(0, text.length - ev.chars));
          else if (ev.type === "tool") {
            if (ev.name.startsWith("mcp__claude-in-chrome")) usedChrome = true;
            log("tool", `${agent.name} ▸ ${prettyToolName(ev.name)}: ${describeInput(ev.input)}`, agent.id);
          }
          else if (ev.type === "denied") log("warn", `${agent.name}: blocked ${ev.tools.map(prettyToolName).join(", ")}`, agent.id);
          else if (ev.type === "limit") {
            limited = { resetsAt: ev.resetsAt, kind: ev.kind };
            break;
          } else if (ev.type === "error") {
            if (started && ev.message.startsWith(SESSION_LOST)) {
              lost = true;
              break;
            }
            throw new Error(ev.message);
          }
        }
      }
      if (lost) {
        // The paused session is gone; start the task fresh as a last resort.
        sessionId = randomUUID();
        resume = false;
        continue;
      }
      if (!limited) break;
      const resumeAt = notePlanLimit(limited.resetsAt, limited.kind);
      release(key);
      const how = await waitForReset({
        agentId: agent.id,
        thread: null,
        label,
        sessionId: resume ? sessionId : null,
        text: prompt,
        automationId: options.automationId,
        limit: limitName(limited.kind),
        resumeAt,
      });
      if (how === "cancel") return { ok: false, text: "Cancelled while paused for the Claude usage limit." };
      while (!claim(key)) await new Promise((r) => setTimeout(r, 30_000));
      log("info", `${label} resumed after the usage limit`, agent.id);
    }
    checkReply(agent.id, text, label, usedChrome);
    log("ok", `${label} finished`, agent.id);
    recordActivity(agent.id, `${label} finished`);
    return { ok: true, text: stripLoginMarkers(text.trim()) || "(No output.)" };
  } catch (err) {
    const message = apiErrorText(err) ?? (err instanceof Error ? err.message : "Something went wrong.");
    log("error", `${label} failed: ${message}`, agent.id);
    return { ok: false, text: message };
  } finally {
    release(key);
  }
}

// Paused chats continue in the background once the limit resets.
setChatResumer(async (task) => {
  try {
    for await (const ev of chatTurn(task.agentId, "", undefined, task.thread, { resumed: task })) void ev;
  } catch (err) {
    if (err instanceof AgentBusyError) {
      // The thread is in use right now; try again in a minute.
      pauseChat({ ...task, resumeAt: Date.now() + 60_000 });
    } else log("error", `Couldn't resume ${task.label}: ${err instanceof Error ? err.message : err}`, task.agentId);
  }
});

/** Forgets an agent's conversation so the next message starts fresh. */
export function resetConversation(agentId: string, thread?: string | null): void {
  saveConversation(agentId, { sessionId: null, items: [], lastActive: Date.now() }, thread);
  log("info", `${getAgent(agentId)?.name ?? agentId}: new session`, agentId);
}

function clip(s: string): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > 60 ? `${one.slice(0, 57)}…` : one;
}
