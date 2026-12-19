import { dismissAlert } from "@/lib/server/alerts";

/** Jack signed in (or doesn't care): hide the alert. */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/alerts/[id]">) {
  const { id } = await ctx.params;
  dismissAlert(id);
  return Response.json({ ok: true });
}
