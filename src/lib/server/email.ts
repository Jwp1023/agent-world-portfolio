import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { emailCheckPrompt, INBOX_FILE, NEVER_WRITE_IN_OUTLOOK, STYLE_FILE } from "../email/prompts";
import { STYLE_GUIDE_SEED } from "../email/style-seed";
import type { EmailCategory, EmailDraft, EmailItem, InboxSnapshot, MarketEmail, StoredEmail } from "../email/types";
import { agentDir, systemDir } from "./paths";

export const EMAIL_AGENT = "school-email";

const MAX_ARCHIVE = 300;

function inboxPath(): string {
  return path.join(agentDir(EMAIL_AGENT), INBOX_FILE);
}

function stylePath(): string {
  return path.join(agentDir(EMAIL_AGENT), STYLE_FILE);
}

function archivePath(): string {
  return path.join(systemDir(), "email-archive.json");
}

/** Puts the first style guide (learned from your Sent Items) in place if there isn't one. */
export function ensureStyleGuide(): void {
  try {
    if (fs.existsSync(/*turbopackIgnore: true*/ stylePath())) return;
    fs.mkdirSync(/*turbopackIgnore: true*/ agentDir(EMAIL_AGENT), { recursive: true });
    fs.writeFileSync(/*turbopackIgnore: true*/ stylePath(), STYLE_GUIDE_SEED);
  } catch {
    /* the agent will build one on its next run */
  }
}

export function loadStyle(): { ready: boolean; updatedAt: string | null; text: string | null } {
  ensureStyleGuide();
  try {
    const text = fs.readFileSync(/*turbopackIgnore: true*/ stylePath(), "utf8");
    const updatedAt = text.match(/Last updated:\s*(\d{4}-\d{2}-\d{2})/i)?.[1] ?? null;
    return { ready: text.trim().length > 200, updatedAt, text };
  } catch {
    return { ready: false, updatedAt: null, text: null };
  }
}

// ---------- Inbox snapshot + archive ----------

interface Archive {
  /** checkedAt of the snapshot last merged in. */
  merged: string | null;
  latest: Omit<InboxSnapshot, "emails" | "marketItems"> | null;
  emails: StoredEmail[];
  /** Market-related emails for the Markets brief, newest first. */
  market?: (MarketEmail & { seenAt: number })[];
}

function readArchive(): Archive {
  try {
    return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ archivePath(), "utf8")) as Archive;
  } catch {
    return { merged: null, latest: null, emails: [] };
  }
}

function writeArchive(a: Archive): void {
  const target = archivePath();
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(target), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ `${target}.tmp`, JSON.stringify(a, null, 2));
  fs.renameSync(/*turbopackIgnore: true*/ `${target}.tmp`, target);
}

/** A short id that's safe to use for the email's own chat. */
export function emailKey(id: string): string {
  return createHash("sha1").update(id).digest("hex").slice(0, 16);
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

const CATEGORIES = new Set<EmailCategory>(["reply", "action", "fyi"]);

function cleanDraft(v: unknown): EmailDraft | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const body = typeof o.body === "string" ? o.body.replace(/\r\n/g, "\n").trim() : "";
  if (!body) return null;
  return { to: str(o.to), subject: str(o.subject) ?? "", body, note: str(o.note) };
}

function cleanEmail(v: unknown): EmailItem | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const subject = str(o.subject) ?? "(no subject)";
  const from = str(o.from) ?? str(o.fromEmail) ?? "Unknown sender";
  const received = str(o.received);
  const id = str(o.id) ?? `${from}|${subject}|${received ?? ""}`;
  const draft = cleanDraft(o.draft);
  const category = CATEGORIES.has(o.category as EmailCategory) ? (o.category as EmailCategory) : draft ? "reply" : "fyi";
  return {
    id,
    from,
    fromEmail: str(o.fromEmail),
    subject,
    received: received && !Number.isNaN(Date.parse(received)) ? received : null,
    summary: str(o.summary) ?? "",
    category,
    important: o.important === true,
    url: str(o.url),
    draft,
  };
}

