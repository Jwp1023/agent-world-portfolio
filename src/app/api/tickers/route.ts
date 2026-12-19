import { connection } from "next/server";
import { addCompany, tickersState } from "@/lib/server/tickers";
import { resolveInput, secCompanies } from "@/lib/server/ticker-data";

/** Saved companies (one tab each). */
export async function GET() {
  await connection();
  return Response.json(tickersState());
}

/**
 * { text: "NVDA is data center growth peaking?" } adds a company and starts
 * its Quick brief. Works out the ticker with plain code; if the name is
 * ambiguous it answers with choices, and { symbol, angle } picks one.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const list = await secCompanies();
  let text = typeof body.text === "string" ? body.text.slice(0, 2_000) : "";
  if (typeof body.symbol === "string") {
    text = `${body.symbol.toUpperCase()} ${typeof body.angle === "string" ? body.angle : ""}`.slice(0, 2_000);
  }
  const r = resolveInput(text, list);
  if (r.kind === "none") return Response.json({ error: r.message }, { status: 400 });
  if (r.kind === "choose") return Response.json({ choices: r.choices, angle: r.angle });
  const company = addCompany({ symbol: r.symbol, name: r.name, cik: r.cik, angle: r.angle });
  return Response.json({ company, note: r.note ?? null });
}
