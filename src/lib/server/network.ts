import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NETWORK_RULES, OUTLOOK_CALENDAR_URL, researchPrompt } from "../network/prompts";
import { FOLLOW_UP_DAYS, type Contact, type NetworkState, type Research, type Stage } from "../network/types";
import { log } from "./bus";
import { loadStyle } from "./email";
import { agentDir, systemDir } from "./paths";
import { runOnce } from "./runner";
import { jobUpdate } from "./updates";

export const NETWORK_AGENT = "school-network";

// ---------- Contacts ----------

function contactsPath(): string {
  return path.join(systemDir(), "network.json");
}

function researchFile(id: string): string {
  return path.join("people", `${id}.json`);
}

function loadContacts(): Contact[] {
  try {
    return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ contactsPath(), "utf8")) as Contact[];
  } catch {
    return [];
  }
}

function saveContacts(list: Contact[]): void {
  const target = contactsPath();
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(target), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ `${target}.tmp`, JSON.stringify(list, null, 2));
  fs.renameSync(/*turbopackIgnore: true*/ `${target}.tmp`, target);
}

function update(id: string, change: (c: Contact) => void): Contact | null {
  const list = loadContacts();
  const c = list.find((x) => x.id === id);
  if (!c) return null;
  change(c);
  saveContacts(list);
  return c;
}

export function getContact(id: string): Contact | null {
  return loadContacts().find((c) => c.id === id) ?? null;
}

export function addContact(input: { name: string; email: string; firm?: string; source?: string; goal?: string }): Contact {
  const now = Date.now();
  const contact: Contact = {
    id: randomBytes(6).toString("hex"),
    name: input.name.trim(),
    email: input.email.trim(),
    firm: input.firm?.trim() || null,
    source: input.source?.trim() || "IMW alumni database",
    goal: input.goal?.trim() || null,
    createdAt: now,
    stage: "researching",
    stageAt: { researching: now },
    notes: null,
    research: null,
  };
  saveContacts([contact, ...loadContacts()]);
  enqueueResearch(contact.id);
  return contact;
}

export function setStage(id: string, stage: Stage): Contact | null {
  return update(id, (c) => {
    c.stage = stage;
    c.stageAt[stage] = Date.now();
  });
}

export function setNotes(id: string, notes: string): Contact | null {
  return update(id, (c) => {
    c.notes = notes.trim() || null;
  });
}

export function removeContact(id: string): boolean {
  const list = loadContacts();
  const next = list.filter((c) => c.id !== id);
  if (next.length === list.length) return false;
  saveContacts(next);
  return true;
}

export function networkState(): NetworkState {
  const now = Date.now();
  return {
    contacts: loadContacts().map((c) => ({
      ...c,
      researching: queue.current === c.id,
      queued: queue.waiting.includes(c.id),
      followUp: c.stage === "sent" && now - (c.stageAt.sent ?? now) > FOLLOW_UP_DAYS * 86_400_000,
    })),
  };
}

// ---------- Research queue (one person at a time) ----------

interface Queue {
  current: string | null;
  waiting: string[];
}

const g = globalThis as typeof globalThis & { __agentWorldNetworkQueue?: Queue };
const queue: Queue = (g.__agentWorldNetworkQueue ??= { current: null, waiting: [] });

export function enqueueResearch(id: string): void {
  if (queue.current === id || queue.waiting.includes(id)) return;
  queue.waiting.push(id);
  void pump();
}

async function pump(): Promise<void> {
  if (queue.current) return;
  const id = queue.waiting.shift();
  if (!id) return;
  queue.current = id;
  try {
    await research(id);
  } finally {
    queue.current = null;
    void pump();
  }
}

