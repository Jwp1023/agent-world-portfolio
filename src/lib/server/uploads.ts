import fs from "node:fs";
import path from "node:path";
import { agentDir } from "./paths";

/**
 * Files Jack attaches in a chat. They're saved in the agent's own folder
 * (uploads/YYYY-MM-DD/name) so the agent can open them with its normal
 * tools, and so they never leave the Mac.
 */

export interface Attachment {
  name: string;
  /** Relative to the agent's folder, e.g. uploads/2026-12-16/memo.pdf */
  path: string;
  size: number;
}

export const MAX_FILE_BYTES = 40 * 1024 * 1024;
export const MAX_FILES = 10;

function safeName(name: string): string {
  const base = path.basename(name).normalize("NFC");
  const cleaned = base.replace(/[^\p{L}\p{N}._ ()&+,-]/gu, "_").replace(/^\.+/, "").trim();
  return (cleaned || "file").slice(0, 120);
}

export async function saveUpload(agentId: string, file: File): Promise<Attachment> {
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/Indianapolis" });
  const dir = path.join(agentDir(agentId), "uploads", day);
  fs.mkdirSync(/*turbopackIgnore: true*/ dir, { recursive: true });
  const name = safeName(file.name);
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let target = path.join(dir, name);
  for (let n = 2; fs.existsSync(/*turbopackIgnore: true*/ target); n++) target = path.join(dir, `${stem} (${n})${ext}`);
  fs.writeFileSync(/*turbopackIgnore: true*/ target, Buffer.from(await file.arrayBuffer()));
  return { name: path.basename(target), path: path.relative(agentDir(agentId), target), size: file.size };
}

/** An attachment path from the browser, checked to be an existing file in the agent's uploads. */
export function resolveUpload(agentId: string, rel: unknown): Attachment | null {
  if (typeof rel !== "string" || !rel.startsWith("uploads/")) return null;
  const root = path.join(agentDir(agentId), "uploads");
  const abs = path.resolve(agentDir(agentId), rel);
  if (!abs.startsWith(`${root}${path.sep}`)) return null;
  try {
    const st = fs.statSync(/*turbopackIgnore: true*/ abs);
    if (!st.isFile()) return null;
    return { name: path.basename(abs), path: path.relative(agentDir(agentId), abs), size: st.size };
  } catch {
    return null;
  }
}

export function uploadAbsPath(agentId: string, a: Attachment): string {
  return path.join(agentDir(agentId), a.path);
}

function human(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** What the agent is told about the files, added after Jack's message. */
export function attachmentNote(files: Attachment[]): string {
  const list = files.map((f) => `- ${f.path} (${human(f.size)})`).join("\n");
  return `[Jack attached ${files.length === 1 ? "a file" : `${files.length} files`}, saved in your folder:
${list}
Open ${files.length === 1 ? "it" : "them"} before answering. The Read tool reads text, PDFs and images (screenshots, photos, charts). For .docx, .xlsx and .pptx, use python3 with the standard library (zipfile + xml) or openpyxl if you have it; for .csv, read it directly. Don't re-upload or send the files anywhere.]`;
}
