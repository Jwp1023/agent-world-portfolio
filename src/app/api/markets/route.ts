import { connection } from "next/server";
import { listReports, readReport } from "@/lib/server/markets";
import { automationStatuses } from "@/lib/server/scheduler";
import { loadFeed } from "@/lib/server/store";

/** Past briefs, plus one brief's text (?id=2026-12-14-PM, or the latest). */
export async function GET(request: Request) {
  await connection();
  const reports = listReports();
  const id = new URL(request.url).searchParams.get("id") ?? reports[0]?.id ?? null;
  const status = automationStatuses().find((a) => a.id === "markets-briefing");
  const last = loadFeed().find((f) => f.automationId === "markets-briefing");
  return Response.json({
    reports,
    current: id ? { id, text: readReport(id) } : null,
    running: Boolean(status?.running),
    nextRun: status?.nextRun ?? null,
    paused: Boolean(status?.paused),
    lastError: last && !last.ok ? last.text : null,
  });
}
