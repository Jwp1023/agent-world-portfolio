/** The three areas agents are grouped into on the HUD. */
export type AreaId = "school" | "office" | "home";

export interface Area {
  id: AreaId;
  name: string;
  /** Accent color for this area's nodes. */
  color: string;
}

/**
 * One agent. Each agent is a full Claude Code session on your Mac with its
 * own folder (~/AgentWorld/<id>) and its own ongoing conversation.
 *
 * To add an agent, add one of these to `registry.ts`.
 */
export interface AgentConfig {
  id: string;
  name: string;
  area: AreaId;
  /** Short code shown on the HUD node, e.g. "MKT". */
  code: string;
  /** One-line description. */
  role: string;
  /** Extra instructions added on top of Claude Code's own. */
  instructions: string;
  /**
   * Model for this agent's chats, e.g. "sonnet" (lighter on the Claude plan).
   * Unset uses Claude Code's default (AGENT_MODEL, else your account's default).
   */
  model?: string;
  /** How hard Claude thinks. Defaults to "medium". */
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  /** Give this agent Claude in Chrome (needs the Chrome extension). */
  chrome?: boolean;
  /** Example prompts shown as quick-start buttons. */
  starters?: string[];
  /**
   * Extra tools this agent alone may use in standard access, e.g. running
   * Python in its own folder. Other agents don't get these.
   */
  allowedTools?: string[];
  /** A full-page workspace that opens instead of the console, e.g. "/assignments". */
  workspace?: string;
}

/** A job an agent runs by itself on a schedule. */
export interface AutomationConfig {
  id: string;
  name: string;
  agentId: string;
  /** Local times in 24-hour "HH:MM" format. */
  times: string[];
  /** IANA time zone, e.g. "America/Indianapolis". */
  timezone: string;
  days: "daily" | "weekdays";
  /** What the agent is asked to do each run. */
  prompt: string;
  /** Starts paused until turned on in the HUD. */
  startPaused?: boolean;
  /**
   * "plan" always runs on your Claude plan through Claude Code, even when an
   * API key is set. Needed for jobs that use Chrome, which the API can't.
   */
  engine?: "plan";
  /** Model for this job, e.g. a lighter one for routine work to save plan usage. */
  model?: string;
  /** How hard Claude thinks on this job. Defaults to the agent's setting. */
  effort?: AgentConfig["effort"];
}
