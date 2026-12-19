import fs from "node:fs";
import path from "node:path";
import { connection } from "next/server";
import { getAgent } from "@/lib/agents/registry";
import { MAX_FILE_BYTES, MAX_FILES, resolveUpload, saveUpload, uploadAbsPath } from "@/lib/server/uploads";

/** Saves files attached in a chat into the agent's folder. Form field: "files" (one or more). */
export async function POST(request: Request, { params }: RouteContext<"/api/agents/[id]/upload">) {
  const { id } = await params;
  const agent = getAgent(id);
  if (!agent) return Response.json({ error: "Unknown agent." }, { status: 404 });
  if (!sameSite(request)) return Response.json({ error: "Not allowed" }, { status: 403 });
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Couldn't read the upload." }, { status: 400 });
  }
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (!files.length) return Response.json({ error: "No files." }, { status: 400 });
  if (files.length > MAX_FILES) return Response.json({ error: `Attach up to ${MAX_FILES} files at a time.` }, { status: 400 });
  const big = files.find((f) => f.size > MAX_FILE_BYTES);
  if (big) return Response.json({ error: `${big.name} is over ${MAX_FILE_BYTES / 1024 / 1024} MB.` }, { status: 413 });
  const saved = [];
  for (const f of files) saved.push(await saveUpload(agent.id, f));
  return Response.json({ files: saved });
}

const TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".heic": "image/heic",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
};

/** Opens a file Jack attached earlier: /api/agents/<id>/upload?path=uploads/... */
export async function GET(request: Request, { params }: RouteContext<"/api/agents/[id]/upload">) {
  await connection();
  const { id } = await params;
  const agent = getAgent(id);
  if (!agent) return Response.json({ error: "Unknown agent." }, { status: 404 });
  const file = resolveUpload(agent.id, new URL(request.url).searchParams.get("path"));
  if (!file) return Response.json({ error: "Not found." }, { status: 404 });
  const type = TYPES[path.extname(file.name).toLowerCase()];
  const body = fs.readFileSync(/*turbopackIgnore: true*/ uploadAbsPath(agent.id, file));
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": type ?? "application/octet-stream",
      // Unknown types download instead of opening in the page.
      "Content-Disposition": `${type ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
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
