import { connection } from "next/server";
import { loginAlerts } from "@/lib/server/alerts";

/** Sites an agent needs Jack to sign in to in Chrome. */
export async function GET() {
  await connection();
  return Response.json({ alerts: loginAlerts() });
}
