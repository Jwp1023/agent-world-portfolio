import { getAgent } from "@/lib/agents/registry";
import { AgentBusyError, chatTurn } from "@/lib/server/runner";
import { isValidThread } from "@/lib/server/store";
import { MAX_FILES, resolveUpload, type Attachment } from "@/lib/server/uploads";

export const maxDuration = 800;

/** Sends a message to an agent. Streams back events, one JSON object per line. */
export async function POST(request: Request, { params }: RouteContext<"/api/agents/[id]/chat">) {
  const { id } = await params;
  const agent = getAgent(id);
  if (!agent) return Response.json({ error: "Unknown agent." }, { status: 404 });

  let message = "";
  let thread: string | null = null;
  let files: Attachment[] = [];
  try {
    const body = await request.json();
    message = typeof body.message === "string" ? body.message.trim() : "";
    thread = typeof body.thread === "string" && body.thread ? body.thread : null;
    const raw: unknown[] = Array.isArray(body.files) ? body.files.slice(0, MAX_FILES) : [];
    files = raw.map((p) => resolveUpload(agent.id, p)).filter((f): f is Attachment => f !== null);
    if (files.length !== raw.length) return Response.json({ error: "An attached file wasn't found. Attach it again." }, { status: 400 });
  } catch {
    /* handled below */
  }
  if (!message && files.length) message = files.length === 1 ? "Take a look at this file." : "Take a look at these files.";
  if (!message) return Response.json({ error: "Message is empty." }, { status: 400 });
  if (thread && !isValidThread(thread)) return Response.json({ error: "Invalid thread." }, { status: 400 });

  const turn = chatTurn(agent.id, message, request.signal, thread, { files });
  // Start the turn now so "busy" errors become a proper HTTP error.
  let first: IteratorResult<unknown>;
  try {
    first = await turn.next();
  } catch (err) {
    const status = err instanceof AgentBusyError ? 409 : 500;
    return Response.json({ error: err instanceof Error ? err.message : "Failed to start." }, { status });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (value: unknown) => controller.enqueue(encoder.encode(JSON.stringify(value) + "\n"));
      try {
        if (!first.done) send(first.value);
        for await (const ev of turn) send(ev);
      } catch (err) {
        send({ type: "notice", level: "error", text: err instanceof Error ? err.message : "Something went wrong." });
        send({ type: "done" });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
