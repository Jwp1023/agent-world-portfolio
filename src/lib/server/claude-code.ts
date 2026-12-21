import { spawn } from "node:child_process";
import fs from "node:fs";
import { createInterface } from "node:readline";
import type { AgentConfig } from "../agents/types";
import path from "node:path";
import { agentDir, systemDir } from "./paths";
import { ensureHive, hiveDir, hivePrompt } from "./hive";
import { LOGIN_RULE } from "./alerts";
import { approvalsOn, hookSettings, privacyGuardOn, secHelperBase } from "./approvals";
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
  /** "chat" compacts long conversations sooner than one-off background jobs. */
  kind?: "chat" | "job";
  /** macOS-protected folders Jack's message named, open for this run (privacy-check.ts foldersNamed). */
  openFolders?: string[];
}

/**
 * Opus 5.5 and Sonnet 5.5 have 1M-token windows, so Claude Code only
 * compacts a conversation near 400K tokens. Every turn re-reads the whole
 * conversation, so a long chat ends up paying for 100K+ tokens on a one-line
 * reply. Compacting sooner keeps each turn small. Change with
 * AGENT_COMPACT_CHAT / AGENT_COMPACT_JOB (token counts, 100000 minimum).
 */
function compactWindow(kind: "chat" | "job"): string {
  const v = Number(kind === "chat" ? process.env.AGENT_COMPACT_CHAT : process.env.AGENT_COMPACT_JOB);
  return String(Number.isFinite(v) && v >= 100_000 ? Math.round(v) : kind === "chat" ? 120_000 : 200_000);
}

/**
 * Built-in tools no agent needs. Each tool's description is sent on every
 * turn, and a sub-agent starts its own context from scratch, so a single
 * sub-agent can cost as much as the whole reply. AGENT_SUBAGENTS=on brings
 * sub-agents back.
 */
function disallowedTools(): string[] {
  const off = ["NotebookEdit"];
  if (process.env.AGENT_SUBAGENTS?.trim().toLowerCase() !== "on") off.push("Agent", "Task");
  return off;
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
    "--disallowedTools", disallowedTools().join(","),
    // The shared memory folder every agent can read and edit.
    "--add-dir", hiveDir(),
  ];
  // Ask-first approvals, like a regular chat's Allow/Deny prompts, and the
  // guard that keeps agents out of folders macOS asks Jack about.
  const settings = hookSettings(agent.id, {
    approvals: accessMode() !== "full" && approvalsOn(),
    privacy: privacyGuardOn(),
    open: opts.openFolders,
  });
  if (settings) args.push("--settings", settings);
  if (useChrome) args.push("--chrome");
  if (model) args.push("--model", model);

  // Remove any API key so Claude Code signs in with your Claude plan.
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  // Token savers (an explicit value in .env.local wins):
  // - the hive is the agents' memory, so Claude Code's own auto memory would
  //   be a second copy loaded into every prompt;
  // - agent folders aren't git repos, so the commit/PR instructions are dead weight.
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY ??= "1";
  env.CLAUDE_CODE_DISABLE_GIT_INSTRUCTIONS ??= "1";
  env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = compactWindow(opts.kind ?? "job");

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
        recordUsage(agent.id, model ?? "default", sessionId, msg);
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
function recordUsage(agentId: string, model: string, sessionId: string, msg: Record<string, unknown>): void {
  const u = (msg.usage ?? {}) as Record<string, number>;
  const file = path.join(systemDir(), "usage.jsonl");
  // Claude Code reports the session's cost so far, so a resumed chat would
  // count every earlier turn again. Log only what this run added.
  const total = Number(msg.total_cost_usd ?? 0);
  const before = lastSessionTotal(file, sessionId);
  const row = {
    at: new Date().toISOString(),
    agentId,
    model,
    session: sessionId,
    turns: Number(msg.num_turns ?? 0),
    minutes: Math.round(Number(msg.duration_ms ?? 0) / 600) / 100,
    input: u.input_tokens ?? 0,
    cacheRead: u.cache_read_input_tokens ?? 0,
    cacheWrite: u.cache_creation_input_tokens ?? 0,
    output: u.output_tokens ?? 0,
    apiUsd: Math.round(Math.max(0, before !== null && total >= before ? total - before : total) * 100) / 100,
    sessionUsd: Math.round(total * 100) / 100,
  };
  try {
    fs.appendFileSync(/*turbopackIgnore: true*/ file, `${JSON.stringify(row)}\n`);
  } catch {
    /* not important enough to fail a run */
  }
}

