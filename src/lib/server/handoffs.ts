/**
 * Handoffs: agents ask each other for work by writing a small JSON file in
 * hive/requests/. Plain code picks them up every few seconds. Cheap work
 * (a Quick brief) starts right away; anything expensive waits for Jack's OK.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getAgent } from "../agents/registry";
import { log } from "./bus";
import { recordActivity, requestsDir } from "./hive";
import { addModelCompany, enqueue as enqueueModel, getModelCompany } from "./models";
import { systemDir } from "./paths";
import { addCompany, enqueue as enqueueTicker, getCompany } from "./tickers";
import { secCompanies } from "./ticker-data";

export const ACTIONS = {
  "ticker.quick": { label: "Quick brief (Ticker Lookup, Sonnet)", auto: true },
  "ticker.deep": { label: "Deep brief (Ticker Lookup, Opus)", auto: false },
  "model.start": { label: "Start a model: filings + plan (Model Builder, Opus)", auto: false },
  "model.build": { label: "Build the model (Model Builder, Opus, long)", auto: false },
  "model.thesis": { label: "Build the thesis shell into a model copy, inputs left for Jack (Model Builder, Opus)", auto: false },
} as const;

export type Action = keyof typeof ACTIONS;

export interface Handoff {
  id: string;
  from: string;
  action: Action;
  symbol: string;
  note: string | null;
  at: number;
  status: "pending" | "done" | "declined" | "failed";
  result: string | null;
}

function store(): string {
  return path.join(systemDir(), "handoffs.json");
}

function load(): Handoff[] {
  try {
    return JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ store(), "utf8")) as Handoff[];
  } catch {
    return [];
  }
}

function save(list: Handoff[]): void {
  fs.mkdirSync(/*turbopackIgnore: true*/ path.dirname(store()), { recursive: true });
  fs.writeFileSync(/*turbopackIgnore: true*/ `${store()}.tmp`, JSON.stringify(list.slice(0, 200), null, 2));
  fs.renameSync(/*turbopackIgnore: true*/ `${store()}.tmp`, store());
}

export function listHandoffs(): { pending: Handoff[]; recent: Handoff[]; labels: Record<string, string> } {
  const list = load();
  return {
    pending: list.filter((h) => h.status === "pending"),
    recent: list.filter((h) => h.status !== "pending").slice(0, 10),
    labels: Object.fromEntries(Object.entries(ACTIONS).map(([k, v]) => [k, v.label])),
  };
}

/** Reads new request files, records them, and starts the automatic ones. */
export async function pollRequests(): Promise<void> {
  let names: string[] = [];
  try {
    names = fs.readdirSync(/*turbopackIgnore: true*/ requestsDir()).filter((n) => n.endsWith(".json"));
  } catch {
    return;
  }
  for (const name of names) {
    const file = path.join(requestsDir(), name);
    let raw: Record<string, unknown> = {};
    try {
      raw = JSON.parse(fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8"));
    } catch {
      // Half-written: try again next time, unless it's old.
      try {
        if (Date.now() - fs.statSync(/*turbopackIgnore: true*/ file).mtimeMs < 60_000) continue;
      } catch {
        continue;
      }
    }
    fs.rmSync(/*turbopackIgnore: true*/ file, { force: true });
    const action = String(raw.action ?? "") as Action;
    const symbol = String(raw.symbol ?? "").toUpperCase().replace(".", "-").trim();
    const from = String(raw.from ?? "unknown");
    if (!(action in ACTIONS) || !/^[A-Z0-9]{1,6}(?:-[A-Z0-9]{1,3})?$/.test(symbol)) {
      log("warn", `Ignored a handoff request from ${getAgent(from)?.name ?? from}: unknown action or ticker`);
      continue;
    }
    // Same request already waiting: don't ask twice.
    const list = load();
    if (list.some((h) => h.status === "pending" && h.action === action && h.symbol === symbol)) continue;
    const h: Handoff = {
      id: randomBytes(5).toString("hex"),
      from,
      action,
      symbol,
      note: typeof raw.note === "string" ? raw.note.slice(0, 500) : null,
      at: Date.now(),
      status: "pending",
      result: null,
    };
    save([h, ...list]);
    const who = getAgent(from)?.name ?? from;
    if (ACTIONS[action].auto) {
      await decide(h.id, true);
    } else {
      log("info", `${who} asks: ${ACTIONS[action].label} for ${symbol}. Waiting for your OK.`);
      recordActivity(from, `asked for ${ACTIONS[action].label} on ${symbol} (waiting for Jack)`, symbol);
    }
  }
}

/** Approves (runs) or declines a handoff. */
export async function decide(id: string, approve: boolean): Promise<Handoff | null> {
  const list = load();
  const h = list.find((x) => x.id === id);
  if (!h || h.status !== "pending") return h ?? null;
  if (!approve) {
    h.status = "declined";
    save(list);
    return h;
  }
  try {
    h.result = await run(h);
    h.status = "done";
  } catch (err) {
    h.status = "failed";
    h.result = err instanceof Error ? err.message : "Something went wrong.";
  }
  save(list);
  recordActivity(h.from, `${ACTIONS[h.action].label} on ${h.symbol}: ${h.status}${h.result ? ` (${h.result})` : ""}`, h.symbol);
  return h;
}

async function lookup(symbol: string): Promise<{ name: string; cik: number | null }> {
  const hit = (await secCompanies())?.find((c) => c.ticker === symbol);
  return { name: hit?.title ?? symbol, cik: hit?.cik ?? null };
}

async function run(h: Handoff): Promise<string> {
  const { symbol } = h;
  switch (h.action) {
    case "ticker.quick":
    case "ticker.deep": {
      if (!getCompany(symbol)) {
        const { name, cik } = await lookup(symbol);
        addCompany({ symbol, name, cik, angle: null });
      }
      enqueueTicker(symbol, h.action === "ticker.quick" ? "quick" : "deep");
      return "started";
    }
    case "model.start": {
      const { name, cik } = await lookup(symbol);
      if (cik === null) throw new Error(`${symbol} isn't an SEC filer`);
      addModelCompany({ symbol, name, cik });
      return "filings and plan started";
    }
    case "model.build":
    case "model.thesis": {
      const c = getModelCompany(symbol);
      if (!c) throw new Error("No model started for this company yet");
      if (h.action === "model.build" && !c.plannedAt) throw new Error("The model plan isn't ready yet");
      if (h.action === "model.thesis" && !c.builtAt) throw new Error("The model isn't built yet");
      enqueueModel(symbol, h.action === "model.build" ? "build" : "thesis");
      return "started";
    }
  }
}

const g = globalThis as typeof globalThis & { __agentWorldHandoffs?: ReturnType<typeof setInterval> };

export function startHandoffs(): void {
  if (g.__agentWorldHandoffs) return;
  g.__agentWorldHandoffs = setInterval(() => void pollRequests().catch(() => {}), 8_000);
}
