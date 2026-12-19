/** The headline side tab: news tied to what the agents track, plus general breaking news. */

export interface Headline {
  id: string;
  title: string;
  /** One line from Haiku, or the feed's own text when ranking is off. */
  summary: string | null;
  url: string | null;
  /** e.g. "Reuters via Google News", "SEC EDGAR", "Yahoo Finance". */
  source: string;
  /** "yours" = tied to something an agent tracks; "general" = top news. */
  kind: "yours" | "general";
  /** e.g. "HSY", "Goldman Sachs", "School", "Markets". */
  tag: string | null;
  /** 1 (minor) to 5 (must know). */
  importance: number;
  breaking: boolean;
  publishedAt: number;
  addedAt: number;
  /** Came in with the 8 AM overnight update (covers 8 PM to 8 AM). */
  overnight?: boolean;
}

export interface HeadlinesState {
  items: Headline[];
  lastRun: number | null;
  nextRun: number | null;
  running: boolean;
  /** "haiku" when ranked with the API key, "plain" when ranked by code only. */
  mode: "haiku" | "plain";
  spentThisMonth: number;
  budget: number;
  error: string | null;
}
