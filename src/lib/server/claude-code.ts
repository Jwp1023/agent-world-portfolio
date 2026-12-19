import { spawn } from "node:child_process";
import fs from "node:fs";
import { createInterface } from "node:readline";
import type { AgentConfig } from "../agents/types";
import path from "node:path";
import { agentDir, systemDir } from "./paths";
import { ensureHive, hiveDir, hivePrompt } from "./hive";
import { LOGIN_RULE } from "./alerts";
import { approvalsOn, hookSettings, secHelperBase } from "./approvals";
import { isUsageLimitText, parseResetTime } from "./usage-limit";

/**
 * Runs one turn of an agent as a full Claude Code session on this Mac
 * (`claude -p`). It uses your Claude plan, your connectors, and (with
 * --chrome) Claude in Chrome. Each agent works inside its own folder.
 */

export type EngineEvent =
  | { type: "text"; text: string }
  | { type: "tool"; id: string; name: string; input: unknown }
  | { type: "tool_done"; id: string; ok: boolean }
  | { type: "denied"; tools: string[] }
  | { type: "error"; message: string }
  /** A reply was cut off and Claude Code is asking again: drop the last `chars` of streamed text, it will be re-sent. */
  | { type: "rollback"; chars: number }
  /** The Claude plan's 5-hour or weekly usage limit was hit; resetsAt is when it resets, if known. */
  | { type: "limit"; resetsAt: number | null; kind: string | null; message: string };

export class ClaudeCodeNotFoundError extends Error {
  constructor() {
    super(
      "Claude Code isn't installed on this computer (or isn't on your PATH). Install it, run `claude` once to sign in, then restart Agent World.",
    );
  }
}

export type AccessMode = "standard" | "auto" | "full";

/** Set with AGENT_ACCESS in .env.local. Standard is the default. */
export function accessMode(): AccessMode {
  const v = process.env.AGENT_ACCESS?.trim().toLowerCase();
  return v === "auto" || v === "full" ? v : "standard";
}

/** Tools allowed without asking in standard mode. Add more with AGENT_ALLOWED_TOOLS. */
const STANDARD_TOOLS = ["WebSearch", "WebFetch", "mcp__claude-in-chrome"];

function permissionArgs(agent: AgentConfig): string[] {
  switch (accessMode()) {
    case "full":
      return ["--dangerously-skip-permissions"];
    case "auto":
      return ["--permission-mode", "auto", "--permission-prompts", "none"];
    default: {
      const extra = (process.env.AGENT_ALLOWED_TOOLS ?? "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      return [
        // Edits are allowed inside the agent's own folder only.
        "--permission-mode", "acceptEdits",
        // No terminal prompt: anything else goes to Jack's Allow/Deny card
        // through the approval hook (see approvals.ts), or is declined.
        "--permission-prompts", "none",
        "--allowedTools", [...STANDARD_TOOLS, ...(agent.allowedTools ?? []), ...extra].join(","),
      ];
    }
  }
}

export interface RunOptions {
  agent: AgentConfig;
  prompt: string;
  /** Continue this Claude Code session (or start one with this id). */
  sessionId: string;
  resume: boolean;
  signal?: AbortSignal;
  /** More instructions for this conversation, e.g. which class it's about. */
  extraPrompt?: string;
  /** Overrides for one run, e.g. a lighter model for a scheduled job. */
  model?: string;
  effort?: AgentConfig["effort"];
  /** false skips Claude in Chrome for this run even if the agent has it. */
  chrome?: boolean;
}

