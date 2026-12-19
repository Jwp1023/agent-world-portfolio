import { connection } from "next/server";
import { readDossier } from "@/lib/server/hive";
import { getPitchCompany, removePitchCompany } from "@/lib/server/pitch";
import { isSymbol } from "@/lib/server/tickers";

/** The company's shared dossier (what every agent knows about it). */
export async function GET(_request: Request, { params }: RouteContext<"/api/pitch/[symbol]">) {
  await connection();
  const { symbol } = await params;
  if (!isSymbol(symbol) || !getPitchCompany(symbol)) return Response.json({ error: "Unknown company." }, { status: 404 });
  return Response.json({ dossier: readDossier(symbol) });
}

/** Removes a company's chat tab and watchlist row (its shared dossier stays). */
export async function DELETE(_request: Request, { params }: RouteContext<"/api/pitch/[symbol]">) {
  const { symbol } = await params;
  if (!isSymbol(symbol) || !removePitchCompany(symbol)) return Response.json({ error: "Unknown company." }, { status: 404 });
  return Response.json({ ok: true });
}
