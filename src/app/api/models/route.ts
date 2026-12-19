import { connection } from "next/server";
import { addModelCompany, modelsState } from "@/lib/server/models";
import { resolveInput, secCompanies } from "@/lib/server/ticker-data";

/** Companies with models (one tab each), plus setup status. */
export async function GET() {
  await connection();
  return Response.json(await modelsState());
}

/** { text: "HSY" } or { symbol } adds a company: filings are gathered, then a plan is written. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const list = await secCompanies();
  const text = typeof body.symbol === "string" ? body.symbol.toUpperCase() : typeof body.text === "string" ? body.text.slice(0, 500) : "";
  const r = resolveInput(text, list);
  if (r.kind === "none") return Response.json({ error: r.message }, { status: 400 });
  if (r.kind === "choose") return Response.json({ choices: r.choices });
  if (r.cik === null) return Response.json({ error: `${r.symbol} isn't an SEC filer, so there are no 10-K/10-Q filings to build from.` }, { status: 400 });
  return Response.json({ company: addModelCompany({ symbol: r.symbol, name: r.name, cik: r.cik }) });
}
