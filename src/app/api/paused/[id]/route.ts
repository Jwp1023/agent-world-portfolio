import { actOnPaused } from "@/lib/server/usage-pause";

/** Jack pressed Resume now or Cancel on a paused task. Body: { "action": "resume" | "cancel" } */
export async function POST(request: Request, ctx: RouteContext<"/api/paused/[id]">) {
  const { id } = await ctx.params;
  // Only from Agent World's own pages (on the Mac, or your phone through Tailscale).
  if (!sameSite(request)) return Response.json({ error: "Not allowed" }, { status: 403 });
  let action: unknown;
  try {
    action = (await request.json()).action;
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  if (action !== "resume" && action !== "cancel") return Response.json({ error: "Bad request" }, { status: 400 });
  if (!actOnPaused(id, action)) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ ok: true });
}

function sameSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  let o: URL;
  try {
    o = new URL(origin);
  } catch {
    return false;
  }
  const hosts = [request.headers.get("host"), request.headers.get("x-forwarded-host")].filter(Boolean);
  return hosts.includes(o.host) || o.hostname.endsWith(".ts.net");
}
