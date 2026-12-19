"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { getAgent } from "@/lib/agents/registry";
import Console from "@/components/hud/Console";
import { MACRO_KEYS, type FoodEntry, type HealthState, type MacroKey, type Macros } from "@/lib/health/types";

const AGENT_ID = "home-health";

const LABEL: Record<MacroKey, string> = { calories: "Calories", protein: "Protein", carbs: "Carbs", fat: "Fat", fiber: "Fiber" };
const UNIT: Record<MacroKey, string> = { calories: "kcal", protein: "g", carbs: "g", fat: "g", fiber: "g" };
const MEAL_ORDER = ["breakfast", "lunch", "dinner", "snack", null] as const;

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/health", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: res.ok, data: await res.json().catch(() => ({})) };
}

function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const fmtNum = (n: number | null) => (n === null ? "—" : Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * Health: a chat that logs meals, workouts and supplements for you, beside
 * today's macros vs targets, the food log, supplements, and the last 7 days.
 */
export default function Health() {
  const agent = getAgent(AGENT_ID)!;
  const [state, setState] = useState<HealthState | null>(null);
  const [failed, setFailed] = useState(false);
  const [date, setDate] = useState<string | null>(null);
  const [outbox, setOutbox] = useState<{ id: number; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/health${date ? `?date=${date}` : ""}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      setState((await res.json()) as HealthState);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [date]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(load, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  const change = useCallback(
    async (body: Record<string, unknown>) => {
      await post(body);
      await load();
    },
    [load],
  );

  const shown = state?.date ?? null;
  const isToday = state ? state.date === state.today : true;

  return (
    <div className="hud-bg flex min-h-screen flex-col text-cyan-50 xl:h-screen xl:overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-cyan-400/20 px-4 py-2.5">
        <Link href="/" className="hud-label rounded border border-cyan-400/30 px-2.5 py-1.5 hover:bg-cyan-400/10">
          ← Core
        </Link>
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full border border-cyan-300/60 font-mono text-[10px] font-bold">{agent.code}</span>
          <div>
            <h1 className="hud-glow font-mono text-sm font-bold tracking-[0.25em]">HEALTH</h1>
            <p className="text-[11px] text-cyan-200/60">Tell it what you ate or did. It logs macros, looks up what you don&apos;t know, and answers health questions.</p>
          </div>
        </div>
        {shown && (
          <div className="ml-auto flex items-center gap-1.5 font-mono text-xs">
            <button type="button" aria-label="Previous day" onClick={() => setDate(shiftDate(shown, -1))} className="rounded border border-cyan-400/30 px-2 py-1 hover:bg-cyan-400/10">
              ‹
            </button>
            <span className="min-w-[7.5rem] text-center">{isToday ? `TODAY · ${shown}` : shown}</span>
            <button
              type="button"
              aria-label="Next day"
              disabled={isToday}
              onClick={() => setDate(shiftDate(shown, 1) >= state!.today ? null : shiftDate(shown, 1))}
              className="rounded border border-cyan-400/30 px-2 py-1 hover:bg-cyan-400/10 disabled:opacity-30"
            >
              ›
            </button>
            {!isToday && (
              <button type="button" onClick={() => setDate(null)} className="rounded border border-cyan-400/30 px-2 py-1 hover:bg-cyan-400/10">
                Today
              </button>
            )}
          </div>
        )}
      </header>

      {failed && (
        <p className="mx-4 mt-3 rounded border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200" role="alert">
          Can&apos;t reach Agent World&apos;s server. Is it still running?
        </p>
      )}

      <main className="grid grid-cols-[minmax(0,1fr)] min-h-0 flex-1 gap-3 p-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <section className="hud-scroll flex min-h-0 flex-col gap-3 xl:overflow-y-auto xl:pr-1">
          {!state ? (
            <div className="hud-panel p-4">
              <p className="blink font-mono text-xs text-cyan-300/80">▸ Loading…</p>
            </div>
          ) : (
            <>
              <Today state={state} onChange={change} />
              <QuickAdd
                date={isToday ? undefined : state.date}
                onAdded={load}
                onNeedsChat={(text) => setOutbox({ id: Date.now(), text: `Log${isToday ? "" : ` for ${state.date}`}: ${text}` })}
              />
              <FoodLog state={state} onChange={change} />
              <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2">
                <Workouts state={state} onChange={change} />
                <Supplements state={state} onChange={change} />
              </div>
              <Week state={state} onPick={(d) => setDate(d === state.today ? null : d)} />
            </>
          )}
        </section>

        <div className="hud-panel min-h-[520px] xl:min-h-0">
          <Console
            agent={agent}
            busyElsewhere={false}
            onBusyChange={(busy) => {
              if (!busy) void load();
            }}
            outbox={outbox}
            title="Health chat"
            subtitle="Logs for you · Sonnet"
            intro="Tell me what you ate (with or without macros), your workout, your weight, or a supplement you took, and I'll log it. I look up macros from USDA FoodData Central when you don't give them. Ask anything about nutrition, training, recovery or supplements."
            starters={agent.starters}
          />
        </div>
      </main>
    </div>
  );
}

// ---------- Today vs targets ----------

function Today({ state, onChange }: { state: HealthState; onChange: (b: Record<string, unknown>) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const hasTargets = MACRO_KEYS.some((k) => state.targets[k] !== null);

  return (
    <div className="hud-panel p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="hud-label">{state.date === state.today ? "Today vs targets" : `${state.date} vs targets`}</h2>
        <Weight state={state} onChange={onChange} />
        <button type="button" onClick={() => setEditing((v) => !v)} className="ml-auto rounded border border-cyan-400/30 px-2.5 py-1 font-mono text-[10px] font-bold tracking-widest hover:bg-cyan-400/10">
          {editing ? "CLOSE" : "SET TARGETS"}
        </button>
      </div>
      {editing ? (
        <Targets targets={state.targets} onSave={async (t) => (await onChange({ op: "setTargets", targets: t }), setEditing(false))} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {MACRO_KEYS.map((k) => (
              <Bar key={k} name={LABEL[k]} unit={UNIT[k]} value={state.totals[k]} target={state.targets[k]} />
            ))}
          </div>
          {!hasTargets && <p className="mt-3 text-xs text-cyan-100/60">No targets yet. Set them here, or ask the chat to help work them out from your goals.</p>}
        </>
      )}
    </div>
  );
}

function Bar({ name, unit, value, target }: { name: string; unit: string; value: number | null; target: number | null }) {
  const v = value ?? 0;
  const pct = target ? Math.min(100, (v / target) * 100) : 0;
  const over = target !== null && v > target * 1.05;
  const left = target !== null ? Math.round((target - v) * 10) / 10 : null;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs text-cyan-100/70">{name}</span>
        <span className="font-mono text-sm">
          {fmtNum(Math.round(v * 10) / 10)}
          <span className="text-cyan-100/50">{target !== null ? ` / ${fmtNum(target)}` : ""} {unit}</span>
        </span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-cyan-400/10" role="meter" aria-label={name} aria-valuenow={v} aria-valuemin={0} aria-valuemax={target ?? undefined}>
        <div className={`h-full rounded-full ${over ? "bg-amber-400" : "bg-cyan-300"}`} style={{ width: `${pct}%` }} />
      </div>
      <p className={`mt-0.5 font-mono text-[10px] ${over ? "text-amber-300" : "text-cyan-100/50"}`}>
        {left === null ? "no target" : left >= 0 ? `${fmtNum(left)} left` : `${fmtNum(-left)} over`}
      </p>
    </div>
  );
}

function Targets({ targets, onSave }: { targets: Macros; onSave: (t: Record<string, string>) => Promise<void> }) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(MACRO_KEYS.map((k) => [k, targets[k] === null ? "" : String(targets[k])])));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(vals);
      }}
      className="flex flex-wrap items-end gap-3"
    >
      {MACRO_KEYS.map((k) => (
        <label key={k} className="text-xs text-cyan-100/70">
          {LABEL[k]} ({UNIT[k]})
          <input
            inputMode="decimal"
            value={vals[k]}
            onChange={(e) => setVals((v) => ({ ...v, [k]: e.target.value }))}
            className="mt-1 block w-24 rounded border border-cyan-400/30 bg-[#04101f] px-2 py-1.5 font-mono text-sm focus:border-cyan-300/70 focus:outline-none"
          />
        </label>
      ))}
      <button type="submit" className="rounded border border-cyan-300/70 bg-cyan-400/15 px-4 py-2 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/25">
        SAVE
      </button>
    </form>
  );
}

