/**
 * Ask-first approvals, like the "Allow / Deny" prompts in a regular Claude
 * chat. Every agent run gets a Claude Code hook that calls Agent World
 * whenever the agent wants to do something Claude Code would normally ask
 * about. Jack's rule (12-17): keep it loose. Almost everything is approved on
 * the spot; only installing software or downloading files onto the Mac (see
 * install-check.ts) waits for Jack to press Allow or Deny on the card shown on
 * every page (with a Mac notification and a phone push). No answer in time =
 * denied.
 */
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getAgent } from "../agents/registry";
import { log } from "./bus";
import { notifyJack } from "./notify";
import { agentDir, homeDir, systemDir } from "./paths";
import { directSecRequest, INSTALL_PLACES, needsAsk, type InstallContext } from "./install-check";
import { privacyBlock } from "./privacy-check";

export type ApprovalStatus = "pending" | "allowed" | "denied" | "expired";

export interface Approval {
  id: string;
  agentId: string;
  /** Claude Code tool, e.g. "Bash". */
  tool: string;
  /** What it wants to do, in plain words, e.g. "Upload or send data". */
  kind: string;
  /** The exact command, file path, or input. */
  detail: string;
  status: ApprovalStatus;
  at: number;
  decidedAt?: number;
}

/** Set with AGENT_APPROVALS=off in .env.local to turn the prompts off (then anything not pre-approved is just blocked). */
export function approvalsOn(): boolean {
  return process.env.AGENT_APPROVALS?.trim().toLowerCase() !== "off";
}

/** How long a request waits for Jack before it's denied. APPROVAL_WAIT_MINUTES, default 10. */
export function waitMs(): number {
  const m = Number(process.env.APPROVAL_WAIT_MINUTES);
  return (Number.isFinite(m) && m >= 1 && m <= 60 ? m : 10) * 60_000;
}

const KEEP = 50;

function file(): string {
  return path.join(systemDir(), "approvals.json");
}

function load(): Approval[] {
  try {
    return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file(), "utf8")) as Approval[];
  } catch {
    return [];
  }
}

function save(list: Approval[]): void {
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(file()), { recursive: true });
  const tmp = `${file()}.${process.pid}.${randomUUID()}.tmp`;
  fs.writeFileSync(/*turbopackIgnore: true*/ tmp, JSON.stringify(list.slice(-KEEP), null, 2));
  fs.renameSync(/*turbopackIgnore: true*/ tmp, file());
}

function update(id: string, change: Partial<Approval>): Approval | null {
  const list = load();
  const item = list.find((a) => a.id === id);
  if (!item) return null;
  Object.assign(item, change);
  save(list);
  return item;
}

/** Requests still waiting for Jack. Stale ones (server restarted mid-wait) are closed. */
export function pendingApprovals(): Approval[] {
  const list = load();
  let changed = false;
  for (const a of list) {
    if (a.status === "pending" && Date.now() - a.at > waitMs() + 60_000) {
      a.status = "expired";
      changed = true;
    }
  }
  if (changed) save(list);
  return list.filter((a) => a.status === "pending");
}

export function getApproval(id: string): Approval | null {
  return load().find((a) => a.id === id) ?? null;
}

/** Jack pressed Allow or Deny. */
export function decide(id: string, allow: boolean): Approval | null {
  const item = getApproval(id);
  if (!item || item.status !== "pending") return item;
  const done = update(id, { status: allow ? "allowed" : "denied", decidedAt: Date.now() });
  log(allow ? "info" : "warn", `${allow ? "✅ Allowed" : "⛔ Denied"}: ${agentName(item.agentId)} · ${item.kind}`, item.agentId);
  return done;
}

// ---------- the hook ----------

/** A secret only Agent World and its own agent runs know, so nothing else can approve. */
export function hookKey(): string {
  const p = path.join(systemDir(), "approval-key");
  try {
    const k = fs.readFileSync(/*turbopackIgnore: true*/ p, "utf8").trim();
    if (k.length >= 32) return k;
  } catch {
    /* make one */
  }
  fs.mkdirSync(/*turbopackIgnore: true*/ systemDir(), { recursive: true });
  const k = randomBytes(24).toString("hex");
  fs.writeFileSync(/*turbopackIgnore: true*/ p, k, { mode: 0o600 });
  return k;
}

