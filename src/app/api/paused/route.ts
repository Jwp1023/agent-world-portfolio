import { connection } from "next/server";
import { pausedTasks } from "@/lib/server/usage-pause";

/** Work paused by the Claude usage limit, and when it resumes. */
export async function GET() {
  await connection();
  const { tasks, ...rest } = pausedTasks();
  // The page only needs labels and times, not the full prompts.
  return Response.json({ ...rest, tasks: tasks.map(({ text, sessionId, ...t }) => (void text, void sessionId, t)) });
}