export async function* runClaudeCode(opts: RunOptions): AsyncGenerator<EngineEvent> {
  const { agent, prompt, sessionId, resume, signal, extraPrompt } = opts;
  const model = opts.model || process.env.AGENT_MODEL;
  const cwd = agentDir(agent.id);
  const useChrome = Boolean(agent.chrome && opts.chrome !== false && process.env.AGENT_CHROME !== "off");
  ensureHive();
  fs.mkdirSync(/*turbopackIgnore: true*/ cwd, { recursive: true });

  const args = [
    "-p",
    "--output-format", "stream-json",
    "--verbose",
    "--include-partial-messages",
    ...(resume ? ["--resume", sessionId] : ["--session-id", sessionId]),
    "--append-system-prompt", systemPrompt(agent, extraPrompt, useChrome),
    "--effort", opts.effort ?? agent.effort ?? "medium",
    ...permissionArgs(agent),
    // The shared memory folder every agent can read and edit.
    "--add-dir", hiveDir(),
  ];
  // Ask-first approvals, like a regular chat's Allow/Deny prompts.
  if (accessMode() !== "full" && approvalsOn()) args.push("--settings", hookSettings(agent.id));
  if (useChrome) args.push("--chrome");
  if (model) args.push("--model", model);

  // Remove any API key so Claude Code signs in with your Claude plan.
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;

  const command = process.env.CLAUDE_PATH || "claude";
  const child = spawn(/*turbopackIgnore: true*/ command, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });

  const onAbort = () => child.kill();
  signal?.addEventListener("abort", onAbort);

  let stderr = "";
  child.stderr.on("data", (chunk) => (stderr += chunk.toString()));
  const spawnError = new Promise<never>((_, reject) => {
    child.on("error", (err: NodeJS.ErrnoException) =>
      reject(err.code === "ENOENT" ? new ClaudeCodeNotFoundError() : err),
    );
  });
  spawnError.catch(() => {});
  const exited = new Promise<number | null>((resolve) => child.on("close", resolve));

  child.stdin.end(prompt);

  // Message ids whose text already arrived as streamed chunks.
  const streamed = new Set<string>();
  let currentMessageId = "";
  // Text streamed for the current message, and whether that message finished.
  // If the connection drops mid-reply, Claude Code retries the whole message
  // and streams it again, so the partial text must be taken back.
  let currentChars = 0;
  let currentDone = false;
  let sawOutput = false;
  let errorText: string | null = null;
  // Set when Claude Code reports that the plan's usage limit refused a request.
  let limit: { resetsAt: number | null; kind: string | null } | null = null;

  try {
    const iterator = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    while (true) {
      const next = await Promise.race([iterator.next(), spawnError]);
      if (next.done) break;
      const line = next.value.trim();
      if (!line.startsWith("{")) continue;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      // Skip the inner chatter of sub-agents; their tool use still shows.
      const nested = Boolean(msg.parent_tool_use_id);

      if (msg.type === "rate_limit_event") {
        const info = msg.rate_limit_info as { status?: string; resetsAt?: number; rateLimitType?: string } | undefined;
        if (info?.status === "rejected") {
          const at = typeof info.resetsAt === "number" ? (info.resetsAt < 1e12 ? info.resetsAt * 1000 : info.resetsAt) : null;
          limit = { resetsAt: at, kind: info.rateLimitType ?? null };
        }
        continue;
      }
      // Claude Code waits out a long 429 by itself. Stop instead and pause
      // the task, so it doesn't sit "busy" for hours and the HUD can say so.
      if (msg.type === "system" && msg.subtype === "api_retry") {
        if (currentChars && !currentDone) {
          yield { type: "rollback", chars: currentChars };
          currentChars = 0;
        }
        if (msg.error_status !== 429) continue;
        const delay = Number(msg.retry_delay_ms ?? 0);
        if (delay >= 120_000 || limit) {
          const resetsAt = limit?.resetsAt ?? Date.now() + delay;
          yield { type: "limit", resetsAt, kind: limit?.kind ?? null, message: "Usage limit reached" };
          return;
        }
        continue;
      }

      if (msg.type === "stream_event" && !nested) {
        const event = msg.event as {
          type?: string;
          message?: { id?: string };
          delta?: { type?: string; text?: string };
        };
        if (event?.type === "message_start") {
          currentMessageId = event.message?.id ?? "";
          currentChars = 0;
          currentDone = false;
        }
        if (event?.type === "message_delta" && (event as { delta?: { stop_reason?: string } }).delta?.stop_reason) currentDone = true;
        if (event?.type === "content_block_delta" && event.delta?.type === "text_delta" && event.delta.text) {
          streamed.add(currentMessageId);
          currentChars += event.delta.text.length;
          sawOutput = true;
          yield { type: "text", text: event.delta.text };
        }
      } else if (msg.type === "assistant") {
        const message = msg.message as { id?: string; content?: Block[] };
        if (msg.error) {
          errorText = textOf(message?.content) || String(msg.error);
          if (msg.error === "rate_limit" && !limit) limit = { resetsAt: parseResetTime(errorText), kind: kindFromText(errorText) };
          continue;
        }
        for (const block of message?.content ?? []) {
          if (block.type === "tool_use" && block.id && block.name) {
            sawOutput = true;
            yield { type: "tool", id: block.id, name: block.name, input: block.input };
          }
        }
        if (!nested && message?.id && !streamed.has(message.id)) {
          const text = textOf(message.content);
          if (text) {
            sawOutput = true;
            yield { type: "text", text };
          }
        }
      } else if (msg.type === "user") {
        const message = msg.message as { content?: Block[] | string };
        if (Array.isArray(message?.content)) {
          for (const block of message.content) {
            if (block.type === "tool_result" && block.tool_use_id) {
              yield { type: "tool_done", id: block.tool_use_id, ok: !block.is_error };
            }
          }
        }
      } else if (msg.type === "result") {
        recordUsage(agent.id, model ?? "default", msg);
        const denials = (msg.permission_denials as { tool_name?: string }[] | undefined) ?? [];
        const names = [...new Set(denials.map((d) => d.tool_name).filter(Boolean))] as string[];
        if (names.length) yield { type: "denied", tools: names };
        if (msg.is_error) errorText = typeof msg.result === "string" ? msg.result : errorText ?? "Claude Code reported an error.";
      }
    }

    const code = await Promise.race([exited, spawnError]);
    if (errorText && (limit || isUsageLimitText(errorText))) {
      yield { type: "limit", resetsAt: limit?.resetsAt ?? parseResetTime(errorText), kind: limit?.kind ?? kindFromText(errorText), message: errorText };
    } else if (errorText) yield { type: "error", message: friendly(errorText) };
    else if (code !== 0 && !sawOutput && !signal?.aborted) {
      yield { type: "error", message: `Claude Code stopped unexpectedly. ${stderr.trim().slice(0, 400)}` };
    }
  } finally {
    signal?.removeEventListener("abort", onAbort);
    if (child.exitCode === null) child.kill();
  }
}

