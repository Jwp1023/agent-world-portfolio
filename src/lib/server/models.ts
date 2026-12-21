import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { buildPrompt, MODEL_RULES, planPrompt, PY, ASSUMPTIONS_BLANK_RULE, THESIS_VISIBLE_RULE, thesisPrompt } from "../models/prompts";
import type { ModelCompany, ModelDetail, ModelsState, ModelStep, ModelView } from "../models/types";
import { log } from "./bus";
import { readDossier, recordActivity, setAutoSection, shareFile } from "./hive";
import { gatherFilings, type Manifest } from "./edgar";
import { ensureDigests } from "./filing-digest";
import { jobUpdate } from "./updates";
import { agentDir, systemDir } from "./paths";
import { runOnce } from "./runner";
import { loadConversation } from "./store";
import { secReady } from "./ticker-data";

export const MODEL_AGENT = "office-model";

/** Opus for both Claude steps: a cheap plan first, then the build. */
const RUNS = {
  plan: { model: "opus", effort: "medium" as const, label: "Model plan" },
  build: { model: "opus", effort: "high" as const, label: "Model build" },
  thesis: { model: "opus", effort: "medium" as const, label: "Thesis shell into model" },
};

export function isSymbol(s: string): boolean {
  return /^[A-Z0-9]{1,6}(?:-[A-Z0-9]{1,3})?$/.test(s);
}

export function threadFor(symbol: string): string {
  return `m-${symbol}`;
}

function base(): string {
  return agentDir(MODEL_AGENT);
}

export function companyDir(symbol: string): string {
  return path.join(base(), "models", symbol);
}

export function modelFile(symbol: string, kind: "model" | "thesis" = "model"): string {
  return path.join(companyDir(symbol), kind === "thesis" ? `${symbol}_Thesis.xlsx` : `${symbol}_Operating_Model.xlsx`);
}

// ---------- Saved companies ----------

function listPath(): string {
  return path.join(systemDir(), "models.json");
}

function load(): ModelCompany[] {
  try {
    return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ listPath(), "utf8")) as ModelCompany[];
  } catch {
    return [];
  }
}

function save(list: ModelCompany[]): void {
  const target = listPath();
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(target), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ `${target}.tmp`, JSON.stringify(list, null, 2));
  fs.renameSync(/*turbopackIgnore: true*/ `${target}.tmp`, target);
}

function update(symbol: string, change: (c: ModelCompany) => void): void {
  const list = load();
  const c = list.find((x) => x.symbol === symbol);
  if (!c) return;
  change(c);
  save(list);
}

export function getModelCompany(symbol: string): ModelCompany | null {
  return load().find((c) => c.symbol === symbol) ?? null;
}

/** Adds a company and starts gathering its filings, then the plan. */
export function addModelCompany(input: { symbol: string; name: string; cik: number }): ModelCompany {
  const list = load();
  const existing = list.find((c) => c.symbol === input.symbol);
  if (existing) {
    save([existing, ...list.filter((c) => c !== existing)]);
    return existing;
  }
  const company: ModelCompany = { ...input, addedAt: Date.now(), gatheredAt: null, plannedAt: null, builtAt: null, error: null };
  save([company, ...list]);
  enqueue(input.symbol, "gather");
  return company;
}

export function removeModelCompany(symbol: string): boolean {
  const list = load();
  const next = list.filter((c) => c.symbol !== symbol);
  if (next.length === list.length) return false;
  save(next);
  queue.waiting = queue.waiting.filter((j) => j.symbol !== symbol);
  // Keep the files (filings, work, workbook) in case they're wanted; only the tab goes.
  return true;
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8");
  } catch {
    return null;
  }
}

function readManifest(symbol: string): Manifest | null {
  const t = readText(path.join(companyDir(symbol), "manifest.json"));
  try {
    return t ? (JSON.parse(t) as Manifest) : null;
  } catch {
    return null;
  }
}

function view(c: ModelCompany): ModelView {
  return {
    ...c,
    running: queue.current?.symbol === c.symbol ? queue.current.step : null,
    queued: queue.waiting.filter((j) => j.symbol === c.symbol).map((j) => j.step),
    progress: queue.current?.symbol === c.symbol ? queue.progress : null,
  };
}

