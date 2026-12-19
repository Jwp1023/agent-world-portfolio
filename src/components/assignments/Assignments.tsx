"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { getAgent } from "@/lib/agents/registry";
import { sameCourse } from "@/lib/canvas/match";
import type { AssignmentsState, Course, DueItem } from "@/lib/canvas/types";
import Console from "@/components/hud/Console";

const AGENT_ID = "school-assignments";
const DAY = 86_400_000;

/** A due item tied to the class tab it belongs to (if any). */
interface Due extends DueItem {
  key: string;
  courseId: string | null;
}

/**
 * The Assignments workspace: an overview of every class, then a tab per
 * class with its details and its own coaching chat.
 */
export default function Assignments() {
  const agent = getAgent(AGENT_ID)!;
  const [state, setState] = useState<AssignmentsState | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState("overview");
  const [chatting, setChatting] = useState(false);
  const [syncAsked, setSyncAsked] = useState(false);

  const load = useCallback(async (refresh = false) => {
    try {
      const res = await fetch(`/api/assignments${refresh ? "?refresh=1" : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      setState((await res.json()) as AssignmentsState);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  const syncing = Boolean(state?.sync.running) || syncAsked;

  useEffect(() => {
    const first = setTimeout(() => {
      void load();
      const hash = window.location.hash.slice(1);
      if (hash) setTab(decodeURIComponent(hash));
    }, 0);
    const timer = setInterval(load, syncing ? 5_000 : 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load, syncing]);

  // Once the server says the sync is running, stop relying on the local flag.
  useEffect(() => {
    if (!syncAsked || !state) return;
    const t = setTimeout(() => setSyncAsked(false), state.sync.running ? 0 : 8_000);
    return () => clearTimeout(t);
  }, [syncAsked, state]);

  function openTab(id: string) {
    setTab(id);
    history.replaceState(null, "", id === "overview" ? window.location.pathname : `#${encodeURIComponent(id)}`);
  }

  async function syncNow() {
    setSyncAsked(true);
    await fetch("/api/automations/canvas-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "run" }),
    });
    void load();
  }

  const courses = useMemo(() => state?.snapshot?.courses ?? [], [state]);
  const due = useMemo(() => mergeDue(state, courses), [state, courses]);
  const course = courses.find((c) => c.id === tab);

  return (
    <div className="hud-bg flex min-h-screen flex-col text-cyan-50">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-cyan-400/20 px-4 py-2.5">
        <Link href="/" className="hud-label rounded border border-cyan-400/30 px-2.5 py-1.5 hover:bg-cyan-400/10">
          ← Core
        </Link>
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full border border-cyan-300/60 font-mono text-[10px] font-bold">
            {agent.code}
          </span>
          <div>
            <h1 className="font-mono text-sm font-bold tracking-[0.25em] text-cyan-50 hud-glow">ASSIGNMENTS</h1>
            <p className="text-[11px] text-cyan-200/60">
              {state?.snapshot?.term ?? "Canvas"} · {courses.length} {courses.length === 1 ? "class" : "classes"}
            </p>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <SyncStatus state={state} syncing={syncing} />
          <button
            type="button"
            onClick={syncNow}
            disabled={syncing}
            className="rounded border border-cyan-300/70 bg-cyan-400/15 px-3 py-1.5 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/25 disabled:opacity-40"
          >
            {syncing ? "SYNCING…" : "SYNC CANVAS NOW"}
          </button>
        </div>
      </header>

      {failed && (
        <p className="mx-4 mt-3 rounded border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
          Can&apos;t reach Agent World&apos;s server. Is it still running?
        </p>
      )}

      <nav className="hud-scroll flex gap-1.5 overflow-x-auto border-b border-cyan-400/15 px-4 pt-2" aria-label="Classes">
        <TabButton active={tab === "overview"} onClick={() => openTab("overview")} label="Overview" />
        {courses.map((c) => (
          <TabButton
            key={c.id}
            active={tab === c.id}
            onClick={() => openTab(c.id)}
            label={shortName(c)}
            title={c.name}
            count={due.filter((d) => d.courseId === c.id && within(d, 7)).length}
            pinned={c.pinned}
          />
        ))}
      </nav>

      <main className="min-h-0 flex-1 p-3">
        {!state ? (
          <p className="blink p-4 font-mono text-xs text-cyan-300/80">▸ Loading Canvas…</p>
        ) : course ? (
          <CourseView
            key={course.id}
            course={course}
            due={due.filter((d) => d.courseId === course.id)}
            busyElsewhere={false}
            onBusyChange={setChatting}
          />
        ) : (
          <Overview
            state={state}
            courses={courses}
            due={due}
            openTab={openTab}
            chatBusy={chatting}
            onBusyChange={setChatting}
          />
        )}
      </main>
    </div>
  );
}

// ---------- Overview ----------

function Overview({
  state,
  courses,
  due,
  openTab,
  chatBusy,
  onBusyChange,
}: {
  state: AssignmentsState;
  courses: Course[];
  due: Due[];
  openTab: (id: string) => void;
  chatBusy: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const agent = getAgent(AGENT_ID)!;
  const soon = due.filter((d) => within(d, 14));
  const days = groupByDay(soon);
  const week = due.filter((d) => within(d, 7)).length;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_380px]">
      <div className="space-y-3">
        <Setup state={state} />
        <Panel title={`Due in the next 14 days · ${soon.length}`}>
          {soon.length === 0 ? (
            <Empty>
              {state.feed.configured || state.snapshot
                ? "Nothing due in the next two weeks."
                : "Due dates show up here once the calendar feed or a Canvas sync is set up."}
            </Empty>
          ) : (
            <ol className="space-y-3">
              {days.map(([day, items]) => (
                <li key={day}>
                  <p className="hud-label mb-1">{dayLabel(items[0].due!)}</p>
                  <ul className="space-y-1">
                    {items.map((d) => (
                      <DueRow key={d.key} item={d} courses={courses} onCourse={openTab} />
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>

      <div className="space-y-3">
        <Panel title={`Classes · ${week} due this week`}>
          {courses.length === 0 ? (
            <Empty>
              {state.snapshot?.note ??
                "Your classes appear here after the first Canvas sync. Keep Chrome open and signed in to Canvas, then press Sync Canvas now."}
            </Empty>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {courses.map((c) => {
                const week = due.filter((d) => d.courseId === c.id && within(d, 7)).length;
                const next = due.find((d) => d.courseId === c.id && within(d, 21));
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => openTab(c.id)}
                    className="rounded border border-cyan-400/25 bg-black/20 p-3 text-left transition hover:border-cyan-300/60 hover:bg-cyan-400/10"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold leading-snug text-cyan-50">{shortName(c)}</span>
                      <span className="font-mono text-[10px] text-cyan-300/80">
                        {week ? `${week} THIS WEEK` : "CLEAR THIS WEEK"}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-cyan-200/55">{c.name}</p>
                    {next && (
                      <p className="mt-2 text-xs text-amber-200/90">
                        Next: {next.title} · {relative(next.due!)}
                      </p>
                    )}
                    {c.nextClass && <p className="mt-1.5 line-clamp-2 text-xs text-cyan-100/75">{c.nextClass}</p>}
                  </button>
                );
              })}
            </div>
          )}
          {state.snapshot?.note && courses.length > 0 && <p className="mt-2 text-xs text-cyan-200/60">{state.snapshot.note}</p>}
        </Panel>
        {due.some((d) => !d.courseId && within(d, 14)) && courses.length > 0 && (
          <p className="px-1 text-[11px] text-cyan-200/50">
            Items from classes without a tab (like past-term classes) still show in the due list.
          </p>
        )}
      </div>

      <div className="hud-panel h-[560px] xl:h-[calc(100vh-150px)]">
        <Console
          agent={agent}
          busyElsewhere={false}
          onBusyChange={onBusyChange}
          title="Study planner"
          subtitle={chatBusy ? "Working…" : "Plan across all your classes. Runs only when you ask."}
          intro="Ask about anything across your classes: what to tackle first, a study plan for the week, or how to prep for exams."
        />
      </div>
    </div>
  );
}

function Setup({ state }: { state: AssignmentsState }) {
  const steps = [
    {
      done: Boolean(state.snapshot),
      text: state.snapshotError ?? "Run the first Canvas sync: keep Chrome open and signed in to Canvas, then press Sync Canvas now.",
    },
    // The calendar feed is optional: the Chrome sync already reads due dates.
    // Only nag about it when it's set up but broken.
    {
      done: !state.feed.error,
      text: `Calendar feed problem: ${state.feed.error}`,
    },
  ];
  if (steps.every((s) => s.done)) return null;
  return (
    <Panel title="Setup">
      <ul className="space-y-1.5 text-sm">
        {steps.map((s) => (
          <li key={s.text} className="flex gap-2">
            <span className={s.done ? "text-emerald-300" : "text-amber-300"}>{s.done ? "✓" : "○"}</span>
            <span className={s.done ? "text-cyan-100/50 line-through" : "text-cyan-100/90"}>{s.text}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

// ---------- One class ----------

function CourseView({
  course,
  due,
  busyElsewhere,
  onBusyChange,
}: {
  course: Course;
  due: Due[];
  busyElsewhere: boolean;
  onBusyChange: (busy: boolean) => void;
}) {
  const agent = getAgent(AGENT_ID)!;
  const upcoming = due.filter((d) => !d.due || Date.parse(d.due) >= nowMs() - DAY);
  const name = shortName(course);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_400px]">
      <div className="space-y-3">
        <Panel title="Next class">
          {course.meets && <p className="mb-1 font-mono text-[11px] text-cyan-300/80">{course.meets}</p>}
          <p className="text-sm text-cyan-50/90">{course.nextClass || "Nothing listed yet. Check Modules after the next sync."}</p>
        </Panel>
        <Panel title={`Upcoming · ${upcoming.length}`}>
          {upcoming.length === 0 ? (
            <Empty>Nothing due right now.</Empty>
          ) : (
            <ul className="space-y-1">
              {upcoming.map((d) => (
                <DueRow key={d.key} item={d} showDay hideCourse />
              ))}
            </ul>
          )}
        </Panel>
        {(course.important?.length ?? 0) > 0 && (
          <Panel title="Important">
            <ul className="list-disc space-y-1 pl-5 text-sm text-cyan-50/90">
              {course.important!.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </Panel>
        )}
        <Panel title="Announcements">
          {course.announcements.length === 0 ? (
            <Empty>No recent announcements.</Empty>
          ) : (
            <ul className="space-y-2.5">
              {course.announcements.map((a) => (
                <li key={`${a.title}${a.date}`}>
                  <p className="text-sm font-medium text-cyan-50">{a.title}</p>
                  {a.date && <p className="font-mono text-[10px] text-cyan-300/70">{new Date(a.date).toLocaleDateString()}</p>}
                  {a.summary && <p className="text-xs text-cyan-100/75">{a.summary}</p>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="space-y-3">
        <Panel title="How the class works">
          <p className="text-sm text-cyan-50/90">{course.overview || "No overview yet."}</p>
          {course.url && (
            <a
              href={course.url}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-block font-mono text-[11px] text-cyan-300 underline-offset-2 hover:underline"
            >
              Open in Canvas ↗
            </a>
          )}
        </Panel>
        <Panel title={`Modules · ${course.modules.length}`}>
          {course.modules.length === 0 ? (
            <Empty>No modules yet.</Empty>
          ) : (
            <ol className="space-y-2">
              {course.modules.map((m) => (
                <li
                  key={m.name}
                  className={`rounded border px-3 py-2 ${
                    m.current ? "border-amber-300/50 bg-amber-300/5" : "border-cyan-400/15 bg-black/15"
                  }`}
                >
                  <p className="flex items-center gap-2 text-sm font-medium text-cyan-50">
                    {m.current && <span className="font-mono text-[9px] tracking-widest text-amber-300">NOW</span>}
                    {m.name}
                  </p>
                  {m.items.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-xs text-cyan-100/70">
                      {m.items.map((i) => (
                        <li key={i}>· {i}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </div>

      <div className="hud-panel h-[560px] xl:h-[calc(100vh-150px)]">
        <Console
          agent={agent}
          thread={course.id}
          busyElsewhere={busyElsewhere}
          onBusyChange={onBusyChange}
          title={`${name} coach`}
          subtitle="This class's own chat. Runs only when you ask."
          intro={`Work through ${name} here. It knows this class's modules and due dates and can open Canvas in Chrome for details. It coaches you through the work rather than doing it for you.`}
          starters={[
            `What should I do first for ${name}?`,
            "Explain what the next assignment is asking",
            "Quiz me on this week's module",
          ]}
        />
      </div>
    </div>
  );
}

// ---------- Pieces ----------

function DueRow({
  item,
  courses,
  onCourse,
  showDay,
  hideCourse,
}: {
  item: Due;
  courses?: Course[];
  onCourse?: (id: string) => void;
  showDay?: boolean;
  /** Inside a class's own tab, its name would just repeat. */
  hideCourse?: boolean;
}) {
  const course = courses?.find((c) => c.id === item.courseId);
  const hours = item.due ? (Date.parse(item.due) - nowMs()) / 3_600_000 : Infinity;
  const tone = hours < 0 ? "text-rose-300" : hours < 48 ? "text-amber-300" : "text-cyan-300/80";
  return (
    <li className="flex items-start gap-2 rounded border border-cyan-400/10 bg-black/15 px-2.5 py-1.5">
      <span className={`mt-0.5 w-16 shrink-0 font-mono text-[10px] ${tone}`}>
        {item.due ? (showDay ? shortDay(item.due) : time(item)) : "NO DATE"}
      </span>
      <div className="min-w-0 flex-1">
        {item.url ? (
          <a href={item.url} target="_blank" rel="noreferrer" className="text-sm text-cyan-50 hover:underline">
            {item.title}
          </a>
        ) : (
          <span className="text-sm text-cyan-50">{item.title}</span>
        )}
        <p className="truncate text-[11px] text-cyan-200/55">
          {[
            item.type && item.type !== "assignment" ? item.type : null,
            hideCourse ? null : course ? (
              <button key="c" type="button" onClick={() => onCourse?.(course.id)} className="hover:text-cyan-100 hover:underline">
                {shortName(course)}
              </button>
            ) : (
              item.course
            ),
            item.points ? `${item.points} pts` : null,
          ]
            .filter(Boolean)
            .flatMap((part, i) => (i ? [" · ", part] : [part]))}
        </p>
      </div>
    </li>
  );
}

function TabButton({
  active,
  onClick,
  label,
  title,
  count,
  pinned,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  title?: string;
  count?: number;
  pinned?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-current={active ? "page" : undefined}
      className={`flex shrink-0 items-center gap-1.5 rounded-t border border-b-0 px-3 py-1.5 text-sm transition ${
        active ? "border-cyan-300/60 bg-cyan-400/15 text-cyan-50" : "border-cyan-400/15 text-cyan-100/70 hover:bg-cyan-400/10"
      }`}
    >
      {pinned && <span className="text-[9px] text-cyan-300/70">◆</span>}
      {label}
      {count ? (
        <span className="rounded-full bg-amber-300/20 px-1.5 font-mono text-[10px] text-amber-200">{count}</span>
      ) : null}
    </button>
  );
}

function SyncStatus({ state, syncing }: { state: AssignmentsState | null; syncing: boolean }) {
  if (!state) return null;
  const synced = state.snapshot?.syncedAt ? Date.parse(state.snapshot.syncedAt) : null;
  const failed = state.sync.last && !state.sync.last.ok;
  return (
    <div className="text-right font-mono text-[10px] leading-relaxed text-cyan-200/70">
      <p className={syncing ? "blink text-amber-300" : ""}>
        {syncing ? "● READING CANVAS IN CHROME" : synced ? `SYNCED ${ago(synced).toUpperCase()}` : "NOT SYNCED YET"}
      </p>
      {failed ? (
        <p className="max-w-[340px] truncate text-rose-300" title={state.sync.last!.text}>
          LAST SYNC FAILED: {state.sync.last!.text}
        </p>
      ) : (
        <p>
          {state.sync.paused
            ? "AUTO SYNC PAUSED"
            : state.sync.nextRun
              ? `NEXT ${new Date(state.sync.nextRun).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
              : ""}
          {state.feed.configured ? " · DUE DATES LIVE" : ""}
        </p>
      )}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="hud-panel p-3">
      <h2 className="hud-label mb-2">{title}</h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-cyan-100/60">{children}</p>;
}

// ---------- Helpers ----------

/** The page re-renders on every refresh, so times stay current. */
function nowMs(): number {
  return Date.now();
}

/**
 * Due dates come from the calendar feed when it's set up (always fresh),
 * plus anything the Canvas sync found that the feed doesn't have.
 */
function mergeDue(state: AssignmentsState | null, courses: Course[]): Due[] {
  if (!state) return [];
  const seen = new Set<string>();
  const out: Due[] = [];
  const add = (item: DueItem, courseId: string | null) => {
    const sig = `${norm(item.title)}|${item.due?.slice(0, 10) ?? ""}`;
    if (seen.has(sig)) return;
    seen.add(sig);
    out.push({ ...item, key: `${sig}|${out.length}`, courseId });
  };
  for (const item of state.feed.items) {
    if (item.type === "event") continue; // class meetings and other calendar events
    add(item, courses.find((c) => sameCourse(item.course, c))?.id ?? null);
  }
  for (const c of courses) for (const item of c.upcoming) add({ ...item, course: item.course ?? c.name }, c.id);
  return out.sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"));
}

function within(d: DueItem, days: number): boolean {
  if (!d.due) return false;
  const t = Date.parse(d.due);
  return t >= Date.now() - 6 * 3_600_000 && t <= Date.now() + days * DAY;
}

function groupByDay(items: Due[]): [string, Due[]][] {
  const map = new Map<string, Due[]>();
  for (const d of items) {
    const key = new Date(d.due!).toDateString();
    map.set(key, [...(map.get(key) ?? []), d]);
  }
  return [...map.entries()];
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const diff = Math.round((startOfDay(d) - startOfDay(today)) / DAY);
  const date = d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  if (diff === 0) return `Today · ${date}`;
  if (diff === 1) return `Tomorrow · ${date}`;
  return date;
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function time(d: DueItem): string {
  if (d.allDay) return "ALL DAY";
  return new Date(d.due!).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function shortDay(iso: string): string {
  return new Date(iso).toLocaleDateString([], { weekday: "short", month: "numeric", day: "numeric" });
}

function relative(iso: string): string {
  const diff = Math.round((startOfDay(new Date(iso)) - startOfDay(new Date())) / DAY);
  if (diff < 0) return "overdue";
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  return `in ${diff} days`;
}

function ago(t: number): string {
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/**
 * A short tab label: "SP27: BUS-F 305: Corporate Finance: 12345" → "BUS-F 305",
 * "Fa26: Knall-Cohen Fund: 9422" → "Knall-Cohen Fund".
 */
function shortName(c: Pick<Course, "name" | "code">): string {
  const name = c.name.replace(/^(fa|sp|su|fall|spring|summer)\s?\d{2,4}\s*[:\-–]\s*/i, "").trim();
  const head = name.split(":")[0].trim();
  if (head.length >= 3 && head.length <= 24) return head;
  if (c.code && c.code.length <= 18) return c.code;
  return name.length <= 24 ? name : `${name.slice(0, 22)}…`;
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}