/**
 * Saves what each run used to .system/usage.jsonl (turns, tokens, and the
 * API-price equivalent Claude Code reports), so the heavy jobs are easy to
 * spot. On the Claude plan nothing is billed; the dollar figure is a
 * yardstick for how much of the plan's limit a run took.
 */
function recordUsage(agentId: string, model: string, msg: Record<string, unknown>): void {
  const u = (msg.usage ?? {}) as Record<string, number>;
  const row = {
    at: new Date().toISOString(),
    agentId,
    model,
    turns: Number(msg.num_turns ?? 0),
    minutes: Math.round(Number(msg.duration_ms ?? 0) / 600) / 100,
    input: u.input_tokens ?? 0,
    cacheRead: u.cache_read_input_tokens ?? 0,
    cacheWrite: u.cache_creation_input_tokens ?? 0,
    output: u.output_tokens ?? 0,
    apiUsd: Math.round(Number(msg.total_cost_usd ?? 0) * 100) / 100,
  };
  try {
    fs.appendFileSync(/*turbopackIgnore: true*/ path.join(systemDir(), "usage.jsonl"), `${JSON.stringify(row)}\n`);
  } catch {
    /* not important enough to fail a run */
  }
}

function kindFromText(text: string): string | null {
  if (/week/i.test(text)) return "seven_day";
  if (/5-hour|five-hour|session/i.test(text)) return "five_hour";
  return null;
}