async function research(id: string): Promise<void> {
  const contact = getContact(id);
  if (!contact) return;
  update(id, (c) => {
    c.researchError = null;
    if (!c.research) c.stage = "researching";
  });
  const file = researchFile(id);
  const target = path.join(agentDir(NETWORK_AGENT), file);
  const before = mtime(target);
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(target), { recursive: true });

  // Research uses Chrome (calendar), so it always runs on the Claude plan.
  const result = await runOnce(NETWORK_AGENT, researchPrompt(contact, loadStyle().text, file), `Research ${contact.name}`, {
    engine: "plan",
    effort: "medium",
  });

  const after = mtime(target);
  const parsed = after && after !== before ? readResearch(target) : null;
  update(id, (c) => {
    if (parsed) {
      c.research = parsed;
      if (c.stage === "researching") {
        c.stage = "drafted";
        c.stageAt.drafted = Date.now();
      }
    } else {
      c.researchError = result.ok
        ? "The research finished but didn't save its results. Try Research again."
        : result.text;
    }
  });
  if (parsed) {
    log("ok", `Networking: ${contact.name} researched, outreach drafted`, NETWORK_AGENT);
    // No names on the push (ntfy topics aren't private).
    jobUpdate(NETWORK_AGENT, "Research is done and an outreach draft is ready to review.", "/network");
  }
}

function mtime(file: string): number | null {
  try {
    return fs.statSync(/*turbopackIgnore: true*/ file).mtimeMs;
  } catch {
    return null;
  }
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function readResearch(file: string): Research | null {
  try {
    const o = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8")) as Record<string, unknown>;
    const outreach = (o.outreach ?? null) as Record<string, unknown> | null;
    const body = outreach && typeof outreach.body === "string" ? outreach.body.replace(/\r\n/g, "\n").trim() : "";
    return {
      researchedAt: str(o.researchedAt) ?? new Date().toISOString(),
      title: str(o.title),
      firm: str(o.firm),
      summary: str(o.summary) ?? "",
      notable: Array.isArray(o.notable) ? o.notable.map(str).filter((s): s is string => s !== null) : [],
      sources: (Array.isArray(o.sources) ? o.sources : [])
        .map((s) => {
          const ss = (s ?? {}) as Record<string, unknown>;
          const url = str(ss.url);
          return url && /^https?:\/\//.test(url) ? { label: str(ss.label) ?? url, url } : null;
        })
        .filter((s): s is { label: string; url: string } => s !== null),
      outreach: body ? { subject: str(outreach!.subject) ?? "IU Student Reaching Out", body, note: str(outreach!.note) } : null,
      aboutMe: str(o.aboutMe),
      questions: (Array.isArray(o.questions) ? o.questions : [])
        .map((q) => {
          const qq = (q ?? {}) as Record<string, unknown>;
          const question = str(qq.question);
          return question
            ? { question, followUps: Array.isArray(qq.followUps) ? qq.followUps.map(str).filter((s): s is string => s !== null) : [] }
            : null;
        })
        .filter((q): q is { question: string; followUps: string[] } => q !== null),
    };
  } catch {
    return null;
  }
}

// ---------- Chat context ----------

/** Background for a person's chat, added to the Networking agent's instructions. */
export function personContext(id: string): string | null {
  const c = getContact(id);
  if (!c) return null;
  const r = c.research;
  const style = loadStyle().text;
  return [
    `This chat is about one networking contact: ${c.name} <${c.email}>${r?.title ? `, ${r.title}` : ""}${r?.firm ?? c.firm ? ` at ${r?.firm ?? c.firm}` : ""}. Found via ${c.source}. Stage: ${c.stage}.`,
    c.goal ? `What the user wants from the chat: ${c.goal}` : "",
    r?.summary ? `Research: ${r.summary}` : "",
    r?.notable.length ? `Notable:\n${r.notable.map((n) => `- ${n}`).join("\n")}` : "",
    r?.outreach ? `Current outreach draft:\nSubject: ${r.outreach.subject}\n\n${r.outreach.body}` : "",
    c.notes ? `The user's notes from the chat with them:\n${c.notes}` : "",
    "Help with outreach, follow-ups, prepping for the call, and the thank-you. When the user shares notes from the chat, write a thank-you email in his style: sent the same or next day, specific takeaways and how he'll apply them, warm timing-based sign-off line. Always show the full email (To, Subject, body) so he can copy it.",
    `For availability, check his Outlook calendar in Chrome (read only): ${OUTLOOK_CALENDAR_URL}`,
    NETWORK_RULES,
    style ? `The user's style guide:\n${style}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Added to the Networking agent's main chat. */
export function networkingContext(): string {
  const style = loadStyle().text;
  return [
    "The user tracks networking contacts on the Networking page (each person has their own chat). In this general chat, help with networking strategy, who to reach out to, and drafting emails in his style.",
    NETWORK_RULES,
    style ? `The user's style guide:\n${style}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
