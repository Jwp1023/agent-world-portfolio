import { connection } from "next/server";
import { addContact, networkState } from "@/lib/server/network";

/** All networking contacts with their research and stage. */
export async function GET() {
  await connection();
  return Response.json(networkState());
}

/** { name, email, firm?, source?, goal? } adds a person and starts researching them. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return Response.json({ error: "Add a name and a valid email." }, { status: 400 });
  }
  const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : undefined);
  const contact = addContact({ name: name.slice(0, 120), email: email.slice(0, 200), firm: text(body.firm), source: text(body.source), goal: text(body.goal) });
  return Response.json({ contact });
}