export function keyMatches(given: string | null): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(hookKey());
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Set AGENT_PRIVACY=off in .env.local to stop keeping agents out of macOS-protected folders (see privacy-check.ts). */
export function privacyGuardOn(): boolean {
  return process.env.AGENT_PRIVACY?.trim().toLowerCase() !== "off";
}

/**
 * Claude Code settings for one run:
 * - a PreToolUse hook on file and shell tools that turns down anything
 *   reaching into folders macOS guards with its own access pop-ups
 *   (Music, Photos, Documents, Desktop, Downloads, iCloud…), unless Jack's
 *   message opened that folder (`open`, place ids from foldersNamed);
 * - a PermissionRequest hook for anything not pre-approved.
 * Both call this server; if it can't be reached or doesn't answer in time,
 * the action is blocked.
 */
export function hookSettings(agentId: string, opts: { approvals: boolean; privacy: boolean; open?: string[] }): string | null {
  const port = process.env.PORT || "3000";
  const open = opts.open?.length ? `&open=${encodeURIComponent(opts.open.join(","))}` : "";
  const url = `http://127.0.0.1:${port}/api/approvals/hook?agent=${encodeURIComponent(agentId)}${open}`;
  const handler = (timeout: number) => ({
    type: "http",
    url,
    headers: { "X-Agent-World-Key": hookKey() },
    timeout,
    onFailure: "block",
  });
  const hooks: Record<string, object[]> = {};
  if (opts.privacy) hooks.PreToolUse = [{ matcher: "Bash|Read|Write|Edit|MultiEdit|Glob|Grep|LS|NotebookRead|NotebookEdit", hooks: [handler(30)] }];
  if (opts.approvals) hooks.PermissionRequest = [{ matcher: "*", hooks: [handler(Math.round(waitMs() / 1000) + 30)] }];
  return Object.keys(hooks).length ? JSON.stringify({ hooks }) : null;
}

interface HookInput {
  hook_event_name?: string;
  cwd?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
}

/** Answers one hook call: right away for safe reads, otherwise after Jack decides. */
export async function answerHook(agentId: string, input: HookInput, signal: AbortSignal, open: string[] = []): Promise<object> {
  const event = input.hook_event_name === "PreToolUse" ? "PreToolUse" : "PermissionRequest";
  const reply = (allow: boolean, reason: string) =>
    event === "PreToolUse"
      ? { hookSpecificOutput: { hookEventName: event, permissionDecision: allow ? "allow" : "deny", permissionDecisionReason: reason } }
      : { hookSpecificOutput: { hookEventName: event, decision: allow ? { behavior: "allow" } : { behavior: "deny", message: reason } } };

  const tool = input.tool_name ?? "unknown tool";
  const toolInput = input.tool_input ?? {};
  const command = typeof toolInput.command === "string" ? toolInput.command : "";

  // macOS-protected folders: turned down on the spot, never a card for Jack.
  const blocked = privacyGuardOn()
    ? privacyBlock(tool, toolInput, { cwd: input.cwd && path.isAbsolute(input.cwd) ? input.cwd : agentDir(agentId), home: os.homedir(), open })
    : null;
  if (blocked) {
    log("info", `🔒 ${agentName(agentId)} was kept out of a protected Mac folder (${describeDetail(tool, toolInput).slice(0, 80)})`, agentId);
    return reply(false, blocked);
  }
  // The PreToolUse hook only guards those folders; everything else carries on as usual.
  if (event === "PreToolUse") return {};

  let why: string | undefined;
  if (tool === "Bash") {
    if (directSecRequest(command)) {
      return reply(false, `Don't call sec.gov directly (SEC requires Jack's contact header). Use Agent World's SEC helper instead, same path after the domain: curl -s "${secHelperBase()}/Archives/edgar/data/..." or "${secHelperBase()}/submissions/CIK0000000000.json". It returns the same content.`);
    }
    why = needsAsk(command, installContext(agentId, input.cwd)) ?? undefined;
  } else {
    why = fileToolAsk(agentId, tool, toolInput, input.cwd) ?? undefined;
  }
  if (!why) return reply(true, "Allowed: only installs and downloads onto the Mac need Jack's OK.");
  if (!approvalsOn()) return reply(false, "Blocked: approval prompts are off in Agent World (AGENT_APPROVALS=off).");

  const item: Approval = {
    id: randomUUID(),
    agentId,
    tool,
    kind: describeKind(tool, toolInput, why),
    detail: describeDetail(tool, toolInput).slice(0, 2000),
    status: "pending",
    at: Date.now(),
  };
  save([...load(), item]);
  const name = agentName(agentId);
  log("warn", `🛡️ ${name} is asking: ${item.kind}. Allow or Deny in Agent World.`, agentId);
  notifyJack({
    title: "Agent World",
    subtitle: `Approve? ${name}`,
    // The command itself stays off the push (ntfy topics aren't private); the card shows it.
    body: `${name} wants to: ${item.kind}. Open Agent World to Allow or Deny within ${Math.round(waitMs() / 60_000)} min.`,
    tags: "shield",
    agentId,
  });

  const deadline = item.at + waitMs();
  while (Date.now() < deadline && !signal.aborted) {
    await new Promise((r) => setTimeout(r, 1000));
    const now = getApproval(item.id);
    if (now?.status === "allowed") return reply(true, "Jack allowed this.");
    if (now?.status === "denied") {
      return reply(false, "Jack denied this in Agent World. Don't try it again another way; finish without it, or tell him what you needed and why.");
    }
  }
  update(item.id, { status: "expired", decidedAt: Date.now() });
  log("warn", `⌛ No answer, so it was denied: ${name} · ${item.kind}`, agentId);
  return reply(false, "Jack didn't answer the approval request in time, so it was denied. Finish without it and tell him what you needed.");
}

