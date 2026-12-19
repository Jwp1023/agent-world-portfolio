"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { getAgent } from "@/lib/agents/registry";
import { STAGES, type NetworkState, type Stage } from "@/lib/network/types";
import Console from "@/components/hud/Console";

const AGENT_ID = "school-network";
type Person = NetworkState["contacts"][number];

/**
 * Networking: add a person (name + email), and the agent researches them
 * from public pages, drafts your outreach in your style, and preps your
 * questions. Track each person through the stages; each has its own chat.
 */
export default function Networking() {
  const agent = getAgent(AGENT_ID)!;
  const [state, setState] = useState<NetworkState | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/network", { cache: "no-store" });
      if (!res.ok) throw new Error();
      setState((await res.json()) as NetworkState);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  const working = Boolean(state?.contacts.some((c) => c.researching || c.queued));
  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, working ? 4_000 : 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load, working]);

  async function act(id: string, body: Record<string, unknown>) {
    await fetch(`/api/network/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    void load();
  }

  async function remove(id: string) {
    await fetch(`/api/network/${id}`, { method: "DELETE" });
    setSelected(null);
    void load();
  }

  const contacts = useMemo(() => state?.contacts ?? [], [state]);
  const followUps = contacts.filter((c) => c.followUp);
  const person = contacts.find((c) => c.id === selected) ?? null;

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
            <h1 className="hud-glow font-mono text-sm font-bold tracking-[0.25em]">NETWORKING</h1>
            <p className="text-[11px] text-cyan-200/60">
              {contacts.length} {contacts.length === 1 ? "person" : "people"}
              {followUps.length ? ` · ${followUps.length} to follow up` : ""}
            </p>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {working && <span className="blink font-mono text-[10px] text-amber-300">● RESEARCHING</span>}
          <button
            type="button"
            onClick={() => setAdding((a) => !a)}
            className="rounded border border-cyan-300/70 bg-cyan-400/15 px-3 py-1.5 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/25"
          >
            {adding ? "CLOSE" : "+ ADD PERSON"}
          </button>
        </div>
      </header>

      {failed && (
        <p className="mx-4 mt-3 rounded border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
          Can&apos;t reach Agent World&apos;s server. Is it still running?
        </p>
      )}

      <main className="grid grid-cols-[minmax(0,1fr)] min-h-0 flex-1 gap-3 p-3 xl:grid-cols-[300px_minmax(0,1.2fr)_minmax(0,1fr)]">
        {/* Left: people */}
        <div className="hud-scroll flex min-h-0 flex-col gap-3 xl:overflow-y-auto">
          {adding && (
            <AddPerson
              onAdded={(id) => {
                setAdding(false);
                setSelected(id);
                void load();
              }}
            />
          )}
          {followUps.length > 0 && (
            <Panel title={`Follow up · ${followUps.length}`}>
              <p className="mb-2 text-xs text-cyan-100/70">Sent over a week ago with no chat booked yet.</p>
              <PeopleList people={followUps} selected={selected} onSelect={setSelected} />
            </Panel>
          )}
          {STAGES.map((stage) => {
            const people = contacts.filter((c) => c.stage === stage.id);
            if (people.length === 0) return null;
            return (
              <Panel key={stage.id} title={`${stage.label} · ${people.length}`}>
                <PeopleList people={people} selected={selected} onSelect={setSelected} />
              </Panel>
            );
          })}
          {state && contacts.length === 0 && !adding && (
            <Panel title="Get started">
              <p className="text-sm text-cyan-100/80">
                Press <b>+ Add person</b> with a name and email, for example from the IMW alumni database. The agent researches
                them from public pages, drafts your outreach in your style with your real availability, and preps your questions.
              </p>
            </Panel>
          )}
        </div>

        {/* Middle: the person */}
        <div className="hud-scroll flex min-h-0 flex-col gap-3 xl:overflow-y-auto">
          {person ? (
            <PersonView key={person.id} person={person} act={act} remove={remove} />
          ) : (
            <Panel title="How it works">
              <ol className="list-decimal space-y-1.5 pl-5 text-sm text-cyan-100/85">
                <li>Add a person: name, email, and how you found them.</li>
                <li>It researches them from public pages only (firm bios, research, news, alumni pages). It never signs in to LinkedIn.</li>
                <li>You get an outreach email in your style, with free times from your Outlook calendar, plus your questions tailored to them.</li>
                <li>Copy the email into Outlook and send it yourself, then mark it Sent. If there&apos;s no chat booked after a week, it shows up under Follow up.</li>
                <li>After the chat, paste your notes, and the person&apos;s chat drafts your thank-you.</li>
              </ol>
            </Panel>
          )}
        </div>

        {/* Right: chat */}
        <div className="hud-panel min-h-[520px] xl:min-h-0">
          {person ? (
            <Console
              key={person.id}
              agent={agent}
              thread={person.id}
              busyElsewhere={false}
              onBusyChange={() => {}}
              title={`${person.name}`}
              subtitle="This person's own chat. Runs only when you ask."
              intro={`Rework the outreach, prep for the call, or paste your notes after the chat and ask for a thank-you. It knows the research on ${person.name.split(" ")[0]} and writes in your style.`}
              starters={[
                "Draft my thank-you email from my notes",
                "Make the outreach shorter",
                "Write a polite follow-up since they haven't replied",
                "Give me 3 more questions about their coverage",
              ]}
            />
          ) : (
            <Console
              agent={agent}
              busyElsewhere={false}
              onBusyChange={() => {}}
              title="Networking strategy"
              subtitle="General networking help. Pick a person for their own chat."
            />
          )}
        </div>
      </main>
    </div>
  );
}

function AddPerson({ onAdded }: { onAdded: (id: string) => void }) {
  const [form, setForm] = useState({ name: "", email: "", firm: "", source: "IMW alumni database", goal: "" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/network", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) setError(data.error ?? "Couldn't add them.");
    else onAdded(data.contact.id);
  }

  const input =
    "w-full rounded border border-cyan-400/30 bg-black/30 px-2.5 py-1.5 text-sm text-cyan-50 placeholder:text-cyan-200/40 outline-none focus:border-cyan-300";
  return (
    <Panel title="Add a person">
      <form onSubmit={submit} className="space-y-2">
        <input {...field("name")} placeholder="Name" aria-label="Name" required className={input} />
        <input {...field("email")} placeholder="Email" aria-label="Email" type="email" required className={input} />
        <input {...field("firm")} placeholder="Firm (optional)" aria-label="Firm" className={input} />
        <input {...field("source")} placeholder="How you found them" aria-label="How you found them" className={input} />
        <input
          {...field("goal")}
          placeholder="What you want to learn (optional)"
          aria-label="What you want to learn"
          className={input}
        />
        {error && <p className="text-xs text-rose-300">{error}</p>}
        <button
          type="submit"
          disabled={saving}
          className="w-full rounded border border-cyan-300/70 bg-cyan-400/15 py-1.5 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/25 disabled:opacity-40"
        >
          {saving ? "ADDING…" : "ADD AND RESEARCH"}
        </button>
      </form>
    </Panel>
  );
}

function PeopleList({ people, selected, onSelect }: { people: Person[]; selected: string | null; onSelect: (id: string) => void }) {
  return (
    <ul className="space-y-1">
      {people.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            onClick={() => onSelect(p.id)}
            className={`w-full rounded border px-2.5 py-1.5 text-left ${
              selected === p.id ? "border-cyan-300/70 bg-cyan-400/15" : "border-cyan-400/15 bg-black/20 hover:bg-cyan-400/5"
            }`}
          >
            <span className="flex items-center gap-2">
              <span className="flex-1 truncate text-sm text-cyan-50">{p.name}</span>
              {(p.researching || p.queued) && <span className="blink font-mono text-[9px] text-amber-300">{p.researching ? "RESEARCHING" : "QUEUED"}</span>}
              {p.researchError && !p.researching && <span className="font-mono text-[9px] text-rose-300">ERROR</span>}
            </span>
            <span className="block truncate text-[11px] text-cyan-200/60">
              {p.research?.title ?? ""}
              {p.research?.title && (p.research?.firm ?? p.firm) ? " · " : ""}
              {p.research?.firm ?? p.firm ?? p.email}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function PersonView({
  person,
  act,
  remove,
}: {
  person: Person;
  act: (id: string, body: Record<string, unknown>) => Promise<void>;
  remove: (id: string) => Promise<void>;
}) {
  const r = person.research;
  const [notes, setNotes] = useState(person.notes ?? "");
  const [saved, setSaved] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!r?.outreach) return;
    await navigator.clipboard.writeText(r.outreach.body);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <>
      <section className="hud-panel p-3">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-lg font-semibold text-cyan-50">{person.name}</p>
            <p className="text-xs text-cyan-200/70">
              {[r?.title, r?.firm ?? person.firm].filter(Boolean).join(" · ")}
              {r?.title || r?.firm || person.firm ? " · " : ""}
              {person.email} · via {person.source}
            </p>
          </div>
          <button
            type="button"
            onClick={() => act(person.id, { action: "research" })}
            disabled={person.researching || person.queued}
            className="hud-label rounded border border-cyan-400/30 px-2 py-1 hover:bg-cyan-400/10 disabled:opacity-40"
          >
            {person.researching ? "Researching…" : person.queued ? "Queued" : "Research again"}
          </button>
          {confirmRemove ? (
            <button
              type="button"
              onClick={() => remove(person.id)}
              className="hud-label rounded border border-rose-400/60 px-2 py-1 text-rose-200 hover:bg-rose-500/10"
            >
              Confirm remove
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              className="hud-label rounded border border-cyan-400/30 px-2 py-1 hover:bg-cyan-400/10"
            >
              Remove
            </button>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-1" role="group" aria-label="Stage">
          {STAGES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={person.stage === s.id}
              onClick={() => act(person.id, { stage: s.id as Stage })}
              className={`rounded border px-2 py-1 text-xs ${
                person.stage === s.id ? "border-cyan-300/70 bg-cyan-400/20 text-cyan-50" : "border-cyan-400/15 text-cyan-100/60 hover:bg-cyan-400/10"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        {person.followUp && (
          <p className="mt-2 rounded border border-amber-300/40 bg-amber-300/5 px-2 py-1.5 text-xs text-amber-100">
            Sent over a week ago and no chat booked. Ask the chat for a polite follow-up.
          </p>
        )}
        {person.researchError && !person.researching && (
          <p className="mt-2 rounded border border-rose-400/40 bg-rose-500/10 px-2 py-1.5 text-xs text-rose-200">{person.researchError}</p>
        )}
      </section>

      {!r ? (
        <Panel title="Research">
          <p className={`text-sm text-cyan-100/70 ${person.researching ? "blink" : ""}`}>
            {person.researching
              ? "Researching public pages and your calendar. This takes a few minutes."
              : person.queued
                ? "Queued behind another person."
                : "No research yet."}
          </p>
        </Panel>
      ) : (
        <>
          <Panel title="Who they are">
            <p className="text-sm text-cyan-50/90">{r.summary}</p>
            {r.notable.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-cyan-50/90">
                {r.notable.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
            {r.sources.length > 0 && (
              <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                {r.sources.map((s) => (
                  <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="text-cyan-300 hover:underline">
                    {s.label} ↗
                  </a>
                ))}
              </p>
            )}
          </Panel>

          {r.outreach && (
            <Panel title="Outreach email">
              <p className="font-mono text-[11px] text-cyan-300/80">
                To: {person.email}
                <br />
                Subject: {r.outreach.subject}
              </p>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-cyan-50">{r.outreach.body}</p>
              {r.outreach.note && (
                <p className="mt-2 rounded border border-amber-300/40 bg-amber-300/5 px-2 py-1.5 text-xs text-amber-100">
                  Check: {r.outreach.note}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={copy}
                  className="rounded border border-cyan-300/70 bg-cyan-400/15 px-3 py-1.5 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/25"
                >
                  {copied ? "COPIED" : "COPY EMAIL"}
                </button>
                {person.stage === "drafted" && (
                  <button
                    type="button"
                    onClick={() => act(person.id, { stage: "sent" })}
                    className="rounded border border-cyan-400/30 px-3 py-1.5 font-mono text-[11px] tracking-widest hover:bg-cyan-400/10"
                  >
                    I SENT IT
                  </button>
                )}
              </div>
            </Panel>
          )}

          {(r.aboutMe || r.questions.length > 0) && (
            <Panel title="For the call">
              {r.aboutMe && (
                <>
                  <p className="hud-label mb-1">Your intro</p>
                  <p className="mb-3 text-sm text-cyan-50/90">{r.aboutMe}</p>
                </>
              )}
              <ol className="space-y-2.5">
                {r.questions.map((q, i) => (
                  <li key={q.question} className="text-sm">
                    <p className="text-cyan-50">
                      <span className="mr-1.5 font-mono text-[11px] text-cyan-300/80">{i + 1}.</span>
                      {q.question}
                    </p>
                    {q.followUps.length > 0 && (
                      <ul className="mt-1 space-y-0.5 pl-6 text-xs text-cyan-100/70">
                        {q.followUps.map((f) => (
                          <li key={f}>↳ {f}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ol>
            </Panel>
          )}
        </>
      )}

      <Panel title="Notes from the chat">
        <textarea
          value={notes}
          onChange={(e) => {
            setNotes(e.target.value);
            setSaved(false);
          }}
          onBlur={() => {
            if (notes !== (person.notes ?? "")) void act(person.id, { notes }).then(() => setSaved(true));
          }}
          rows={5}
          placeholder="Paste your notes after the call. Then ask the chat to draft your thank-you."
          aria-label="Notes from the chat"
          className="w-full resize-y rounded border border-cyan-400/30 bg-black/30 px-3 py-2 text-sm text-cyan-50 placeholder:text-cyan-200/40 outline-none focus:border-cyan-300"
        />
        <button
          type="button"
          onClick={async () => {
            await act(person.id, { notes });
            setSaved(true);
          }}
          className="mt-2 rounded border border-cyan-400/30 px-3 py-1.5 font-mono text-[11px] tracking-widest hover:bg-cyan-400/10"
        >
          {saved ? "SAVED" : "SAVE NOTES"}
        </button>
      </Panel>
    </>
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
