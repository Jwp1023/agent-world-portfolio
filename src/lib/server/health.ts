/**
 * Health log, kept by plain code in ~/AgentWorld/.system/health.json.
 * The page edits it directly (quick add, checkboxes, targets). The Health chat
 * logs things by writing small JSON files to its inbox/ folder, which code
 * checks and applies, so the log can't get corrupted by a bad edit.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { MACRO_KEYS, type Day, type DaySummary, type FoodEntry, type HealthData, type HealthState, type Macros, type Workout } from "../health/types";
import { log } from "./bus";
import { agentDir, systemDir } from "./paths";

export const HEALTH_AGENT = "home-health";
const TZ = "America/Indianapolis";

const id = () => randomBytes(5).toString("hex");

export function localDate(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
}

export function isDate(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}

function file(): string {
  return path.join(systemDir(), "health.json");
}

export function inboxDir(): string {
  return path.join(agentDir(HEALTH_AGENT), "inbox");
}

const EMPTY: HealthData = {
  targets: { calories: null, protein: null, carbs: null, fat: null, fiber: null },
  weightUnit: "lb",
  supplements: [],
  days: {},
};

function load(): HealthData {
  try {
    return { ...EMPTY, ...(JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file(), "utf8")) as HealthData) };
  } catch {
    return structuredClone(EMPTY);
  }
}

function save(data: HealthData): void {
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(file()), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ `${file()}.tmp`, JSON.stringify(data, null, 2));
  fs.renameSync(/*turbopackIgnore: true*/ `${file()}.tmp`, file());
}

function day(data: HealthData, date: string): Day {
  return (data.days[date] ??= { food: [], workouts: [], taken: [], weight: null, notes: null });
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v.replace(/[^\d.-]/g, "")) : v;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 100_000 ? Math.round(n * 10) / 10 : null;
};
const str = (v: unknown, max = 200): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const MEALS = new Set(["breakfast", "lunch", "dinner", "snack"]);

function food(raw: Record<string, unknown>): FoodEntry | null {
  const name = str(raw.name);
  if (!name) return null;
  return {
    id: id(),
    name,
    amount: str(raw.amount, 60),
    meal: typeof raw.meal === "string" && MEALS.has(raw.meal) ? (raw.meal as FoodEntry["meal"]) : null,
    calories: num(raw.calories),
    protein: num(raw.protein),
    carbs: num(raw.carbs),
    fat: num(raw.fat),
    fiber: num(raw.fiber),
    source: str(raw.source, 80),
    at: Date.now(),
  };
}

function workout(raw: Record<string, unknown>): Workout | null {
  const name = str(raw.name);
  return name ? { id: id(), name, minutes: num(raw.minutes), details: str(raw.details, 1000), at: Date.now() } : null;
}

export function totals(foods: FoodEntry[]): Macros {
  const t = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 } as Record<(typeof MACRO_KEYS)[number], number>;
  const seen = { calories: false, protein: false, carbs: false, fat: false, fiber: false } as Record<(typeof MACRO_KEYS)[number], boolean>;
  for (const f of foods)
    for (const k of MACRO_KEYS)
      if (f[k] !== null) {
        t[k] += f[k]!;
        seen[k] = true;
      }
  return Object.fromEntries(MACRO_KEYS.map((k) => [k, seen[k] ? Math.round(t[k] * 10) / 10 : null])) as unknown as Macros;
}

// ---------- Quick add (plain code, free) ----------

/**
 * "Greek yogurt 1 cup, 150 cal, 20p 8c 4f" → a food entry, no Claude needed.
 * Returns null when there are no numbers to log (then the chat handles it).
 */
