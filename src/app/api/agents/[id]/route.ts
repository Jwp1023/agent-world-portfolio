import { connection } from "next/server";
import { getAgent } from "@/lib/agents/registry";
import { isKeyBusy, workKey } from "@/lib/server/bus";
import { resetConversation } from "@/lib/server/runner";
import { isValidThread, loadConversation } from "@/lib/server/store";

/** Reads ?thread= (a class's own chat), or null for the agent's main chat. */
function threadOf(request: Request): string | null | undefined {
  const thread = new URL(request.url).searchParams.get("thread");
  if (!thread) return null;
  return isValidThread(thread) ? thread : undefined;
}

/** An agent's saved conversation. */
export async function GET(request: Request, { params }: RouteContext<"/api/agents/[id]">) {
  await connection();
  const { id } = await params;
  if (!getAgent(id)) return Response.json({ error: "Unknown agent." }, { status: 404 });
  const thread = threadOf(request);
  if (thread === undefined) return Response.json({ error: "Invalid thread." }, { status: 400 });
  const convo = loadConversation(id, thread);
  return Response.json({ items: convo.items, busy: isKeyBusy(workKey(id, thread)) });
}

/** Starts a fresh session for an agent (or one of its threads). */
export async function DELETE(request: Request, { params }: RouteContext<"/api/agents/[id]">) {
  const { id } = await params;
  if (!getAgent(id)) return Response.json({ error: "Unknown agent." }, { status: 404 });
  const thread = threadOf(request);
  if (thread === undefined) return Response.json({ error: "Invalid thread." }, { status: 400 });
  if (isKeyBusy(workKey(id, thread))) return Response.json({ error: "Agent is busy." }, { status: 409 });
  resetConversation(id, thread);
  return Response.json({ ok: true });
}
