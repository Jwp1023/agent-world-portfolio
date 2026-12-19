import { connection } from "next/server";
import { secHeaders, secReady } from "@/lib/server/ticker-data";

/**
 * Agents' way to read SEC EDGAR: same path as on sec.gov, but this adds
 * Jack's SEC_USER_AGENT (SEC requires a real contact) and keeps under SEC's
 * 10-requests-a-second limit.
 *   /api/sec/Archives/edgar/data/…      → https://www.sec.gov/Archives/edgar/data/…
 *   /api/sec/submissions/CIK….json      → https://data.sec.gov/submissions/…
 *   /api/sec/api/xbrl/…                 → https://data.sec.gov/api/xbrl/…
 *   /api/sec/efts/LATEST/search-index?… → https://efts.sec.gov/LATEST/search-index?…
 */
const g = globalThis as typeof globalThis & { __agentWorldSecQueue?: Promise<void> };

function pace(): Promise<void> {
  const prev = g.__agentWorldSecQueue ?? Promise.resolve();
  const next = prev.then(() => new Promise<void>((r) => setTimeout(r, 120)));
  g.__agentWorldSecQueue = next;
  return prev;
}

export async function GET(request: Request, ctx: RouteContext<"/api/sec/[...path]">) {
  await connection();
  if (!secReady()) {
    return new Response("SEC_USER_AGENT isn't set in Agent World's .env.local, so SEC requests are off. Tell Jack to add it (see the README).", { status: 503 });
  }
  const { path } = await ctx.params;
  const parts = path.map((p) => encodeURIComponent(decodeURIComponent(p)));
  if (!parts.length || parts.some((p) => p === ".." || p === ".")) return new Response("Bad path", { status: 400 });
  let host = "www.sec.gov";
  if (parts[0] === "submissions" || parts[0] === "api") host = "data.sec.gov";
  if (parts[0] === "efts") {
    host = "efts.sec.gov";
    parts.shift();
  }
  const url = `https://${host}/${parts.join("/")}${new URL(request.url).search}`;
  await pace();
  try {
    const res = await fetch(url, { headers: { ...secHeaders(), Accept: "*/*" }, cache: "no-store", signal: AbortSignal.timeout(30_000) });
    return new Response(res.body, {
      status: res.status,
      headers: { "Content-Type": res.headers.get("content-type") ?? "application/octet-stream" },
    });
  } catch (err) {
    return new Response(`SEC request failed: ${err instanceof Error ? err.message : err}`, { status: 502 });
  }
}
