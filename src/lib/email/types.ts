/**
 * Email data shared by the server and the Email Helper workspace.
 *
 * Each "Email check" run, Email Helper reads Outlook in Chrome (where you're
 * signed in) and saves inbox.json in its folder. Agent World keeps every
 * email it has seen in an archive so drafts stay put between checks.
 */

export interface EmailDraft {
  to?: string | null;
  subject: string;
  body: string;
  /** Anything Jack should check or fill in, e.g. "[confirm time]". */
  note?: string | null;
}

export type EmailCategory = "reply" | "action" | "fyi";

export interface EmailItem {
  /** Outlook's id for the message (from its URL), or from + subject + time. */
  id: string;
  from: string;
  fromEmail?: string | null;
  subject: string;
  received: string | null;
  summary: string;
  /** reply = needs a reply (has a draft), action = needs something else, fyi = worth knowing. */
  category: EmailCategory;
  important?: boolean;
  url?: string | null;
  draft?: EmailDraft | null;
}

export interface InboxSnapshot {
  checkedAt: string;
  /** A few sentences on what came in. */
  overview: string;
  worthNoting: string[];
  /** Calendar notes relevant to the drafts, e.g. "Free Thu after 1pm". */
  calendar?: string | null;
  emails: EmailItem[];
  /** Market-related emails, summarized for the Markets brief. */
  marketItems?: MarketEmail[];
}

export interface MarketEmail {
  from: string;
  subject: string;
  received: string | null;
  summary: string;
}

export interface StoredEmail extends EmailItem {
  /** Short safe id used for the email's chat. */
  key: string;
  firstSeen: number;
  done: boolean;
}

export interface EmailState {
  latest: Omit<InboxSnapshot, "emails" | "marketItems"> | null;
  snapshotError?: string;
  emails: StoredEmail[];
  style: { ready: boolean; updatedAt: string | null; text: string | null };
  check: {
    running: boolean;
    lastRun: number | null;
    nextRun: number | null;
    paused: boolean;
    last?: { ok: boolean; text: string; at: number };
  };
  styleRefresh: { running: boolean };
}