export function parseQuickFood(text: string): Omit<FoodEntry, "id" | "at"> | null {
  const t = text.trim();
  const grab = (re: RegExp) => {
    const m = t.match(re);
    return m ? Number(m[1]) : null;
  };
  const n = String.raw`(\d+(?:\.\d+)?)`;
  const calories = grab(new RegExp(`${n}\\s*(?:k?cals?|kcal|calories)\\b`, "i"));
  const protein = grab(new RegExp(`${n}\\s*g?\\s*(?:p|pro|protein)\\b`, "i"));
  const carbs = grab(new RegExp(`${n}\\s*g?\\s*(?:c|carbs?|carbohydrates?)\\b`, "i"));
  const fat = grab(new RegExp(`${n}\\s*g?\\s*(?:f|fat|fats)\\b`, "i"));
  const fiber = grab(new RegExp(`${n}\\s*g?\\s*(?:fib|fiber|fibre)\\b`, "i"));
  if ([calories, protein, carbs, fat].every((v) => v === null)) return null;
  // Name: everything before the first macro number.
  const first = t.search(new RegExp(`${n}\\s*(?:k?cals?|kcal|calories|g?\\s*(?:p|pro|protein|c|carbs?|f|fat|fats|fib|fiber)\\b)`, "i"));
  let name = (first > 0 ? t.slice(0, first) : t).replace(/[,:;\-–—\s]+$/, "").trim();
  let amount: string | null = null;
  const amt = name.match(/\s(\d+(?:\.\d+)?\s*(?:g|oz|ml|cups?|tbsp|tsp|slices?|pieces?|servings?|scoops?|eggs?)\b.*)$/i);
  if (amt) {
    amount = amt[1].trim();
    name = name.slice(0, amt.index).trim();
  }
  const meal = t.match(/\b(breakfast|lunch|dinner|snack)\b/i)?.[1].toLowerCase() as FoodEntry["meal"] | undefined;
  return { name: name || "Food", amount, meal: meal ?? null, calories, protein, carbs, fat, fiber, source: "you" };
}

// ---------- Changes from the page ----------

export type Change =
  | { op: "addFood"; date?: string; food: Record<string, unknown> }
  | { op: "removeFood"; date: string; id: string }
  | { op: "addWorkout"; date?: string; workout: Record<string, unknown> }
  | { op: "removeWorkout"; date: string; id: string }
  | { op: "toggleTaken"; date: string; id: string }
  | { op: "addSupplement"; supplement: Record<string, unknown> }
  | { op: "removeSupplement"; id: string }
  | { op: "setTargets"; targets: Record<string, unknown> }
  | { op: "setWeight"; date: string; weight: unknown };

export function applyChange(c: Change): boolean {
  const data = load();
  const d = (date?: string) => day(data, isDate(date) ? date : localDate());
  switch (c.op) {
    case "addFood": {
      const f = food(c.food);
      if (!f) return false;
      d(c.date).food.push(f);
      break;
    }
    case "removeFood":
      d(c.date).food = d(c.date).food.filter((f) => f.id !== c.id);
      break;
    case "addWorkout": {
      const w = workout(c.workout);
      if (!w) return false;
      d(c.date).workouts.push(w);
      break;
    }
    case "removeWorkout":
      d(c.date).workouts = d(c.date).workouts.filter((w) => w.id !== c.id);
      break;
    case "toggleTaken": {
      const dd = d(c.date);
      dd.taken = dd.taken.includes(c.id) ? dd.taken.filter((x) => x !== c.id) : [...dd.taken, c.id];
      break;
    }
    case "addSupplement": {
      const name = str(c.supplement.name, 80);
      if (!name) return false;
      data.supplements.push({ id: id(), name, dose: str(c.supplement.dose, 60), timing: str(c.supplement.timing, 60) });
      break;
    }
    case "removeSupplement":
      data.supplements = data.supplements.filter((s) => s.id !== c.id);
      break;
    case "setTargets":
      for (const k of MACRO_KEYS) if (k in c.targets) data.targets[k] = c.targets[k] === null || c.targets[k] === "" ? null : num(c.targets[k]);
      break;
    case "setWeight":
      d(c.date).weight = c.weight === null || c.weight === "" ? null : num(c.weight);
      break;
    default:
      return false;
  }
  save(data);
  return true;
}

// ---------- The chat's inbox ----------

/**
 * Applies what the Health chat logged. Each file in inbox/ looks like:
 * { "date": "YYYY-MM-DD", "food": [...], "workouts": [...], "weight": 182.4,
 *   "taken": ["Creatine"], "removeFood": ["<id>"], "supplements": [...],
 *   "removeSupplements": ["Creatine"], "targets": {...}, "notes": "..." }
 */