interface Block {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  is_error?: boolean;
}

function textOf(content?: Block[]): string {
  return (content ?? [])
    .filter((b) => b.type === "text" && b.text)
    .map((b) => b.text)
    .join("");
}

/** Tells agents up front which tools they have, so they don't try blocked ones (each try wastes a turn). */
function toolsNote(agent: AgentConfig): string {
  if (accessMode() !== "standard") return "";
  const extra = [...(agent.allowedTools ?? []), ...(process.env.AGENT_ALLOWED_TOOLS ?? "").split(",")].map((t) => t.trim());
  if (extra.some((t) => t === "Bash")) return "";
  const sec = `For SEC EDGAR, never call sec.gov directly: use Agent World's SEC helper with the same path, e.g. curl -s "${secHelperBase()}/Archives/edgar/data/<cik>/<accession>/index.json" or "${secHelperBase()}/submissions/CIK<10 digits>.json" (it adds Jack's SEC contact header and paces requests).`;
  const base = `Tools: you have open internet access: search the web (WebSearch) and read any page or API (WebFetch${agent.chrome ? ", Chrome" : ""}). You can read and write files in your folder and the shared hive folder (Read, Write, Edit).`;
  if (!approvalsOn()) return `${base} Shell commands are blocked, so use the tools above. ${sec.replace(/curl -s /g, "")}`;
  return `${base} Shell commands, Python and file changes run without asking, anywhere on the Mac. The only things that pause for Jack's Allow/Deny (which can take minutes) are putting something new onto his Mac: installing software (brew, pip, npm, npx, sudo…), git clone and similar, downloads saved outside ~/AgentWorld or temp, downloads of programs or archives (.dmg, .pkg, .zip, .sh…), and piping a download into a shell. Downloading data (JSON, HTML, PDFs, sheets) into your folder, the hive or temp is fine. Avoid the ask cases unless truly needed, and if he denies one, don't retry another way. ${sec}`;
}

function systemPrompt(agent: AgentConfig, extra?: string, chrome = false): string {
  return [
    `You are "${agent.name}", one of the agents in Agent World, a personal command center that runs on the user's Mac.`,
    `Your role: ${agent.role}`,
    agent.instructions,
    "Your working folder is the current directory; keep any files you create there.",
    "Replies are shown in a chat panel: lead with the answer, keep it scannable, and use simple Markdown.",
    "If a tool you need is blocked, say which one and that the user can allow it in Agent World's settings.",
    chrome ? LOGIN_RULE : "",
    toolsNote(agent),
    hivePrompt(agent.id),
    extra ?? "",
  ]
    .filter(Boolean)
    .join("\n");
}

function friendly(message: string): string {
  if (/not logged in|auth|sign in|log ?in/i.test(message)) {
    return `Claude Code isn't signed in. Open Terminal, run \`claude\`, and sign in with your Claude account. (${message})`;
  }
  if (/no conversation found|session.*not found/i.test(message)) {
    return "This agent's earlier session couldn't be found. Start a new session and try again.";
  }
  return message;
}

/** A short, readable summary of what a tool was asked to do. */
export function describeInput(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const o = input as Record<string, unknown>;
  for (const key of ["command", "url", "query", "file_path", "path", "pattern", "description", "prompt", "text"]) {
    if (typeof o[key] === "string" && o[key]) return clip(o[key] as string);
  }
  try {
    return clip(JSON.stringify(input));
  } catch {
    return "";
  }
}

function clip(s: string): string {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > 90 ? `${one.slice(0, 87)}…` : one;
}
