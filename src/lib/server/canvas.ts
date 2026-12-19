import fs from "node:fs";
import path from "node:path";
import { parseIcs } from "../canvas/ical";
import { CANVAS_SNAPSHOT_FILE } from "../canvas/sync-prompt";
import type { CanvasSnapshot, Course, DueItem } from "../canvas/types";
import { agentDir } from "./paths";

export const ASSIGNMENTS_AGENT = "school-assignments";

// ---------- Calendar feed (due dates) ----------

const FEED_TTL_MS = 15 * 60_000;

interface FeedCache {
  at: number;
  items: DueItem[];
  error?: string;
}

const g = globalThis as typeof globalThis & { __agentWorldCanvasFeed?: FeedCache };

/** Your Canvas calendar feed link, from .env.local. It's private, like a password. */
function feedUrl(): string | null {
  const raw = process.env.CANVAS_ICAL_URL?.trim();
  if (!raw) return null;
  // Canvas shows the link as webcal:// in some places.
  return raw.replace(/^webcal:\/\//i, "https://");
}

export function feedConfigured(): boolean {
  return Boolean(feedUrl());
}

/** Due dates from the calendar feed, cached for 15 minutes. */
export async function loadFeed(force = false): Promise<FeedCache & { configured: boolean }> {
  const url = feedUrl();
  if (!url) return { configured: false, at: 0, items: [] };
  const cached = g.__agentWorldCanvasFeed;
  if (!force && cached && Date.now() - cached.at < FEED_TTL_MS) return { configured: true, ...cached };

  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Canvas returned ${res.status}. Check the CANVAS_ICAL_URL link in .env.local.`);
    const text = await res.text();
    if (!text.includes("BEGIN:VCALENDAR")) throw new Error("That link isn't a calendar feed. Copy the Calendar Feed link from Canvas again.");
    const horizon = Date.now() - 2 * 86_400_000; // keep things due in the last 2 days too
    const items = parseIcs(text).filter((i) => !i.due || Date.parse(i.due) >= horizon);
    g.__agentWorldCanvasFeed = { at: Date.now(), items };
  } catch (err) {
    const detail = err instanceof Error ? err.message : "";
    const error = /^(Canvas returned|That link)/.test(detail)
      ? detail
      : `Couldn't reach Canvas to read the calendar feed${detail ? ` (${detail})` : ""}. Check your internet connection and the CANVAS_ICAL_URL link.`;
    // Keep showing the last good copy if there is one.
    g.__agentWorldCanvasFeed = { at: Date.now(), items: cached?.items ?? [], error };
  }
  return { configured: true, ...g.__agentWorldCanvasFeed! };
}

// ---------- Snapshot written by the Canvas sync ----------

export function snapshotPath(): string {
  return path.join(agentDir(ASSIGNMENTS_AGENT), CANVAS_SNAPSHOT_FILE);
}

/** Reads canvas.json, filling in anything missing so the page never breaks. */
export function loadSnapshot(): { snapshot: CanvasSnapshot | null; error?: string } {
  let raw: string;
  try {
    raw = fs.readFileSync(/*turbopackIgnore: true*/ snapshotPath(), "utf8");
  } catch {
    return { snapshot: null };
  }
  try {
    const data = JSON.parse(raw) as Partial<CanvasSnapshot>;
    const courses = Array.isArray(data.courses) ? data.courses.map(cleanCourse).filter((c): c is Course => c !== null) : [];
    return {
      snapshot: {
        syncedAt: str(data.syncedAt) ?? new Date(fs.statSync(/*turbopackIgnore: true*/ snapshotPath()).mtimeMs).toISOString(),
        term: str(data.term),
        note: str(data.note) ?? undefined,
        courses: courses.sort((a, b) => Number(a.pinned ?? false) - Number(b.pinned ?? false) || a.name.localeCompare(b.name)),
      },
    };
  } catch {
    return { snapshot: null, error: "The last Canvas sync saved a file that couldn't be read. Run the sync again." };
  }
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function strings(v: unknown): string[] {
  return Array.isArray(v) ? v.map(str).filter((s): s is string => s !== null) : [];
}

const TYPES = new Set(["assignment", "quiz", "discussion", "exam", "event", "other"]);

function cleanDue(v: unknown, course: string): DueItem | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const title = str(o.title);
  if (!title) return null;
  const due = str(o.due);
  return {
    title,
    due: due && !Number.isNaN(Date.parse(due)) ? due : null,
    course: str(o.course) ?? course,
    url: str(o.url) ?? undefined,
    type: (TYPES.has(String(o.type)) ? o.type : "assignment") as DueItem["type"],
    points: typeof o.points === "number" ? o.points : null,
  };
}

function cleanCourse(v: unknown): Course | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const name = str(o.name);
  const id = str(String(o.id ?? "")) ?? name;
  if (!name || !id) return null;
  const safeId = id.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 64);
  return {
    id: safeId,
    name,
    code: str(o.code) ?? undefined,
    url: str(o.url) ?? undefined,
    pinned: o.pinned === true,
    meets: str(o.meets),
    overview: str(o.overview) ?? "",
    nextClass: str(o.nextClass) ?? "",
    upcoming: (Array.isArray(o.upcoming) ? o.upcoming : [])
      .map((d) => cleanDue(d, name))
      .filter((d): d is DueItem => d !== null)
      .sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9")),
    modules: (Array.isArray(o.modules) ? o.modules : [])
      .map((m) => {
        const mm = (m ?? {}) as Record<string, unknown>;
        const mName = str(mm.name);
        return mName ? { name: mName, items: strings(mm.items), current: mm.current === true } : null;
      })
      .filter((m): m is NonNullable<typeof m> => m !== null),
    announcements: (Array.isArray(o.announcements) ? o.announcements : [])
      .map((a) => {
        const aa = (a ?? {}) as Record<string, unknown>;
        const title = str(aa.title);
        return title ? { title, date: str(aa.date), summary: str(aa.summary) ?? "" } : null;
      })
      .filter((a): a is NonNullable<typeof a> => a !== null),
    important: strings(o.important),
  };
}

/** Background for a class's coaching chat, added to the agent's instructions. */
export function coachContext(courseId: string): string | null {
  const course = loadSnapshot().snapshot?.courses.find((c) => c.id === courseId);
  if (!course) return null;
  const due = course.upcoming
    .slice(0, 10)
    .map((d) => `- ${d.title}${d.due ? ` (due ${d.due})` : ""}`)
    .join("\n");
  const current = course.modules.find((m) => m.current);
  return [
    `This chat is the coaching chat for one class: ${course.name}${course.code ? ` (${course.code})` : ""}.`,
    course.url ? `Canvas page: ${course.url}` : "",
    course.overview ? `How the class is set up: ${course.overview}` : "",
    course.nextClass ? `Next class: ${course.nextClass}` : "",
    current ? `Current module: ${current.name}${current.items.length ? ` (${current.items.join("; ")})` : ""}` : "",
    due ? `Coming up:\n${due}` : "",
    "Stay on this class unless the user changes the subject. Coach: explain, ask guiding questions, outline approaches, and review the user's work. Don't write final graded work for them to submit, and never submit or post anything in Canvas.",
    "If you need more detail (an assignment's instructions, a reading, a rubric), open it in Canvas with Chrome.",
  ]
    .filter(Boolean)
    .join("\n");
}