export function ingestInbox(): number {
  let names: string[] = [];
  try {
    names = fs.readdirSync(/*turbopackIgnore: true*/ inboxDir()).filter((n) => n.endsWith(".json"));
  } catch {
    return 0;
  }
  if (!names.length) return 0;
  const data = load();
  let applied = 0;
  for (const name of names) {
    const f = path.join(inboxDir(), name);
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ f, "utf8"));
    } catch {
      // Possibly half-written: leave it for next time unless it's old.
      try {
        if (Date.now() - fs.statSync(/*turbopackIgnore: true*/ f).mtimeMs < 60_000) continue;
      } catch {
        continue;
      }
      fs.rmSync(/*turbopackIgnore: true*/ f, { force: true });
      continue;
    }
    fs.rmSync(/*turbopackIgnore: true*/ f, { force: true });
    const dd = day(data, isDate(raw.date) ? raw.date : localDate());
    const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
    for (const x of list(raw.food)) {
      const e = food(x);
      if (e) dd.food.push(e);
    }
    for (const x of list(raw.workouts)) {
      const w = workout(x);
      if (w) dd.workouts.push(w);
    }
    if (Array.isArray(raw.removeFood)) dd.food = dd.food.filter((e) => !(raw.removeFood as unknown[]).includes(e.id));
    if (Array.isArray(raw.removeWorkouts)) dd.workouts = dd.workouts.filter((e) => !(raw.removeWorkouts as unknown[]).includes(e.id));
    const w = num(raw.weight);
    if (w !== null) dd.weight = w;
    if (typeof raw.weightUnit === "string" && /^(lb|kg)$/.test(raw.weightUnit)) data.weightUnit = raw.weightUnit;
    for (const x of list(raw.supplements)) {
      const nm = str(x.name, 80);
      if (nm && !data.supplements.some((s) => s.name.toLowerCase() === nm.toLowerCase())) {
        data.supplements.push({ id: id(), name: nm, dose: str(x.dose, 60), timing: str(x.timing, 60) });
      }
    }
    if (Array.isArray(raw.removeSupplements)) {
      const drop = (raw.removeSupplements as unknown[]).map((s) => String(s).toLowerCase());
      data.supplements = data.supplements.filter((s) => !drop.includes(s.name.toLowerCase()) && !drop.includes(s.id));
    }
    if (Array.isArray(raw.taken)) {
      for (const t of raw.taken as unknown[]) {
        const s = data.supplements.find((x) => x.name.toLowerCase() === String(t).toLowerCase() || x.id === t);
        if (s && !dd.taken.includes(s.id)) dd.taken.push(s.id);
      }
    }
    if (raw.targets && typeof raw.targets === "object") {
      const t = raw.targets as Record<string, unknown>;
      for (const k of MACRO_KEYS) if (k in t) data.targets[k] = t[k] === null ? null : num(t[k]);
    }
    const note = str(raw.notes, 1000);
    if (note) dd.notes = dd.notes ? `${dd.notes}\n${note}` : note;
    applied++;
  }
  if (applied) {
    save(data);
    log("ok", `Health Log: ${applied} update${applied === 1 ? "" : "s"} logged from chat`, HEALTH_AGENT);
  }
  return applied;
}

// ---------- Reading ----------

export function healthState(date?: string): HealthState {
  ingestInbox();
  const data = load();
  const today = localDate();
  const shown = isDate(date) ? date : today;
  const d = data.days[shown] ?? { food: [], workouts: [], taken: [], weight: null, notes: null };
  const week: DaySummary[] = [];
  for (let i = 6; i >= 0; i--) {
    const dt = localDate(new Date(Date.parse(`${shown}T12:00:00`) - i * 86_400_000));
    const x = data.days[dt];
    week.push({ date: dt, totals: totals(x?.food ?? []), workouts: x?.workouts.length ?? 0, weight: x?.weight ?? null });
  }
  return { today, date: shown, day: d, totals: totals(d.food), targets: data.targets, weightUnit: data.weightUnit, supplements: data.supplements, week };
}

const fmt = (m: Macros) =>
  `${m.calories ?? "?"} kcal, ${m.protein ?? "?"}g protein, ${m.carbs ?? "?"}g carbs, ${m.fat ?? "?"}g fat${m.fiber !== null ? `, ${m.fiber}g fiber` : ""}`;

