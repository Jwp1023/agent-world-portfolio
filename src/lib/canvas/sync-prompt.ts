/**
 * What the Assignments agent does on each "Canvas sync" run. It reads
 * Canvas in Chrome (where you're signed in) and saves canvas.json, which
 * the Assignments workspace shows.
 *
 * Change these to change which classes get tabs.
 */
export const CANVAS_URL = "https://iu.instructure.com";

/** The term whose classes get tabs. Matched loosely against Canvas term names. */
export const CURRENT_TERM = "Spring 2027";

/** Classes that always get a tab, whatever the term. Matched loosely by name. */
export const PINNED_COURSES = ["IMW", "Fa26: Knall-Cohen Fund: 9422"];

export const CANVAS_SNAPSHOT_FILE = "canvas.json";

export const CANVAS_SYNC_PROMPT = `Scheduled Canvas sync. Refresh ${CANVAS_SNAPSHOT_FILE} in your folder with the user's classes. Read only: never submit, post, reply, mark anything, or change any Canvas setting.

Use Chrome (the user is signed in to ${CANVAS_URL}). The fastest way to read Canvas is to open its API URLs directly in a Chrome tab and read the JSON on the page (it starts with "while(1);", ignore that):
- ${CANVAS_URL}/api/v1/courses?enrollment_state=active&include[]=term&per_page=100
- ${CANVAS_URL}/api/v1/courses?include[]=term&per_page=100&state[]=available  (if spring classes aren't in the list above)
- ${CANVAS_URL}/api/v1/courses/<id>?include[]=syllabus_body&include[]=term
- ${CANVAS_URL}/api/v1/courses/<id>/modules?include[]=items&per_page=50
- ${CANVAS_URL}/api/v1/courses/<id>/assignments?bucket=upcoming&order_by=due_at&per_page=50
- ${CANVAS_URL}/api/v1/announcements?context_codes[]=course_<id>&per_page=5
If an API page doesn't load, use the normal Canvas pages instead (course Home, Modules, Assignments, Announcements, Syllabus).
If Canvas shows a sign-in page, stop and reply that the user needs to sign in to Canvas in Chrome. Don't try to sign in.

Which classes to include:
1. Every class in the ${CURRENT_TERM} term (term names like "Spring 2027", "SP27", "SP 2027"). If no ${CURRENT_TERM} classes are posted yet, include none and set "note" to "${CURRENT_TERM} classes aren't posted in Canvas yet."
2. These classes every time, whatever their term (set "pinned": true): ${PINNED_COURSES.map((c) => `"${c}"`).join(", ")}. Match them loosely by name.
Skip every other class.

Save usage: if ${CANVAS_SNAPSHOT_FILE} already has a class with its overview and meets filled in, keep those two as they are and skip that class's syllabus call (syllabi rarely change); refresh everything else.

For each class, gather:
- overview: 2 to 4 sentences on how the class is set up: format, grading breakdown, key policies, from the syllabus and home page.
- meets: meeting days and times if Canvas shows them, else null.
- nextClass: what to expect next class and how to prepare, from the current or next module (and recent announcements). 1 to 3 sentences.
- upcoming: assignments, quizzes, discussions, and exams due in the next 21 days, soonest first.
- modules: every module with up to 8 item titles each; mark the current one (the first with unfinished or upcoming items) "current": true.
- announcements: the 3 newest, each summarized in one sentence.
- important: up to 4 short bullet points worth knowing (exam dates, big projects, changes from announcements). Can be empty.

Write ${CANVAS_SNAPSHOT_FILE} as valid JSON in exactly this shape (dates as ISO 8601 with time zone, or null):
{
  "syncedAt": "<now, ISO 8601>",
  "term": "${CURRENT_TERM}" or null,
  "note": "<optional>",
  "courses": [
    {
      "id": "<Canvas course id as a string>",
      "name": "<course name as Canvas shows it>",
      "code": "<course code>",
      "url": "${CANVAS_URL}/courses/<id>",
      "pinned": false,
      "meets": null,
      "overview": "...",
      "nextClass": "...",
      "upcoming": [{ "title": "...", "due": "<ISO or null>", "course": "<course name>", "url": "...", "type": "assignment|quiz|discussion|exam|event|other", "points": 10 }],
      "modules": [{ "name": "...", "items": ["..."], "current": true }],
      "announcements": [{ "title": "...", "date": "<ISO or null>", "summary": "..." }],
      "important": ["..."]
    }
  ]
}
Write the whole file in one go (overwrite it). Then reply in under 120 words: which classes you synced, and the 3 most urgent things due soon.`;
