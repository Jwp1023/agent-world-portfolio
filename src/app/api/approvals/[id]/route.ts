import { decide } from "@/lib/server/approvals";

/** Jack pressed Allow or Deny. Body: { "allow": true | false } */
export async function POST(request: Request, ctx: RouteContext<"/api/approvals/[id]">) {
  const { id } = await ctx.params;
  // Only from Agent World's own pages (on the Mac, or your phone through Tailscale), not from other websites.
  if (!sameSite(request)) return Response.json({ error: "Not allowed" }, { status: 403 });
  let allow = false;
  try {
    allow = (await request.json()).allow === true;
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const item = decide(id, allow);
  if (!item) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ approval: item });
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
