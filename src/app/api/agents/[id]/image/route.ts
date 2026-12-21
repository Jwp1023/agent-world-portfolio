import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { connection } from "next/server";
import { getAgent } from "@/lib/agents/registry";
import { agentDir, homeDir, systemDir } from "@/lib/server/paths";

const IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

/**
 * Shows an image an agent made (a matplotlib chart, a screenshot…) inside its chat:
 * /api/agents/<id>/image?path=charts/aapl.png. The path is relative to the agent's folder,
 * or an absolute / ~ path inside ~/AgentWorld. Images only, never .system.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/agents/[id]/image">) {
  await connection();
  const { id } = await params;
  const agent = getAgent(id);
  if (!agent) return Response.json({ error: "Unknown agent." }, { status: 404 });
  const file = resolveImage(agent.id, new URL(request.url).searchParams.get("path"));
  if (!file) return Response.json({ error: "Not found." }, { status: 404 });
  return new Response(new Uint8Array(fs.readFileSync(/*turbopackIgnore: true*/ file.abs)), {
    headers: {
      "Content-Type": file.type,
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      // SVGs open as documents if visited directly; keep any script in them inert.
      "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
      "Cache-Control": "no-store",
    },
  });
}

function resolveImage(agentId: string, raw: string | null): { abs: string; type: string } | null {
  if (!raw) return null;
  let p = raw.trim();
  if (p.startsWith("file://")) p = decodeURIComponent(p.slice(7));
  if (p.startsWith("~/")) p = path.join(os.homedir(), p.slice(2));
  const abs = path.isAbsolute(p) ? path.resolve(p) : path.resolve(agentDir(agentId), p);
  const type = IMAGE_TYPES[path.extname(abs).toLowerCase()];
  if (!type) return null;
  let real: string;
  try {
    real = fs.realpathSync(/*turbopackIgnore: true*/ abs);
    if (!fs.statSync(/*turbopackIgnore: true*/ real).isFile()) return null;
  } catch {
    return null;
  }
  const root = safeReal(homeDir());
  const sys = safeReal(systemDir());
  if (!real.startsWith(`${root}${path.sep}`)) return null;
  if (real === sys || real.startsWith(`${sys}${path.sep}`)) return null;
  return { abs: real, type };
}

function safeReal(p: string): string {
  try {
    return fs.realpathSync(/*turbopackIgnore: true*/ p);
  } catch {
    return path.resolve(p);
  }
}