export async function modelsState(): Promise<ModelsState> {
  const engine = await engineCheck();
  return { companies: load().map(view), secReady: secReady(), engineReady: engine.ok, engineProblem: engine.problem };
}

export function modelDetail(symbol: string): ModelDetail | null {
  const c = getModelCompany(symbol);
  if (!c) return null;
  const m = readManifest(symbol);
  return {
    ...view(c),
    plan: readText(path.join(companyDir(symbol), "plan.md")),
    delivery: readText(path.join(companyDir(symbol), "delivery.md")),
    file: fs.existsSync(/*turbopackIgnore: true*/ modelFile(symbol)) ? path.basename(modelFile(symbol)) : null,
    thesisFile: fs.existsSync(/*turbopackIgnore: true*/ modelFile(symbol, "thesis")) ? path.basename(modelFile(symbol, "thesis")) : null,
    thesisNotes: readText(path.join(companyDir(symbol), "thesis-notes.md")),
    versions: modelVersions(symbol),
    catalystNotes: readText(path.join(companyDir(symbol), "catalysts.md")),
    filings: (m?.filings ?? []).map((f) => ({ form: f.form, filed: f.filed, period: f.period, url: f.exhibit ?? f.url, ok: Boolean(f.text) })),
    notes: m?.notes ?? [],
  };
}

// ---------- Engine (Python + LibreOffice) ----------

const g = globalThis as typeof globalThis & {
  __agentWorldModelQueue?: Queue;
  __agentWorldEngineCheck?: { at: number; ok: boolean; problem: string | null };
};

function engineCheck(): Promise<{ ok: boolean; problem: string | null }> {
  const cached = g.__agentWorldEngineCheck;
  if (cached && Date.now() - cached.at < (cached.ok ? 600_000 : 30_000)) return Promise.resolve(cached);
  const python = path.join(base(), PY);
  const soffice = ["/Applications/LibreOffice.app/Contents/MacOS/soffice", "/usr/bin/soffice", "/opt/homebrew/bin/soffice", "/usr/local/bin/soffice"].some((p) =>
    fs.existsSync(/*turbopackIgnore: true*/ p),
  );
  return new Promise((resolve) => {
    execFile(/*turbopackIgnore: true*/ python, ["-c", "import openpyxl"], { timeout: 20_000 }, (err) => {
      const problem = err
        ? "Model Builder's Python isn't set up yet. In Terminal, in the Agent World folder, run: npm run model:setup"
        : !soffice
          ? "LibreOffice is missing. Run: brew install --cask libreoffice, then npm run model:setup"
          : null;
      const result = { at: Date.now(), ok: !problem, problem };
      g.__agentWorldEngineCheck = result;
      resolve(result);
    });
  });
}

/** Catalyst versions of a model (<SYM>_Model_vN.xlsx), oldest first. */
export function modelVersions(symbol: string): string[] {
  const re = new RegExp(`^${symbol.replace(/[^A-Z0-9.-]/gi, "")}_Model_v(\\d+)\\.xlsx$`);
  try {
    return fs
      .readdirSync(/*turbopackIgnore: true*/ companyDir(symbol))
      .filter((f) => re.test(f))
      .sort((a, b) => Number(re.exec(a)![1]) - Number(re.exec(b)![1]));
  } catch {
    return [];
  }
}

/** The newest workbook for a company: latest catalyst version, else the thesis copy, else the base model. */
export function latestModelName(symbol: string): string | null {
  const v = modelVersions(symbol);
  if (v.length) return v[v.length - 1];
  for (const kind of ["thesis", "model"] as const) {
    if (fs.existsSync(/*turbopackIgnore: true*/ modelFile(symbol, kind))) return path.basename(modelFile(symbol, kind));
  }
  return null;
}

/** Copies the build engine and Jack's rulebooks into the agent's folder (engine/). */
export function syncEngine(): void {
  const src = path.join(process.cwd(), "model-engine");
  const dest = path.join(base(), "engine");
  fs.rmSync(/*turbopackIgnore: true*/ dest, { recursive: true, force: true });
  fs.cpSync(/*turbopackIgnore: true*/ src, dest, { recursive: true, filter: (p) => !p.includes("__pycache__") && !p.endsWith(".calc.xlsx") });
}