function Weight({ state, onChange }: { state: HealthState; onChange: (b: Record<string, unknown>) => Promise<void> }) {
  const [val, setVal] = useState(state.day.weight === null ? "" : String(state.day.weight));
  const [prev, setPrev] = useState(state.day.weight);
  if (prev !== state.day.weight) {
    setPrev(state.day.weight);
    setVal(state.day.weight === null ? "" : String(state.day.weight));
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onChange({ op: "setWeight", date: state.date, weight: val });
      }}
      className="flex items-center gap-1.5 text-xs text-cyan-100/70"
    >
      <label htmlFor="weight">Weight</label>
      <input
        id="weight"
        inputMode="decimal"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onBlur={() => String(state.day.weight ?? "") !== val && void onChange({ op: "setWeight", date: state.date, weight: val })}
        placeholder="—"
        className="w-16 rounded border border-cyan-400/30 bg-[#04101f] px-2 py-0.5 font-mono text-sm focus:border-cyan-300/70 focus:outline-none"
      />
      <span>{state.weightUnit}</span>
    </form>
  );
}

// ---------- Quick add ----------

function QuickAdd({ date, onAdded, onNeedsChat }: { date?: string; onAdded: () => Promise<void>; onNeedsChat: (text: string) => void }) {
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  return (
    <form
      className="hud-panel space-y-2 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const t = text.trim();
        if (!t) return;
        const { ok, data } = await post({ quick: t, date });
        if (ok && data.needsChat) {
          onNeedsChat(t);
          setNote("No numbers there, so the chat is looking up the macros.");
        } else if (ok) {
          setNote(`Logged ${data.food.name}.`);
          await onAdded();
        } else setNote(data.error ?? "Couldn't add that.");
        setText("");
      }}
    >
      <label htmlFor="quick" className="hud-label block">
        Quick add
      </label>
      <div className="flex gap-2">
        <input
          id="quick"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Greek yogurt 1 cup, 150 cal, 20p 8c 4f   ·   or just: chipotle chicken bowl"
          className="min-w-0 flex-1 rounded border border-cyan-400/30 bg-[#04101f] px-3 py-2 text-sm placeholder:text-cyan-100/35 focus:border-cyan-300/70 focus:outline-none"
        />
        <button type="submit" disabled={!text.trim()} className="rounded border border-cyan-300/70 bg-cyan-400/15 px-4 py-2 font-mono text-[11px] font-bold tracking-widest hover:bg-cyan-400/25 disabled:opacity-40">
          ADD
        </button>
      </div>
      <p className="text-xs text-cyan-100/55">{note ?? "With numbers it logs instantly (no Claude usage). Without them, the chat looks them up."}</p>
    </form>
  );
}

