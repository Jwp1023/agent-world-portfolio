import { connection } from "next/server";
import type { EmailState } from "@/lib/email/types";
import { loadEmails, loadStyle, setDone } from "@/lib/server/email";
import { automationStatuses } from "@/lib/server/scheduler";
import { loadFeed } from "@/lib/server/store";

/** Everything the Email Helper page shows. */
export async function GET() {
  await connection();
  const { latest, emails, error } = loadEmails();
  const autos = automationStatuses();
  const check = autos.find((a) => a.id === "email-check");
  const styleRun = autos.find((a) => a.id === "email-style");
  const last = loadFeed().find((f) => f.automationId === "email-check");
  const state: EmailState = {
    latest,
    snapshotError: error,
    emails,
    style: loadStyle(),
    check: {
      running: Boolean(check?.running),
      lastRun: check?.lastRun ?? null,
      nextRun: check?.nextRun ?? null,
      paused: Boolean(check?.paused),
      last: last ? { ok: last.ok, text: last.text, at: last.at } : undefined,
    },
    styleRefresh: { running: Boolean(styleRun?.running) },
  };
  return Response.json(state);
}

/** { key, done } marks an email as handled (or not). */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  if (typeof body.key !== "string" || typeof body.done !== "boolean") {
    return Response.json({ error: "Expected { key, done }." }, { status: 400 });
  }
  if (!setDone(body.key, body.done)) return Response.json({ error: "Unknown email." }, { status: 404 });
  return Response.json({ ok: true });
}
