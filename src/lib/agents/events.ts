/** Shapes shared by the server and the HUD. */

/** One line in an agent's conversation, as shown in the console. */
export type ChatItem =
  | { id: string; kind: "user"; text: string; at: number; files?: { name: string; path: string; size: number }[] }
  | { id: string; kind: "assistant"; text: string; at: number }
  | {
      id: string;
      kind: "tool";
      name: string;
      detail: string;
      status: "running" | "done" | "error";
      at: number;
    }
  | { id: string; kind: "notice"; text: string; level: "warn" | "error"; at: number };

/** Streamed to the browser while an agent works (one JSON object per line). */
export type StreamEvent =
  | { type: "started" }
  | { type: "text"; text: string }
  /** Take back the last `chars` characters of the reply (a cut-off attempt that is being re-sent). */
  | { type: "rollback"; chars: number }
  | { type: "tool"; id: string; name: string; detail: string }
  | { type: "tool_done"; id: string; ok: boolean }
  | { type: "notice"; level: "warn" | "error"; text: string }
  | { type: "done" };

/** One line in the HUD's live system log. */
export interface LogEvent {
  id: string;
  at: number;
  level: "info" | "tool" | "ok" | "warn" | "error";
  agentId?: string;
  text: string;
}

export interface FeedItem {
  id: string;
  automationId: string;
  agentId: string;
  title: string;
  text: string;
  ok: boolean;
  at: number;
}

export interface AutomationStatus {
  id: string;
  name: string;
  agentId: string;
  schedule: string;
  paused: boolean;
  running: boolean;
  nextRun: number | null;
  lastRun: number | null;
}

export interface HudState {
  agents: { id: string; busy: boolean; lastActive: number | null; messages: number }[];
  automations: AutomationStatus[];
  feed: FeedItem[];
  log: LogEvent[];
  access: string;
  backend: string;
  automationEngine: string;
  startedAt: number;
}

/** Turns a tool name like "mcp__claude-in-chrome__navigate" into "Chrome · navigate". */
export function prettyToolName(name: string): string {
  if (!name.startsWith("mcp__")) return name;
  const [, server, ...rest] = name.split("__");
  const label = server === "claude-in-chrome" ? "Chrome" : server;
  return `${label} · ${rest.join("__")}`;
}
