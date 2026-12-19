"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import { getAgent } from "@/lib/agents/registry";
import type { EmailState, StoredEmail } from "@/lib/email/types";
import Console from "@/components/hud/Console";

const AGENT_ID = "school-email";
type Filter = "review" | "updates" | "done";

/**
 * Email Helper: a summary of new mail, a scrollable list of emails with
 * drafts to review, and a chat for reworking drafts or writing new emails.
 * Nothing here sends email or touches Outlook.
 */
export default function EmailHelper() {
  const agent = getAgent(AGENT_ID)!;
  const [state, setState] = useState<EmailState | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>("review");
  const [selected, setSelected] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [showStyle, setShowStyle] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/email", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setState((await res.json()) as EmailState);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  const checking = Boolean(state?.check.running) || asked === "email-check";
  const learning = Boolean(state?.styleRefresh.running) || asked === "email-style";

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, checking || learning ? 5_000 : 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load, checking, learning]);

  useEffect(() => {
    if (!asked || !state) return;
    const t = setTimeout(() => setAsked(null), 8_000);
    return () => clearTimeout(t);
  }, [asked, state]);

  async function run(id: "email-check" | "email-style") {
    setAsked(id);
    await fetch(`/api/automations/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "run" }),
    });
    void load();
  }

  async function markDone(key: string, done: boolean) {
    setState((s) => (s ? { ...s, emails: s.emails.map((e) => (e.key === key ? { ...e, done } : e)) } : s));
    await fetch("/api/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, done }),
    });
  }

  const emails = useMemo(() => state?.emails ?? [], [state]);
  const lists: Record<Filter, StoredEmail[]> = useMemo(
    () => ({
      review: emails.filter((e) => !e.done && e.draft),
      updates: emails.filter((e) => !e.done && !e.draft),
      done: emails.filter((e) => e.done),
    }),
    [emails],
  );
  const email = emails.find((e) => e.key === selected) ?? null;

  return (
    <div className="hud-bg flex min-h-screen flex-col text-cyan-50 xl:h-screen xl:overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-cyan-400/20 px-4 py-2.5">
        <Link href="/" className="hud-label rounded border border-cyan-400/30 px-2.5 py-1.5 hover:bg-cyan-400/10">
          ← Core
        </Link>
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full border border-cyan-300/60 font-mono text-[10px] font-bold">
            {agent.code}
          </span>
          <div>
            <h1 className="hud-glow font-mono text-sm font-bold tracking-[0.25em]">EMAIL HELPER</h1>
            <p className="text-[11px] text-cyan-200/60">Outlook · drafts only, never sends</p>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <CheckStatus state={state} checking={checking} />
          <button
            type="button"
            onClick={() => run("email-check")}
            disabled={checking}
            className="rounded border border-cyan-300/70 bg-cyan-400/15 px-3 py-1.5 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/25 disabled:opacity-40"
          >
            {checking ? "CHECKING…" : "CHECK NOW"}
          </button>
        </div>
      </header>

      {failed && (
        <p className="mx-4 mt-3 rounded border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
          Can&apos;t reach Agent World&apos;s server. Is it still running?
        </p>
      )}

      {!state ? (
        <p className="blink p-6 font-mono text-xs text-cyan-300/80">▸ Loading mail…</p>
      ) : (
        <main className="grid grid-cols-[minmax(0,1fr)] min-h-0 flex-1 gap-3 p-3 xl:grid-cols-[320px_minmax(0,1fr)_minmax(0,1.15fr)]">
          {/* Left: summary + style */}
          <div className="hud-scroll flex min-h-0 flex-col gap-3 xl:overflow-y-auto">
            <Panel title="Since you last looked">
              {state.latest ? (
                <>
                  <p className="text-sm text-cyan-50/90">{state.latest.overview || "No summary yet."}</p>
                  <p className="mt-1.5 font-mono text-[10px] text-cyan-300/60">
                    Checked {new Date(state.latest.checkedAt).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}
                  </p>
                </>
              ) : (
                <p className="text-sm text-cyan-100/60">
                  {state.snapshotError ??
                    "No check yet. Keep Chrome open and signed in to Outlook, then press Check now."}
                </p>
              )}
            </Panel>
            {(state.latest?.worthNoting.length ?? 0) > 0 && (
              <Panel title="Worth noting">
                <ul className="list-disc space-y-1 pl-5 text-sm text-cyan-50/90">
                  {state.latest!.worthNoting.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </Panel>
            )}
            {state.latest?.calendar && (
              <Panel title="Your calendar">
                <p className="text-sm text-cyan-50/90">{state.latest.calendar}</p>
              </Panel>
            )}
            <Panel title="Your writing style">
              <p className="text-sm text-cyan-50/90">
                {state.style.ready
                  ? `Drafts follow a style guide learned from your Sent Items${state.style.updatedAt ? ` (updated ${state.style.updatedAt})` : ""}. It refreshes weekly.`
                  : "Not learned yet. The first email check learns it from your Sent Items before drafting."}
              </p>
              <div className="mt-2 flex gap-2">
                {state.style.text && (
                  <button
                    type="button"
                    onClick={() => setShowStyle(true)}
                    className="hud-label rounded border border-cyan-400/30 px-2 py-1 hover:bg-cyan-400/10"
                  >
                    View guide
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => run("email-style")}
                  disabled={learning}
                  className="hud-label rounded border border-cyan-400/30 px-2 py-1 hover:bg-cyan-400/10 disabled:opacity-40"
                >
                  {learning ? "Learning…" : "Relearn now"}
                </button>
              </div>
            </Panel>
          </div>

          {/* Middle: email list */}
          <section className="hud-panel flex min-h-[420px] flex-col">
            <div className="flex gap-1 border-b border-cyan-400/15 px-3 pt-3" role="tablist">
              {(
                [
                  ["review", "Drafts to review"],
                  ["updates", "Updates"],
                  ["done", "Done"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={filter === id}
                  onClick={() => setFilter(id)}
                  className={`rounded-t border border-b-0 px-3 py-1.5 text-sm ${
                    filter === id ? "border-cyan-300/60 bg-cyan-400/15" : "border-cyan-400/15 text-cyan-100/70 hover:bg-cyan-400/10"
                  }`}
                >
                  {label}
                  <span className="ml-1.5 font-mono text-[10px] text-cyan-300/80">{lists[id].length}</span>
                </button>
              ))}
            </div>
            <ul className="hud-scroll min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
              {lists[filter].length === 0 && (
                <li className="p-2 text-sm text-cyan-100/60">
                  {filter === "review"
                    ? "No drafts waiting. New ones appear after each check."
                    : filter === "updates"
                      ? "No updates."
                      : "Nothing marked done yet."}
                </li>
              )}
              {lists[filter].map((e) => (
                <li key={e.key}>
                  <button
                    type="button"
                    onClick={() => setSelected(e.key)}
                    className={`w-full rounded border px-3 py-2 text-left transition ${
                      selected === e.key
                        ? "border-cyan-300/70 bg-cyan-400/15"
                        : "border-cyan-400/15 bg-black/20 hover:border-cyan-300/40 hover:bg-cyan-400/5"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {e.important && <span className="font-mono text-[9px] tracking-widest text-amber-300">!</span>}
                      <span className="flex-1 truncate text-sm font-medium text-cyan-50">{e.from}</span>
                      <span className="shrink-0 font-mono text-[10px] text-cyan-300/70">{when(e.received)}</span>
                    </div>
                    <p className="truncate text-sm text-cyan-100/85">{e.subject}</p>
                    <p className="line-clamp-2 text-xs text-cyan-200/60">{e.summary}</p>
                    {e.category === "action" && (
                      <span className="mt-1 inline-block font-mono text-[9px] tracking-widest text-amber-300/90">ACTION NEEDED</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {/* Right: selected draft + chat */}
          <section className="flex min-h-[640px] flex-col gap-3 xl:min-h-0">
            {email ? (
              <EmailDetail email={email} onDone={markDone} onClose={() => setSelected(null)} />
            ) : null}
            <div className="hud-panel min-h-[380px] flex-1">
              {email ? (
                <Console
                  key={email.key}
                  agent={agent}
                  thread={email.key}
                  busyElsewhere={false}
                  onBusyChange={() => {}}
                  title={`Rework: ${email.subject}`}
                  subtitle="Its own chat for this email. Runs only when you ask."
                  intro="Tell Email Helper what to change and it rewrites the draft in your style. Copy the final version into Outlook yourself."
                  starters={["Make it shorter", "Make it more formal", "Add my availability for next week", "Decline politely"]}
                />
              ) : (
                <Console
                  agent={agent}
                  busyElsewhere={false}
                  onBusyChange={() => {}}
                  title="Write a new email"
                  subtitle="Networking, follow-ups, anything. Drafts only."
                  intro="Describe the email you want to send and who it's for. Email Helper writes it in your style and checks your Outlook calendar when times are involved. Pick an email on the left to rework its draft instead."
                />
              )}
            </div>
          </section>
        </main>
      )}

      {showStyle && state?.style.text && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={() => setShowStyle(false)}>
          <div
            role="dialog"
            aria-label="Writing style guide"
            className="hud-panel hud-scroll max-h-[85vh] w-full max-w-3xl overflow-y-auto p-5"
            style={{ background: "#061631" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="hud-label">Writing style guide</h2>
              <button
                type="button"
                onClick={() => setShowStyle(false)}
                className="hud-label rounded border border-cyan-400/30 px-2 py-1 hover:bg-cyan-400/10"
              >
                Close
              </button>
            </div>
            <div className="chat-md text-sm text-cyan-50/90">
              <ReactMarkdown>{state.style.text}</ReactMarkdown>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function EmailDetail({
  email,
  onDone,
  onClose,
}: {
  email: StoredEmail;
  onDone: (key: string, done: boolean) => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (!email.draft) return;
    await navigator.clipboard.writeText(email.draft.body);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <div className="hud-panel hud-scroll max-h-[48vh] overflow-y-auto p-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-cyan-50">{email.subject}</p>
          <p className="text-xs text-cyan-200/70">
            {email.from}
            {email.fromEmail ? ` <${email.fromEmail}>` : ""} · {when(email.received)}
          </p>
        </div>
        <button type="button" onClick={onClose} className="hud-label rounded border border-cyan-400/30 px-2 py-1 hover:bg-cyan-400/10">
          New email
        </button>
      </div>
      {email.summary && <p className="mt-2 text-sm text-cyan-100/85">{email.summary}</p>}

      {email.draft ? (
        <div className="mt-3 rounded border border-cyan-300/30 bg-black/30 p-3">
          <p className="hud-label mb-1.5">Draft in your style</p>
          <p className="font-mono text-[11px] text-cyan-300/80">
            To: {email.draft.to ?? email.fromEmail ?? email.from}
            <br />
            Subject: {email.draft.subject || `RE: ${email.subject}`}
          </p>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-cyan-50">{email.draft.body}</p>
          {email.draft.note && (
            <p className="mt-2 rounded border border-amber-300/40 bg-amber-300/5 px-2 py-1.5 text-xs text-amber-100">
              Check: {email.draft.note}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm text-cyan-100/60">No draft for this one. Ask below if you want a reply written.</p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {email.draft && (
          <button
            type="button"
            onClick={copy}
            className="rounded border border-cyan-300/70 bg-cyan-400/15 px-3 py-1.5 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/25"
          >
            {copied ? "COPIED" : "COPY DRAFT"}
          </button>
        )}
        {email.url && (
          <a
            href={email.url}
            target="_blank"
            rel="noreferrer"
            className="rounded border border-cyan-400/30 px-3 py-1.5 font-mono text-[11px] tracking-widest hover:bg-cyan-400/10"
          >
            OPEN IN OUTLOOK ↗
          </a>
        )}
        <button
          type="button"
          onClick={() => onDone(email.key, !email.done)}
          className="rounded border border-cyan-400/30 px-3 py-1.5 font-mono text-[11px] tracking-widest hover:bg-cyan-400/10"
        >
          {email.done ? "MOVE BACK" : "MARK DONE"}
        </button>
      </div>
    </div>
  );
}

function CheckStatus({ state, checking }: { state: EmailState | null; checking: boolean }) {
  if (!state) return null;
  const failed = state.check.last && !state.check.last.ok;
  return (
    <div className="text-right font-mono text-[10px] leading-relaxed text-cyan-200/70">
      <p className={checking ? "blink text-amber-300" : ""}>
        {checking
          ? "● READING OUTLOOK IN CHROME"
          : state.latest
            ? `CHECKED ${when(state.latest.checkedAt).toUpperCase()}`
            : "NOT CHECKED YET"}
      </p>
      {failed ? (
        <p className="max-w-[340px] truncate text-rose-300" title={state.check.last!.text}>
          LAST CHECK FAILED: {state.check.last!.text}
        </p>
      ) : (
        <p>
          {state.check.paused
            ? "AUTO CHECKS PAUSED"
            : state.check.nextRun
              ? `NEXT ${new Date(state.check.nextRun).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
              : ""}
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

function when(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString([], { weekday: "short", month: "numeric", day: "numeric" });
}
