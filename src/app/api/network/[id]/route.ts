import { STAGES, type Stage } from "@/lib/network/types";
import { enqueueResearch, getContact, removeContact, setNotes, setStage } from "@/lib/server/network";

const STAGE_IDS = new Set<string>(STAGES.map((s) => s.id));

/** { stage } or { notes } updates a person; { action: "research" } researches them again. */
export async function POST(request: Request, { params }: RouteContext<"/api/network/[id]">) {
  const { id } = await params;
  if (!getContact(id)) return Response.json({ error: "Unknown person." }, { status: 404 });
  const body = await request.json().catch(() => ({}));
  if (body.action === "research") {
    enqueueResearch(id);
  } else if (typeof body.stage === "string" && STAGE_IDS.has(body.stage)) {
    setStage(id, body.stage as Stage);
  } else if (typeof body.notes === "string") {
    setNotes(id, body.notes.slice(0, 20_000));
  } else {
    return Response.json({ error: "Nothing to update." }, { status: 400 });
  }
  return Response.json({ ok: true });
}

/** Removes a person from the list. */
export async function DELETE(_request: Request, { params }: RouteContext<"/api/network/[id]">) {
  const { id } = await params;
  if (!removeContact(id)) return Response.json({ error: "Unknown person." }, { status: 404 });
  return Response.json({ ok: true });
}
