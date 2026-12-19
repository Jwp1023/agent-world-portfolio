import { connection } from "next/server";
import { headlinesState, refreshHeadlines } from "@/lib/server/headlines";

/** The headline feed for the side tab. */
export async function GET() {
  await connection();
  return Response.json(headlinesState());
}

/** Refresh now (at most once every 5 minutes). */
export async function POST() {
  const s = headlinesState();
  if (s.running) return Response.json({ ok: true, running: true });
  if (s.lastRun && Date.now() - s.lastRun < 5 * 60_000) return Response.json({ error: "Refreshed in the last 5 minutes." }, { status: 429 });
  void refreshHeadlines().catch(() => {});
  return Response.json({ ok: true, running: true });
}