/** Today's numbers, sent with each message so the system prompt (and its cache) stays the same. */
export function healthSnapshot(): string {
  fs.mkdirSync(/*turbopackIgnore: true*/ inboxDir(), { recursive: true });
  const s = healthState();
  const t = s.targets;
  const remaining = Object.fromEntries(
    MACRO_KEYS.map((k) => [k, t[k] !== null ? Math.round(((t[k] ?? 0) - (s.totals[k] ?? 0)) * 10) / 10 : null]),
  ) as unknown as Macros;
  const taken = new Set(s.day.taken);
  return `HEALTH LOG (kept by Agent World; today is ${s.today}, America/Indianapolis)
Targets: ${MACRO_KEYS.some((k) => t[k] !== null) ? fmt(t) : "not set yet (offer to help set them)"}
Today so far: ${fmt(s.totals)}${MACRO_KEYS.some((k) => t[k] !== null) ? `; remaining: ${fmt(remaining)}` : ""}
Today's food: ${s.day.food.map((f) => `[${f.id}] ${f.name}${f.amount ? ` (${f.amount})` : ""}: ${f.calories ?? "?"} kcal, ${f.protein ?? "?"}p/${f.carbs ?? "?"}c/${f.fat ?? "?"}f`).join("; ") || "nothing yet"}
Today's workouts: ${s.day.workouts.map((w) => `[${w.id}] ${w.name}${w.minutes ? ` ${w.minutes} min` : ""}${w.details ? `: ${w.details}` : ""}`).join("; ") || "none"}
Weight today: ${s.day.weight ?? "not logged"} ${s.weightUnit}
Supplements: ${s.supplements.map((x) => `${x.name}${x.dose ? ` ${x.dose}` : ""}${x.timing ? ` (${x.timing})` : ""}${taken.has(x.id) ? " ✓ taken today" : ""}`).join("; ") || "none listed"}
Last 7 days: ${s.week.map((w) => `${w.date}: ${w.totals.calories ?? "-"} kcal / ${w.totals.protein ?? "-"}p${w.workouts ? `, ${w.workouts} workout${w.workouts > 1 ? "s" : ""}` : ""}${w.weight ? `, ${w.weight} ${s.weightUnit}` : ""}`).join(" | ")}`;
}


/** How the Health chat logs things. Never changes, so it goes in the system prompt. */
export function healthRules(): string {
  return `HOW TO LOG: create a new JSON file in the inbox/ folder (it already exists) with the Write tool, e.g. inbox/2026-12-14-lunch-1.json (any new name); Agent World applies it within seconds and the page updates. Shape (include only what applies):
{"date":"YYYY-MM-DD (omit for today)","food":[{"name":"Chicken breast, grilled","amount":"200 g","meal":"lunch","calories":330,"protein":62,"carbs":0,"fat":7,"fiber":0,"source":"USDA FoodData Central"}],"workouts":[{"name":"Push day","minutes":60,"details":"Bench 3x8 @185, OHP 3x10 @95"}],"weight":182.4,"taken":["Creatine"],"supplements":[{"name":"Creatine","dose":"5 g","timing":"morning"}],"removeSupplements":["name"],"removeFood":["<id>"],"removeWorkouts":["<id>"],"targets":{"calories":2600,"protein":180,"carbs":300,"fat":80,"fiber":30},"notes":"..."}
- One food item per entry, macros per the amount eaten. When Jack gives macros, use his numbers (source "you" or "label"). When he doesn't, look them up in USDA FoodData Central (free) with WebFetch: https://api.nal.usda.gov/fdc/v1/foods/search?query=<food>&pageSize=5&api_key=DEMO_KEY (it returns JSON; WebFetch or curl both work), pick the result that best matches how it was prepared (e.g. "meat only, cooked, roasted", not breaded) and scale its per-100 g values to the amount; for restaurant or packaged items use the brand's published nutrition page. Say which source and any assumption (e.g. "assumed 6 oz cooked").
- After logging, reply in one or two lines: what you logged, today's totals vs targets, and what's left. Don't restate the whole log.
- To fix a mistake, remove the entry by its [id] and add the corrected one.`;
}
