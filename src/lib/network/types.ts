/** Networking data shared by the server and the Networking workspace. */

export type Stage = "researching" | "drafted" | "sent" | "booked" | "thanked";

export const STAGES: { id: Stage; label: string }[] = [
  { id: "researching", label: "Researching" },
  { id: "drafted", label: "Outreach drafted" },
  { id: "sent", label: "Sent" },
  { id: "booked", label: "Chat booked" },
  { id: "thanked", label: "Thank-you sent" },
];

export interface Research {
  researchedAt: string;
  title?: string | null;
  firm?: string | null;
  /** 2 to 4 sentences on who they are. */
  summary: string;
  /** Specific things worth mentioning: deals, coverage, articles, path from IU. */
  notable: string[];
  sources: { label: string; url: string }[];
  outreach: { subject: string; body: string; note?: string | null } | null;
  /** A short intro Jack can say at the start of the call. */
  aboutMe?: string | null;
  questions: { question: string; followUps: string[] }[];
}

export interface Contact {
  id: string;
  name: string;
  email: string;
  firm?: string | null;
  /** How Jack found them, e.g. "IMW alumni database". */
  source: string;
  /** What he wants from the chat. */
  goal?: string | null;
  createdAt: number;
  stage: Stage;
  stageAt: Partial<Record<Stage, number>>;
  /** Jack's notes after the chat, used for the thank-you. */
  notes?: string | null;
  research: Research | null;
  researchError?: string | null;
}

export interface NetworkState {
  contacts: (Contact & { researching: boolean; queued: boolean; followUp: boolean })[];
}

/** Days after "Sent" with no chat booked before a follow-up nudge. */
export const FOLLOW_UP_DAYS = 7;
