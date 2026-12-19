import { answerHook, keyMatches } from "@/lib/server/approvals";

/**
 * Called by Claude Code (an agent's own run) when the agent wants to do
 * something that needs Jack's OK. Holds the request open until he decides.
 */
export async function POST(request: Request) {
  if (!keyMatches(request.headers.get("x-agent-world-key"))) {
    return Response.json({ error: "Not allowed" }, { status: 403 });
  }
  const agent = new URL(request.url).searchParams.get("agent") ?? "unknown";
  let input: Record<string, unknown>;
  try {
    input = await request.json();
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  return Response.json(await answerHook(agent, input, request.signal));
}
