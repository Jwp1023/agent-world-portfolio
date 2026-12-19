/**
 * Canvas data shared by the server and the Assignments workspace.
 *
 * Two sources feed it:
 *  - Your Canvas calendar feed (an .ics link): due dates, always fresh.
 *  - The "Canvas sync" automation: the Assignments agent opens Canvas in
 *    Chrome (where you're signed in) and saves each class's details to
 *    canvas.json in its folder.
 */

export interface DueItem {
  title: string;
  /** ISO date-time, or null when Canvas has no due date. */
  due: string | null;
  /** Course name as Canvas shows it. */
  course: string | null;
  url?: string;
  type?: "assignment" | "quiz" | "discussion" | "exam" | "event" | "other";
  points?: number | null;
  /** True for all-day calendar items. */
  allDay?: boolean;
}

export interface CourseModule {
  name: string;
  items: string[];
  current?: boolean;
}

export interface Announcement {
  title: string;
  date: string | null;
  summary: string;
}

export interface Course {
  id: string;
  name: string;
  code?: string;
  url?: string;
  /** IMW and the Knall-Cohen Fund: shown every semester. */
  pinned?: boolean;
  /** Meeting times if Canvas lists them, e.g. "Tue/Thu 10:30–11:45". */
  meets?: string | null;
  /** How the class is set up: format, grading, key policies. */
  overview: string;
  /** What to expect next class, from Modules and announcements. */
  nextClass: string;
  upcoming: DueItem[];
  modules: CourseModule[];
  announcements: Announcement[];
  important?: string[];
}

export interface CanvasSnapshot {
  syncedAt: string;
  term: string | null;
  note?: string;
  courses: Course[];
}

export interface AssignmentsState {
  snapshot: CanvasSnapshot | null;
  snapshotError?: string;
  feed: { configured: boolean; items: DueItem[]; error?: string; fetchedAt?: number };
  sync: {
    running: boolean;
    lastRun: number | null;
    nextRun: number | null;
    paused: boolean;
    /** The agent's reply from the last sync run. */
    last?: { ok: boolean; text: string; at: number };
  };
}
