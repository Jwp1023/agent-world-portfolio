import { getAutomation } from "@/lib/agents/registry";
import { runAutomation, setPaused } from "@/lib/server/scheduler";

/** { action: "run" | "pause" | "resume" } */
export async function POST(request: Request, { params }: RouteContext<"/api/automations/[id]">) {
  const { id } = await params;
  if (!getAutomation(id)) return Response.json({ error: "Unknown automation." }, { status: 404 });
  const { action } = await request.json().catch(() => ({ action: null }));
  if (action === "run") {
    void runAutomation(id);
  } else if (action === "pause" || action === "resume") {
    setPaused(id, action === "pause");
  } else {
    return Response.json({ error: "Unknown action." }, { status: 400 });
  }
  return Response.json({ ok: true });
}
