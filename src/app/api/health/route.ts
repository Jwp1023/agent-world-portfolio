import { connection } from "next/server";
import { applyChange, healthState, isDate, parseQuickFood, type Change } from "@/lib/server/health";

/** The health log for one day (?date=YYYY-MM-DD, default today) plus the last 7 days. */
export async function GET(request: Request) {
  await connection();
  const date = new URL(request.url).searchParams.get("date");
  return Response.json(healthState(isDate(date) ? date : undefined));
}

const OPS = new Set(["addFood", "removeFood", "addWorkout", "removeWorkout", "toggleTaken", "addSupplement", "removeSupplement", "setTargets", "setWeight"]);

/**
 * Edits from the page. Either a change ({ op, ... }) or a quick add
 * ({ quick: "Greek yogurt 1 cup, 150 cal, 20p 8c 4f", date }) parsed by plain
 * code. A quick add with no numbers returns { needsChat: true } so the page
 * can hand it to the Health chat to look up.
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof body.quick === "string") {
    const food = parseQuickFood(body.quick.slice(0, 300));
    if (!food) return Response.json({ needsChat: true });
    applyChange({ op: "addFood", date: isDate(body.date) ? body.date : undefined, food: { ...food } });
    return Response.json({ ok: true, food });
  }
  if (typeof body.op !== "string" || !OPS.has(body.op)) return Response.json({ error: "Unknown change." }, { status: 400 });
  if (!applyChange(body as unknown as Change)) return Response.json({ error: "That entry needs a name." }, { status: 400 });
  return Response.json({ ok: true });
}
