import { decide } from "@/lib/server/handoffs";

/** { approve: true | false } */
export async function POST(request: Request, { params }: RouteContext<"/api/handoffs/[id]">) {
  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  const h = await decide(id, body.approve === true);
  if (!h) return Response.json({ error: "Unknown request." }, { status: 404 });
  return Response.json(h);
}
