import { connection } from "next/server";
import { listHandoffs, pollRequests } from "@/lib/server/handoffs";

/** Work agents asked each other for: waiting for Jack's OK, and recent results. */
export async function GET() {
  await connection();
  await pollRequests();
  return Response.json(listHandoffs());
}