/** Reads the latest inbox.json and merges it into the archive. */
export function loadEmails(): { latest: Archive["latest"]; emails: StoredEmail[]; error?: string } {
  const archive = readArchive();
  let error: string | undefined;
  try {
    const raw = fs.readFileSync(/*turbopackIgnore: true*/ inboxPath(), "utf8");
    const data = JSON.parse(raw) as Partial<InboxSnapshot>;
    const checkedAt = str(data.checkedAt) ?? new Date(fs.statSync(/*turbopackIgnore: true*/ inboxPath()).mtimeMs).toISOString();
    if (checkedAt !== archive.merged) {
      const byKey = new Map(archive.emails.map((e) => [e.key, e]));
      for (const item of Array.isArray(data.emails) ? data.emails : []) {
        const email = cleanEmail(item);
        if (!email) continue;
        const key = emailKey(email.id);
        const prev = byKey.get(key);
        // A new check keeps your "done" mark, and keeps the old draft if the new run had none.
        byKey.set(key, {
          ...email,
          draft: email.draft ?? prev?.draft ?? null,
          key,
          firstSeen: prev?.firstSeen ?? Date.now(),
          done: prev?.done ?? false,
        });
      }
      archive.emails = [...byKey.values()]
        .sort((a, b) => (b.received ?? "").localeCompare(a.received ?? "") || b.firstSeen - a.firstSeen)
        .slice(0, MAX_ARCHIVE);
      archive.latest = {
        checkedAt,
        overview: str(data.overview) ?? "",
        worthNoting: Array.isArray(data.worthNoting) ? data.worthNoting.map(str).filter((s): s is string => s !== null) : [],
        calendar: str(data.calendar),
      };
      const market = (Array.isArray(data.marketItems) ? data.marketItems : [])
        .map((m) => {
          const o = (m ?? {}) as unknown as Record<string, unknown>;
          const subject = str(o.subject);
          const summary = str(o.summary);
          return subject && summary
            ? { from: str(o.from) ?? "", subject, received: str(o.received), summary, seenAt: Date.now() }
            : null;
        })
        .filter((m): m is NonNullable<typeof m> => m !== null);
      const known = new Set((archive.market ?? []).map((m) => `${m.subject}|${m.received}`));
      archive.market = [...market.filter((m) => !known.has(`${m.subject}|${m.received}`)), ...(archive.market ?? [])].slice(0, 100);
      archive.merged = checkedAt;
      writeArchive(archive);
    }
  } catch (err) {
    const missing = (err as NodeJS.ErrnoException)?.code === "ENOENT";
    if (!missing) error = "The last email check saved a file that couldn't be read. Run the check again.";
  }
  return { latest: archive.latest, emails: archive.emails, error };
}

/**
 * The scheduled check's prompt: the style refresh steps only when the guide
 * is over a week old, and the emails earlier checks already handled (last
 * 30 hours), so they aren't opened and re-drafted at every check.
 */
export function buildEmailCheckPrompt(): string {
  const { latest, emails } = loadEmails();
  const style = loadStyle();
  const age = style.updatedAt ? Date.now() - Date.parse(`${style.updatedAt}T12:00:00Z`) : Infinity;
  const styleFresh = style.ready && age < 7 * 86_400_000;
  const since = Date.now() - 30 * 3_600_000;
  const when = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/Indianapolis", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
  const recent = (iso: string | null, seen: number) => (iso ? Date.parse(iso) : seen) > since;
  const handled = latest
    ? [
        ...emails.filter((e) => recent(e.received, e.firstSeen)).map((e) => `${e.from}: "${e.subject}"${e.received ? ` (${when(e.received)})` : ""}`),
        ...(readArchive().market ?? []).filter((m) => recent(m.received, m.seenAt)).map((m) => `${m.from}: "${m.subject}"${m.received ? ` (${when(m.received)})` : ""}`),
      ]
    : [];
  return emailCheckPrompt({ styleFresh, handled: [...new Set(handled)].slice(0, 60) });
}

/** Market-related emails seen by Email Helper since a time (for the Markets brief). */
export function marketEmailsSince(since: number): MarketEmail[] {
  loadEmails(); // merge the latest check first
  return (readArchive().market ?? [])
    .filter((m) => m.seenAt > since)
    .map((m) => ({ from: m.from, subject: m.subject, received: m.received, summary: m.summary }));
}

export function setDone(key: string, done: boolean): boolean {
  const archive = readArchive();
  const email = archive.emails.find((e) => e.key === key);
  if (!email) return false;
  email.done = done;
  writeArchive(archive);
  return true;
}

/** Background for an email's own drafting chat, added to Email Helper's instructions. */
export function draftContext(key: string): string | null {
  const email = readArchive().emails.find((e) => e.key === key);
  if (!email) return null;
  return [
    "This chat is about one email. Help the user refine the reply draft: rewrite it when asked, keep his style from style-guide.md, and always show the full updated draft (subject and body) so he can copy it.",
    `Email from ${email.from}${email.fromEmail ? ` <${email.fromEmail}>` : ""}, received ${email.received ?? "recently"}.`,
    `Subject: ${email.subject}`,
    email.summary ? `Summary: ${email.summary}` : "",
    email.url ? `Open it in Outlook (read only) if you need the full text: ${email.url}` : "",
    email.draft
      ? `Current draft:\nTo: ${email.draft.to ?? email.fromEmail ?? ""}\nSubject: ${email.draft.subject}\n\n${email.draft.body}`
      : "There's no draft yet. Write one if he asks.",
    NEVER_WRITE_IN_OUTLOOK,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Added to every Email Helper chat that isn't about one email. */
export const COMPOSE_CONTEXT = `This chat is for writing new emails and reworking drafts. Networking outreach (cold emails, coffee-chat requests, networking thank-yous) now lives on the Networking page, where each person gets researched first; if the user asks for one here, suggest adding the person there, but still help if he wants it here. Before drafting, read style-guide.md in your folder and follow it closely. For anything involving scheduling (networking calls, coffee chats, meetings), check the user's Outlook calendar in Chrome (read only) and offer real free times. Always show the full draft (To, Subject, body) so he can copy it into Outlook himself. ${NEVER_WRITE_IN_OUTLOOK}`;