/** The session's running cost at its last logged run, or null if it has none. */
function lastSessionTotal(file: string, sessionId: string): number | null {
  try {
    const lines = fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8").trim().split("\n");
    for (let i = lines.length - 1; i >= 0 && i >= lines.length - 2000; i--) {
      if (!lines[i].includes(sessionId)) continue;
      const v = Number((JSON.parse(lines[i]) as { sessionUsd?: number }).sessionUsd);
      return Number.isFinite(v) ? v : null;
    }
  } catch {
    /* no log yet */
  }
  return null;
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
  return `${base} Shell commands, Python and file changes run without asking, anywhere in ~/AgentWorld and temp. The only things that pause for Jack's Allow/Deny (which can take minutes) are putting something new onto his Mac: installing software (brew, pip, npm, npx, sudo…), git clone and similar, downloads saved outside ~/AgentWorld or temp, downloads of programs or archives (.dmg, .pkg, .zip, .sh…), and piping a download into a shell. Downloading data (JSON, HTML, PDFs, sheets) into your folder, the hive or temp is fine. Avoid the ask cases unless truly needed, and if he denies one, don't retry another way. ${sec}`;
}

/** Keeps agents from setting off macOS's own access pop-ups (privacy-check.ts enforces it). */
const PRIVACY_NOTE =
  "Stay out of the rest of the Mac: never list, search or open the home folder (~), Desktop, Documents, Downloads, Music, Pictures/Photos, Movies, iCloud Drive/OneDrive, ~/Library or /Volumes, and never run find/grep -r/ls -R/du/mdfind over ~ or /. Each touch makes macOS pop up an access prompt for Jack, so Agent World blocks them. Everything you need is in ~/AgentWorld: your folder (files Jack attaches land in uploads/), the hive, and other agents' folders (e.g. ~/AgentWorld/office-model for models). If a file Jack mentions isn't there, ask him to attach it with 📎 instead of hunting for it. Only when Jack names one of those folders himself (\"the PDF in my Downloads\") is it open for that turn.";

/** How agents put charts and visuals in a reply. The chat renders these itself (src/components/chat/RichMarkdown.tsx). */
const VISUALS_NOTE = [
  "Visuals: when a chart or diagram makes a point clearer than text or a table (a price history, a comparison, a trend, a mix), include one, the way a Claude chat does. Don't add one just to decorate.",
  'Chart (preferred, cheapest): a fenced ```chart block holding JSON: {"type":"line|area|bar|hbar|stacked|pie|donut|scatter","title":"…","subtitle":"…","x":["Q1 25","Q2 25"],"series":[{"name":"Revenue","data":[1.2,1.4]}],"format":"number|percent|currency|compact|multiple","yLabel":"…","source":"…"}. Up to 8 series, one y-axis (two measures of different scale = two charts). Scatter data is [[x,y],…] (optional "xFormat"). Keep it to ~60 points or fewer; sample longer histories.',
  "Diagram: a fenced ```svg block with a complete inline <svg> (flows, org charts, timelines). Interactive or custom visual: a fenced ```html block, shown in a sandbox that allows scripts from cdn.jsdelivr.net / unpkg.com / cdnjs.cloudflare.com but no network calls, so embed the data. An image file you made (e.g. matplotlib PNG) shows inline as ![caption](path/relative/to/your/folder.png).",
].join(" ");

function systemPrompt(agent: AgentConfig, extra?: string, chrome = false): string {
  return [
    `You are "${agent.name}", one of the agents in Agent World, a personal command center that runs on the user's Mac.`,
    `Your role: ${agent.role}`,
    agent.instructions,
    "Your working folder is the current directory; keep any files you create there.",
    "Replies are shown in a chat panel: lead with the answer, keep it scannable, and use simple Markdown.",
    VISUALS_NOTE,
    "If a tool you need is blocked, say which one and that the user can allow it in Agent World's settings.",
    privacyGuardOn() ? PRIVACY_NOTE : "",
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
