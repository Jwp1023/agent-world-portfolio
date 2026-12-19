import type { Course } from "./types";

/** True if a calendar item's course name refers to this class. */
export function sameCourse(feedCourse: string | null | undefined, course: Pick<Course, "name" | "code">): boolean {
  if (!feedCourse) return false;
  const a = norm(feedCourse);
  const names = [course.name, course.code].filter((n): n is string => Boolean(n)).map(norm);
  return names.some((b) => b.length > 2 && (a === b || a.includes(b) || b.includes(a)));
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}