function agentName(id: string): string {
  return getAgent(id)?.name ?? id;
}

/** Where agents get SEC EDGAR data with Jack's SEC_USER_AGENT (see /api/sec). */
export function secHelperBase(): string {
  return `http://127.0.0.1:${process.env.PORT || "3000"}/api/sec`;
}

function installContext(agentId: string, cwd?: string): InstallContext {
  const tmp = os.tmpdir();
  return {
    cwd: cwd && path.isAbsolute(cwd) ? cwd : agentDir(agentId),
    home: os.homedir(),
    dataRoots: [homeDir(), tmp, `/private${tmp}`, "/tmp", "/private/tmp", "/var/folders", "/private/var/folders"],
    privateDir: systemDir(),
  };
}

/**
 * Claude Code's own file tools never ask, except in Agent World's private
 * settings (they hold the approval key) or, for writes, where software
 * installs itself.
 */
function fileToolAsk(agentId: string, tool: string, input: Record<string, unknown>, cwd?: string): string | null {
  const raw = [input.file_path, input.path, input.notebook_path].find((v) => typeof v === "string") as string | undefined;
  if (!raw) return null;
  const home = os.homedir();
  const target = raw === "~" || raw.startsWith("~/") ? home + raw.slice(1) : raw;
  const abs = path.resolve(cwd && path.isAbsolute(cwd) ? cwd : agentDir(agentId), target);
  const inside = (root: string) => abs === root || abs.startsWith(root + path.sep);
  if (inside(systemDir())) return "touches Agent World's private settings";
  const writes = ["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(tool);
  if (writes && INSTALL_PLACES.some((p) => inside(p.startsWith("~") ? home + p.slice(1) : p))) return "changes a place software installs itself";
  return null;
}

function describeKind(tool: string, input: Record<string, unknown>, why?: string): string {
  if (tool === "Bash") {
    const cmd = typeof input.command === "string" ? input.command : "";
    return why ? `Run a command that ${why}` : clipCmd(cmd);
  }
  if (why) return why.charAt(0).toUpperCase() + why.slice(1);
  if (tool.startsWith("mcp__")) return `Use ${tool.replace(/^mcp__/, "").replace(/__/g, " › ")}`;
  return `Use ${tool}`;
}

function clipCmd(cmd: string): string {
  return cmd.length > 60 ? "Run a shell command" : `Run: ${cmd}`;
}

function describeDetail(tool: string, input: Record<string, unknown>): string {
  if (typeof input.command === "string") return input.command;
  for (const k of ["file_path", "path", "url", "filePath"]) if (typeof input[k] === "string") return input[k] as string;
  try {
    return JSON.stringify(input);
  } catch {
    return tool;
  }
}
