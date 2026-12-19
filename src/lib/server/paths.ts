import os from "node:os";
import path from "node:path";

/**
 * Where Agent World keeps things on your Mac:
 *   ~/AgentWorld/<agent-id>/   each agent's working folder (files it creates)
 *   ~/AgentWorld/.system/      conversations, feed, and schedule state
 * Override the base folder with AGENT_WORLD_HOME.
 */
export function homeDir(): string {
  return process.env.AGENT_WORLD_HOME || path.join(os.homedir(), "AgentWorld");
}

export function agentDir(agentId: string): string {
  return path.join(homeDir(), agentId);
}

export function systemDir(): string {
  return path.join(homeDir(), ".system");
}