// ---------- Step queue (one at a time) ----------

interface Job {
  symbol: string;
  step: ModelStep;
}

interface Queue {
  current: Job | null;
  waiting: Job[];
  progress: string | null;
}

const queue: Queue = (g.__agentWorldModelQueue ??= { current: null, waiting: [], progress: null });

export function enqueue(symbol: string, step: ModelStep): void {
  const same = (j: Job | null) => j?.symbol === symbol && j.step === step;
  if (same(queue.current) || queue.waiting.some(same)) return;
  queue.waiting.push({ symbol, step });
  void pump();
}

async function pump(): Promise<void> {
  if (queue.current) return;
  const job = queue.waiting.shift();
  if (!job) return;
  queue.current = job;
  queue.progress = null;
  try {
    update(job.symbol, (c) => (c.error = null));
    await run(job);
  } catch (err) {
    update(job.symbol, (c) => (c.error = { step: job.step, text: err instanceof Error ? err.message : "Something went wrong." }));
    log("error", `Model Builder: ${job.step} for ${job.symbol} failed`, MODEL_AGENT);
  } finally {
    queue.current = null;
    queue.progress = null;
    void pump();
  }
}

/** Keeps only the text from the "# SYMBOL ..." heading on (drops narration). */
export function fromHeading(text: string, heading: string): string {
  const at = text.lastIndexOf(`\n${heading}`);
  return (at >= 0 ? text.slice(at + 1) : text).trim();
}

function chatSince(symbol: string, since: number): string {
  const convo = loadConversation(MODEL_AGENT, threadFor(symbol));
  return convo.items
    .filter((i): i is Extract<typeof i, { kind: "user" | "assistant" }> => (i.kind === "user" || i.kind === "assistant") && i.at >= since)
    .slice(-20)
    .map((i) => `${i.kind === "user" ? "Jack" : "You"}: ${i.text.slice(0, 3000)}`)
    .join("\n\n");
}

