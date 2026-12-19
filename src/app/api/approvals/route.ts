import { connection } from "next/server";
import { pendingApprovals } from "@/lib/server/approvals";

/** Agent actions waiting for Jack's Allow or Deny. */
export async function GET() {
  await connection();
  return Response.json({ approvals: pendingApprovals() });
}
