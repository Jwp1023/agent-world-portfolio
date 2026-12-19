/** Model Builder: one company (one tab on the Model Builder page). */

export type ModelStep = "gather" | "plan" | "build" | "thesis";

export interface ModelCompany {
  symbol: string;
  name: string;
  cik: number;
  addedAt: number;
  /** When each step last finished (ms). */
  gatheredAt: number | null;
  plannedAt: number | null;
  builtAt: number | null;
  /** When Pitch Thinker's thesis was last written into a copy of the model. */
  thesisAt?: number | null;
  /** Last error per step. */
  error: { step: ModelStep; text: string } | null;
}

export interface ModelView extends ModelCompany {
  running: ModelStep | null;
  queued: ModelStep[];
  /** Live progress text while filings download. */
  progress: string | null;
}

export interface ModelsState {
  companies: ModelView[];
  secReady: boolean;
  /** Python, openpyxl and LibreOffice found (npm run model:setup). */
  engineReady: boolean;
  engineProblem: string | null;
}

export interface ModelDetail extends ModelView {
  plan: string | null;
  delivery: string | null;
  /** The finished workbook's file name, if built. */
  file: string | null;
  /** The thesis copy's file name, if made. */
  thesisFile: string | null;
  thesisNotes: string | null;
  /** Catalyst versions (<SYM>_Model_vN.xlsx), oldest first. */
  versions: string[];
  /** Catalyst notes (catalysts.md), newest at the bottom. */
  catalystNotes: string | null;
  filings: { form: string; filed: string; period: string | null; url: string; ok: boolean }[];
  notes: string[];
}