async function run({ symbol, step }: Job): Promise<void> {
  const c = getModelCompany(symbol);
  if (!c) return;
  const dir = companyDir(symbol);

  if (step === "gather") {
    if (!secReady()) throw new Error("Add SEC_USER_AGENT to .env.local first (the SEC blocks downloads without it), then restart Agent World.");
    log("info", `Model Builder: gathering ${symbol} filings`, MODEL_AGENT);
    const m = await gatherFilings(symbol, c.cik, dir, (p) => (queue.progress = p));
    const got = m.filings.filter((f) => f.text).length;
    if (!got) throw new Error("None of the filings downloaded. Check SEC_USER_AGENT and your connection, then try again.");
    update(symbol, (x) => (x.gatheredAt = Date.now()));
    log("ok", `Model Builder: ${got} ${symbol} filings saved, ${m.xbrlConcepts} XBRL lines`, MODEL_AGENT);
    enqueue(symbol, "plan");
    return;
  }

  ensureDigests(dir); // companies gathered before the filing index existed
  const engine = await engineCheck();
  if (step === "build" && !engine.ok) throw new Error(engine.problem ?? "The build engine isn't ready.");
  syncEngine();

  if (step === "plan") {
    const r = await runOnce(MODEL_AGENT, planPrompt(symbol, c.name), `${RUNS.plan.label}: ${symbol}`, {
      engine: "plan",
      model: RUNS.plan.model,
      effort: RUNS.plan.effort,
      chrome: false,
      slot: "build",
    });
    if (!r.ok) throw new Error(r.text);
    const plan = fromHeading(r.text, `# ${symbol} model plan`);
    fs.writeFileSync(/*turbopackIgnore: true*/ path.join(dir, "plan.md"), plan);
    update(symbol, (x) => (x.plannedAt = Date.now()));
    shareModel(symbol);
    recordActivity(MODEL_AGENT, `Model plan for ${symbol} ready for Jack's review`, symbol);
    jobUpdate(MODEL_AGENT, `${symbol} model plan is ready. Answer its questions in the chat to start the build.`, "/models");
    return;
  }

  if (step === "thesis") {
    if (!fs.existsSync(/*turbopackIgnore: true*/ modelFile(symbol))) throw new Error("Build the model first; the thesis goes into a copy of it.");
    if (!engine.ok) throw new Error(engine.problem ?? "The build engine isn't ready.");
    const dossier = readDossier(symbol);
    if (!dossier || !/##\s*Model inputs[\s\S]*\d/.test(dossier)) throw new Error("The dossier has no model inputs yet. Develop the idea in Pitch Thinker first.");
    const out = modelFile(symbol, "thesis");
    const before = mtime(out);
    const r = await runOnce(MODEL_AGENT, thesisPrompt(symbol, c.name, dossier), `${RUNS.thesis.label}: ${symbol}`, {
      engine: "plan",
      model: RUNS.thesis.model,
      effort: RUNS.thesis.effort,
      chrome: false,
      slot: "build",
    });
    if (!r.ok) throw new Error(r.text);
    const notes = fromHeading(r.text, `# ${symbol} thesis model`);
    if (!mtime(out) || mtime(out) === before) throw new Error(`The thesis run finished without saving ${path.basename(out)}. Its last message: ${notes.slice(0, 600)}`);
    fs.writeFileSync(/*turbopackIgnore: true*/ path.join(dir, "thesis-notes.md"), notes);
    update(symbol, (x) => (x.thesisAt = Date.now()));
    shareModel(symbol);
    recordActivity(MODEL_AGENT, `Thesis written into ${symbol}_Thesis.xlsx`, symbol);
    jobUpdate(MODEL_AGENT, `${symbol} thesis shell is in ${symbol}_Thesis.xlsx, inputs ready for you to fill.`, "/models");
    return;
  }

  // Build.
  fs.mkdirSync(/*turbopackIgnore: true*/ path.join(dir, "work"), { recursive: true });
  const plan = readText(path.join(dir, "plan.md"));
  const out = modelFile(symbol);
  const before = mtime(out);
  const r = await runOnce(MODEL_AGENT, buildPrompt(symbol, c.name, plan, chatSince(symbol, c.plannedAt ?? 0)), `${RUNS.build.label}: ${symbol}`, {
    engine: "plan",
    model: RUNS.build.model,
    effort: RUNS.build.effort,
    chrome: false,
    slot: "build",
  });
  if (!r.ok) throw new Error(r.text);
  const after = mtime(out);
  const delivery = fromHeading(r.text, `# ${symbol} model delivered`);
  if (!after || after === before) throw new Error(`The build finished without saving ${path.basename(out)}. Its last message: ${delivery.slice(0, 600)}`);
  fs.writeFileSync(/*turbopackIgnore: true*/ path.join(dir, "delivery.md"), delivery);
  update(symbol, (x) => (x.builtAt = Date.now()));
  log("ok", `Model Builder: ${symbol} model saved`, MODEL_AGENT);
  shareModel(symbol);
  recordActivity(MODEL_AGENT, `${symbol} operating model built`, symbol);
  jobUpdate(MODEL_AGENT, `${symbol} operating model is built and checked.`, "/models");
}

/** The model's status and notes in the company's shared dossier. */
function shareModel(symbol: string): void {
  const c = getModelCompany(symbol);
  if (!c) return;
  const dir = companyDir(symbol);
  const day = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString().slice(0, 10) : null);
  const files: string[] = [];
  for (const [name, rel] of [
    ["plan.md", `files/${symbol}-model-plan.md`],
    ["delivery.md", `files/${symbol}-model-delivery.md`],
    ["thesis-notes.md", `files/${symbol}-thesis-notes.md`],
  ]) {
    const text = readText(path.join(dir, name));
    if (text) {
      shareFile(rel, text);
      files.push(rel);
    }
  }
  setAutoSection(
    symbol,
    c.name,
    "model",
    `Model Builder: ${c.builtAt ? `model built ${day(c.builtAt)}` : c.plannedAt ? `plan ready ${day(c.plannedAt)}, not built yet` : "filings gathered"}${c.thesisAt ? `, thesis copy ${day(c.thesisAt)}` : ""}
Files: ${files.join(", ")}${c.builtAt ? `\nWorkbook: ${modelFile(symbol)}` : ""}`,
  );
}

function mtime(file: string): number | null {
  try {
    return fs.statSync(/*turbopackIgnore: true*/ file).mtimeMs;
  } catch {
    return null;
  }
}

// ---------- Chat context ----------

