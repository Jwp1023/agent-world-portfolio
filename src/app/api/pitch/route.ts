import { connection } from "next/server";
import { addPitchCompany, watchlist } from "@/lib/server/pitch";
import { resolveInput, secCompanies } from "@/lib/server/ticker-data";

/** The watchlist: one row per company chat, with price and upcoming catalysts. */
export async function GET() {
  await connection();
  return Response.json({ companies: await watchlist() });
}

/** { text } or { symbol } opens a company chat (and puts it on the watchlist). */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const text = typeof body.symbol === "string" ? body.symbol.toUpperCase() : typeof body.text === "string" ? body.text.slice(0, 500) : "";
  const r = resolveInput(text, await secCompanies());
  if (r.kind === "none") return Response.json({ error: r.message }, { status: 400 });
  if (r.kind === "choose") return Response.json({ choices: r.choices });
  return Response.json({ company: addPitchCompany(r.symbol, r.name), angle: r.angle });
}
