import { connection } from "next/server";
import type { AssignmentsState } from "@/lib/canvas/types";
import { loadFeed, loadSnapshot } from "@/lib/server/canvas";
import { automationStatuses } from "@/lib/server/scheduler";
import { loadFeed as loadHudFeed } from "@/lib/server/store";

/** Everything the Assignments workspace shows. Add ?refresh=1 to re-read the calendar feed now. */
export async function GET(request: Request) {
  await connection();
  const force = new URL(request.url).searchParams.get("refresh") === "1";
  const [feed, { snapshot, error }] = await Promise.all([loadFeed(force), Promise.resolve(loadSnapshot())]);
  const sync = automationStatuses().find((a) => a.id === "canvas-sync");
  const last = loadHudFeed().find((f) => f.automationId === "canvas-sync");
  const state: AssignmentsState = {
    snapshot,
    snapshotError: error,
    feed: { configured: feed.configured, items: feed.items, error: feed.error, fetchedAt: feed.at || undefined },
    sync: {
      running: Boolean(sync?.running),
      lastRun: sync?.lastRun ?? null,
      nextRun: sync?.nextRun ?? null,
      paused: Boolean(sync?.paused),
      last: last ? { ok: last.ok, text: last.text, at: last.at } : undefined,
    },
  };
  return Response.json(state);
}