export function modelCompanyContext(thread: string): string | null {
  if (!thread.startsWith("m-")) return null;
  const symbol = thread.slice(2);
  const c = getModelCompany(symbol);
  if (!c) return null;
  const dir = `models/${symbol}`;
  const plan = readText(path.join(companyDir(symbol), "plan.md"));
  const built = fs.existsSync(/*turbopackIgnore: true*/ modelFile(symbol));
  return [
    `This chat is about the ${c.name} (${symbol}) model. Its folder is ${dir}/ (manifest.json, filings/, xbrl_quarterly.json, plan.md, work/, ${built ? `${symbol}_Operating_Model.xlsx, delivery.md` : "no workbook yet"}).`,
    built
      ? "Jack may ask for changes to the built model: make them in work/ and rebuild with engine/run_all.py, then rerun engine/qa.py, exactly as the build did. Summarize what changed."
      : "Jack is reviewing the plan. Answer his questions and record his decisions clearly; the Build model button uses this chat's answers. Don't build the model in this chat unless he asks.",
    plan ? `The plan:\n${plan}` : "",
    MODEL_RULES,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * The "Add to model" chat from Pitch Thinker (thread c-SYM, run by Model
 * Builder): turns a thesis or catalyst into a catalyst engine in a new
 * version of the model, following Jack's rulebook engine/CATALYST_ENGINES.md.
 */
export function catalystContext(thread: string): string | null {
  if (!thread.startsWith("c-")) return null;
  const symbol = thread.slice(2);
  if (!isSymbol(symbol)) return null;
  const c = getModelCompany(symbol);
  const latest = latestModelName(symbol);
  const versions = modelVersions(symbol);
  const next = versions.length ? Number(/_v(\d+)\.xlsx$/.exec(versions[versions.length - 1])![1]) + 1 : 2;
  try {
    syncEngine();
  } catch {
    /* engine copy is refreshed on the next build step */
  }
  const dir = `models/${symbol}`;
  const dossier = readDossier(symbol);
  return [
    `This is the "Add thesis / catalyst to the model" chat for ${c?.name ?? symbol} (${symbol}), opened from Pitch Thinker. Your rulebook for it is engine/CATALYST_ENGINES.md: read it fully first, and follow Jack's spec in it exactly (mechanism and questions first; build only after he confirms or answers). Its worked example is engine/reference/03_Catalyst_Engines/HSY_Model_PerryJack.xlsx (Revenue Build tab).`,
    ASSUMPTIONS_BLANK_RULE,
    THESIS_VISIBLE_RULE,
    latest
      ? `The company folder is ${dir}/. Newest workbook: ${dir}/${latest}. Save the result as ${dir}/${symbol}_Model_v${next}.xlsx (never overwrite an existing file). Scripts go in ${dir}/work/.`
      : `There's no built model for ${symbol} yet (${dir}/ has none). Tell Jack to build it from the Model Builder page first (Start → company tab → Build model). You can still discuss the mechanism and inputs.`,
    versions.length ? `Earlier catalyst versions: ${versions.join(", ")}. Earlier catalyst notes are in ${dir}/catalysts.md.` : "",
    `Python: ${PY} -I <script> from your folder (openpyxl; LibreOffice recalculation via engine/recalc.py and engine/qa.py --catalyst). Never edit files in engine/.`,
    "The rest of the model rulebook still applies (engine/MODEL_BUILDER_PROMPT.md: never fabricate numbers, same formatting conventions), except that filled facts carry their source and date in cell comments, as Jack asks.",
    dossier ? `Pitch Thinker's shared dossier on ${symbol} (thesis, catalysts, model inputs):\n${dossier.slice(0, 16_000)}${dossier.length > 16_000 ? "\n(cut here; read the file for the rest)" : ""}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function modelStartContext(): string {
  const names = load().map((c) => `${c.symbol} (${c.name})`);
  return [
    "This is the Model Builder start chat. New companies are added from the box on the page; each gets its own tab where filings are gathered, a plan is proposed, and the model is built. Here, answer general modeling questions.",
    names.length ? `Companies in progress (folders under models/): ${names.join(", ")}.` : "",
    MODEL_RULES,
  ]
    .filter(Boolean)
    .join("\n\n");
}