// ---------- Food log ----------

function FoodLog({ state, onChange }: { state: HealthState; onChange: (b: Record<string, unknown>) => Promise<void> }) {
  const groups = MEAL_ORDER.map((m) => ({ meal: m, items: state.day.food.filter((f) => f.meal === m) })).filter((g) => g.items.length);
  return (
    <div className="hud-panel p-4">
      <h2 className="hud-label mb-2">Food log</h2>
      {groups.length === 0 ? (
        <p className="text-sm text-cyan-100/60">Nothing logged{state.date === state.today ? " yet today" : " that day"}.</p>
      ) : (
        <table className="w-full text-xs">
          <thead className="text-cyan-300/70">
            <tr>
              {["", "kcal", "P", "C", "F", "Fib", ""].map((h, i) => (
                <th key={i} className={`py-1 font-normal ${i === 0 ? "text-left" : "pl-2 text-right"}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.meal ?? "other"}>
              <tr>
                <td colSpan={7} className="pt-2 font-mono text-[10px] uppercase tracking-widest text-cyan-300/60">
                  {g.meal ?? "other"}
                </td>
              </tr>
              {g.items.map((f) => (
                <FoodRow key={f.id} f={f} onRemove={() => onChange({ op: "removeFood", date: state.date, id: f.id })} />
              ))}
            </tbody>
          ))}
          <tfoot>
            <tr className="border-t border-cyan-400/30 font-mono">
              <td className="py-1.5 text-cyan-100/70">Total</td>
              {(["calories", "protein", "carbs", "fat", "fiber"] as const).map((k) => (
                <td key={k} className="py-1.5 pl-2 text-right">
                  {fmtNum(state.totals[k])}
                </td>
              ))}
              <td />
            </tr>
          </tfoot>
        </table>
      )}
    </div>
  );
}

function FoodRow({ f, onRemove }: { f: FoodEntry; onRemove: () => void }) {
  return (
    <tr className="border-t border-cyan-400/10 align-top">
      <td className="py-1.5 pr-2">
        {f.name}
        {f.amount && <span className="text-cyan-100/55"> · {f.amount}</span>}
        {f.source && <span className="block text-[10px] text-cyan-100/40">{f.source}</span>}
      </td>
      {(["calories", "protein", "carbs", "fat", "fiber"] as const).map((k) => (
        <td key={k} className="py-1.5 pl-2 text-right font-mono">
          {fmtNum(f[k])}
        </td>
      ))}
      <td className="py-1.5 pl-2 text-right">
        <button type="button" aria-label={`Remove ${f.name}`} onClick={onRemove} className="text-cyan-100/40 hover:text-rose-300">
          ✕
        </button>
      </td>
    </tr>
  );
}

// ---------- Workouts ----------

function Workouts({ state, onChange }: { state: HealthState; onChange: (b: Record<string, unknown>) => Promise<void> }) {
  const [name, setName] = useState("");
  const [minutes, setMinutes] = useState("");
  const [details, setDetails] = useState("");
  return (
    <div className="hud-panel p-4">
      <h2 className="hud-label mb-2">Workouts</h2>
      {state.day.workouts.length === 0 ? (
        <p className="mb-2 text-sm text-cyan-100/60">None logged.</p>
      ) : (
        <ul className="mb-3 space-y-1.5 text-sm">
          {state.day.workouts.map((w) => (
            <li key={w.id} className="flex gap-2">
              <div className="min-w-0 flex-1">
                <span className="font-semibold">{w.name}</span>
                {w.minutes !== null && <span className="text-cyan-100/60"> · {fmtNum(w.minutes)} min</span>}
                {w.details && <p className="whitespace-pre-wrap text-xs text-cyan-100/65">{w.details}</p>}
              </div>
              <button type="button" aria-label={`Remove ${w.name}`} onClick={() => onChange({ op: "removeWorkout", date: state.date, id: w.id })} className="text-xs text-cyan-100/40 hover:text-rose-300">
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          await onChange({ op: "addWorkout", date: state.date, workout: { name, minutes, details } });
          setName("");
          setMinutes("");
          setDetails("");
        }}
        className="space-y-1.5"
      >
        <div className="flex gap-1.5">
          <input aria-label="Workout" value={name} onChange={(e) => setName(e.target.value)} placeholder="Push day, run…" className="min-w-0 flex-1 rounded border border-cyan-400/30 bg-[#04101f] px-2 py-1.5 text-sm placeholder:text-cyan-100/35 focus:outline-none" />
          <input aria-label="Minutes" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} placeholder="min" className="w-14 rounded border border-cyan-400/30 bg-[#04101f] px-2 py-1.5 font-mono text-sm placeholder:text-cyan-100/35 focus:outline-none" />
        </div>
        <div className="flex gap-1.5">
          <input aria-label="Details" value={details} onChange={(e) => setDetails(e.target.value)} placeholder="Bench 3x8 @185…" className="min-w-0 flex-1 rounded border border-cyan-400/30 bg-[#04101f] px-2 py-1.5 text-sm placeholder:text-cyan-100/35 focus:outline-none" />
          <button type="submit" disabled={!name.trim()} className="rounded border border-cyan-400/40 px-3 font-mono text-[10px] font-bold tracking-widest hover:bg-cyan-400/10 disabled:opacity-40">
            ADD
          </button>
        </div>
      </form>
    </div>
  );
}

// ---------- Supplements ----------

function Supplements({ state, onChange }: { state: HealthState; onChange: (b: Record<string, unknown>) => Promise<void> }) {
  const [name, setName] = useState("");
  const [dose, setDose] = useState("");
  const [edit, setEdit] = useState(false);
  const taken = new Set(state.day.taken);
  return (
    <div className="hud-panel p-4">
      <div className="mb-2 flex items-center">
        <h2 className="hud-label">Supplements</h2>
        {state.supplements.length > 0 && (
          <button type="button" onClick={() => setEdit((v) => !v)} className="ml-auto text-xs text-cyan-100/50 hover:text-cyan-100">
            {edit ? "Done" : "Edit"}
          </button>
        )}
      </div>
      {state.supplements.length === 0 ? (
        <p className="mb-2 text-sm text-cyan-100/60">Add what you take and tick it off each day.</p>
      ) : (
        <ul className="mb-3 space-y-1 text-sm">
          {state.supplements.map((s) => (
            <li key={s.id} className="flex items-center gap-2">
              <label className="flex flex-1 cursor-pointer items-center gap-2">
                <input type="checkbox" checked={taken.has(s.id)} onChange={() => onChange({ op: "toggleTaken", date: state.date, id: s.id })} className="accent-cyan-300" />
                <span className={taken.has(s.id) ? "text-cyan-100/60 line-through" : ""}>{s.name}</span>
                {(s.dose || s.timing) && <span className="text-xs text-cyan-100/50">{[s.dose, s.timing].filter(Boolean).join(" · ")}</span>}
              </label>
              {edit && (
                <button type="button" aria-label={`Remove ${s.name}`} onClick={() => onChange({ op: "removeSupplement", id: s.id })} className="text-xs text-cyan-100/40 hover:text-rose-300">
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          await onChange({ op: "addSupplement", supplement: { name, dose } });
          setName("");
          setDose("");
        }}
        className="flex gap-1.5"
      >
        <input aria-label="Supplement" value={name} onChange={(e) => setName(e.target.value)} placeholder="Creatine" className="min-w-0 flex-1 rounded border border-cyan-400/30 bg-[#04101f] px-2 py-1.5 text-sm placeholder:text-cyan-100/35 focus:outline-none" />
        <input aria-label="Dose" value={dose} onChange={(e) => setDose(e.target.value)} placeholder="5 g" className="w-16 rounded border border-cyan-400/30 bg-[#04101f] px-2 py-1.5 text-sm placeholder:text-cyan-100/35 focus:outline-none" />
        <button type="submit" disabled={!name.trim()} className="rounded border border-cyan-400/40 px-3 font-mono text-[10px] font-bold tracking-widest hover:bg-cyan-400/10 disabled:opacity-40">
          ADD
        </button>
      </form>
    </div>
  );
}

// ---------- Last 7 days ----------

function Week({ state, onPick }: { state: HealthState; onPick: (date: string) => void }) {
  const target = state.targets.calories;
  const max = Math.max(target ?? 0, ...state.week.map((d) => d.totals.calories ?? 0), 1);
  const logged = state.week.filter((d) => d.totals.calories !== null);
  const avg = (k: MacroKey) => {
    const xs = state.week.map((d) => d.totals[k]).filter((x): x is number => x !== null);
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  };
  const weights = state.week.filter((d) => d.weight !== null);
  const trend = weights.length >= 2 ? Math.round((weights.at(-1)!.weight! - weights[0].weight!) * 10) / 10 : null;
  return (
    <div className="hud-panel p-4">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="hud-label">Last 7 days</h2>
        <span className="text-xs text-cyan-100/60">
          {logged.length ? `Avg on logged days: ${avg("calories")} kcal · ${avg("protein")}g protein` : "No food logged this week yet."}
          {trend !== null && ` · Weight ${trend > 0 ? "+" : ""}${trend} ${state.weightUnit}`}
          {(() => {
            const n = state.week.reduce((a, d) => a + d.workouts, 0);
            return ` · ${n} workout${n === 1 ? "" : "s"}`;
          })()}
        </span>
      </div>
      <div className="relative flex h-28 items-end gap-2">
        {target !== null && (
          <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-amber-300/50" style={{ bottom: `${(target / max) * 100}%` }}>
            <span className="absolute -top-4 right-0 font-mono text-[9px] text-amber-300/80">target {target}</span>
          </div>
        )}
        {state.week.map((d) => {
          const cal = d.totals.calories ?? 0;
          const active = d.date === state.date;
          return (
            <button
              key={d.date}
              type="button"
              onClick={() => onPick(d.date)}
              title={`${d.date}: ${d.totals.calories ?? 0} kcal, ${d.totals.protein ?? 0}g protein${d.workouts ? `, ${d.workouts} workout(s)` : ""}`}
              className="flex h-full flex-1 flex-col items-center justify-end gap-1"
            >
              <span className="font-mono text-[9px] text-cyan-100/60">{d.totals.calories !== null ? Math.round(cal) : ""}</span>
              <div className={`w-full max-w-10 rounded-t ${active ? "bg-cyan-300" : "bg-cyan-400/40"}`} style={{ height: `${(cal / max) * 80}%`, minHeight: cal ? 3 : 0 }} />
            </button>
          );
        })}
      </div>
      <div className="mt-1 flex gap-2">
        {state.week.map((d) => (
          <span key={d.date} className={`flex-1 text-center font-mono text-[9px] ${d.date === state.date ? "text-cyan-200" : "text-cyan-100/45"}`}>
            {new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })}
            {d.workouts > 0 && <span className="block text-emerald-300">●</span>}
          </span>
        ))}
      </div>
    </div>
  );
}
