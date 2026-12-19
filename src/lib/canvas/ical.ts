import type { DueItem } from "./types";

/**
 * Reads a Canvas calendar feed (.ics). Canvas puts the course name in
 * square brackets at the end of each event's title, e.g.
 * "Problem Set 4 [FIN-F 305: Intermediate Corporate Finance]".
 */
export function parseIcs(text: string): DueItem[] {
  // Long lines are folded onto the next line, which starts with a space.
  const lines = text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const items: DueItem[] = [];
  let event: Record<string, { value: string; params: string }> | null = null;

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      event = {};
      continue;
    }
    if (line === "END:VEVENT") {
      if (event) {
        const item = toItem(event);
        if (item) items.push(item);
      }
      event = null;
      continue;
    }
    if (!event) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const head = line.slice(0, colon);
    const [name, ...params] = head.split(";");
    event[name.toUpperCase()] = { value: line.slice(colon + 1), params: params.join(";") };
  }
  return items.sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));
}

function unescape(v: string): string {
  return v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();
}

function toItem(e: Record<string, { value: string; params: string }>): DueItem | null {
  const summary = e.SUMMARY ? unescape(e.SUMMARY.value) : "";
  if (!summary) return null;
  const match = summary.match(/^(.*)\s\[([^\]]+)\]$/);
  const title = match ? match[1].trim() : summary;
  const course = match ? match[2].trim() : null;
  const start = e.DTSTART;
  const allDay = Boolean(start && (/VALUE=DATE(?!-)/.test(start.params) || /^\d{8}$/.test(start.value)));
  const url = e.URL ? unescape(e.URL.value) : undefined;
  const isAssignment = Boolean(e.UID?.value.includes("assignment")) || /assignment/.test(url ?? "");
  return {
    title,
    course,
    due: start ? toIso(start.value) : null,
    url,
    allDay,
    type: isAssignment ? guessType(title, url) : "event",
  };
}

function toIso(v: string): string | null {
  const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h = "23", mi = "59", s = "00", z] = m;
  // Times without "Z" are floating local times; treat them as local.
  const local = `${y}-${mo}-${d}T${h}:${mi}:${s}`;
  return z ? `${local}Z` : new Date(local).toISOString();
}

function guessType(title: string, url?: string): DueItem["type"] {
  const t = `${title} ${url ?? ""}`.toLowerCase();
  if (/quiz/.test(t)) return "quiz";
  if (/discussion/.test(t)) return "discussion";
  if (/\b(exam|midterm)\b|\bfinal\s+exam\b/.test(title.toLowerCase())) return "exam";
  return "assignment";
}
