import { connection } from "next/server";
import { enqueue, getModelCompany, isSymbol, modelDetail, removeModelCompany } from "@/lib/server/models";

/** One company: plan, filings, delivery notes, and status. */
export async function GET(_request: Request, { params }: RouteContext<"/api/models/[symbol]">) {
  await connection();
  const { symbol } = await params;
  const detail = isSymbol(symbol) ? modelDetail(symbol) : null;
  if (!detail) return Response.json({ error: "Unknown company." }, { status: 404 });
  return Response.json(detail);
}

/** { action: "gather" | "plan" | "build" | "thesis" } runs that step. */
export async function POST(request: Request, { params }: RouteContext<"/api/models/[symbol]">) {
  const { symbol } = await params;
  if (!isSymbol(symbol) || !getModelCompany(symbol)) return Response.json({ error: "Unknown company." }, { status: 404 });
  const body = await request.json().catch(() => ({}));
  if (!["gather", "plan", "build", "thesis"].includes(body.action)) return Response.json({ error: "Nothing to do." }, { status: 400 });
  enqueue(symbol, body.action);
  return Response.json({ ok: true });
}

/** Removes the tab (files stay in ~/AgentWorld/office-model/models/). */
export async function DELETE(_request: Request, { params }: RouteContext<"/api/models/[symbol]">) {
  const { symbol } = await params;
  if (!isSymbol(symbol) || !removeModelCompany(symbol)) return Response.json({ error: "Unknown company." }, { status: 404 });
  return Response.json({ ok: true });
}
