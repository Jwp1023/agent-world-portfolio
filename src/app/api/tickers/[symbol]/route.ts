import { connection } from "next/server";
import { companyDetail, enqueue, getCompany, isSymbol, refreshData, removeCompany, setAngle } from "@/lib/server/tickers";

/** One company: numbers, briefs, and run status. */
export async function GET(_request: Request, { params }: RouteContext<"/api/tickers/[symbol]">) {
  await connection();
  const { symbol } = await params;
  const detail = isSymbol(symbol) ? companyDetail(symbol) : null;
  if (!detail) return Response.json({ error: "Unknown ticker." }, { status: 404 });
  return Response.json(detail);
}

/** { action: "quick" | "deep" | "numbers" } or { angle }. */
export async function POST(request: Request, { params }: RouteContext<"/api/tickers/[symbol]">) {
  const { symbol } = await params;
  if (!isSymbol(symbol) || !getCompany(symbol)) return Response.json({ error: "Unknown ticker." }, { status: 404 });
  const body = await request.json().catch(() => ({}));
  if (body.action === "quick" || body.action === "deep") {
    enqueue(symbol, body.action);
  } else if (body.action === "numbers") {
    await refreshData(symbol);
  } else if (typeof body.angle === "string") {
    setAngle(symbol, body.angle.slice(0, 2_000));
  } else {
    return Response.json({ error: "Nothing to do." }, { status: 400 });
  }
  return Response.json({ ok: true });
}

/** Removes a company and its saved briefs. */
export async function DELETE(_request: Request, { params }: RouteContext<"/api/tickers/[symbol]">) {
  const { symbol } = await params;
  if (!isSymbol(symbol) || !removeCompany(symbol)) return Response.json({ error: "Unknown ticker." }, { status: 404 });
  return Response.json({ ok: true });
}
