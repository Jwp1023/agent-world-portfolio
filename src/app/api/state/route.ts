import { connection } from "next/server";
import { AGENTS, AUTOMATIONS } from "@/lib/agents/registry";
import type { HudState } from "@/lib/agents/events";
import { isBusy, recentLog, startedAt } from "@/lib/server/bus";
import { accessMode } from "@/lib/server/claude-code";
import { automationEngine, backendSetting } from "@/lib/server/runner";
import { automationStatuses } from "@/lib/server/scheduler";
import { loadConversation, loadFeed } from "@/lib/server/store";
import { notePhoneHost } from "@/lib/server/updates";

/** Everything the HUD needs in one call. */
export async function GET(request: Request) {
  await connection();
  // Opened on the phone through Tailscale: remember the address so a push can open the right page.
  notePhoneHost(request.headers.get("x-forwarded-host") ?? request.headers.get("host"));
  const state: HudState = {
    agents: AGENTS.map((a) => {
      const convo = loadConversation(a.id);
      return { id: a.id, busy: isBusy(a.id), lastActive: convo.lastActive, messages: convo.items.length };
    }),
    automations: automationStatuses(),
    feed: loadFeed().slice(0, 30),
    log: recentLog(),
    access: accessMode(),
    backend: backendSetting(),
    // Jobs pinned to the plan (Chrome or usage savings) ignore the API key.
    automationEngine: AUTOMATIONS.every((a) => a.engine === "plan") ? "plan" : automationEngine(),
    startedAt: startedAt(),
  };
  return Response.json(state);
}
