import fs from "node:fs";
import path from "node:path";
import { connection } from "next/server";
import { companyDir, isSymbol, modelFile, modelVersions } from "@/lib/server/models";

/** Downloads the built workbook (?kind=thesis for the thesis copy, ?name=<SYM>_Model_vN.xlsx for a catalyst version). */
export async function GET(request: Request, { params }: RouteContext<"/api/models/[symbol]/file">) {
  await connection();
  const { symbol } = await params;
  if (!isSymbol(symbol)) return new Response("Unknown company.", { status: 404 });
  const q = new URL(request.url).searchParams;
  const name = q.get("name");
  if (name && !modelVersions(symbol).includes(name)) return new Response("Unknown version.", { status: 404 });
  const file = name ? path.join(companyDir(symbol), name) : modelFile(symbol, q.get("kind") === "thesis" ? "thesis" : "model");
  let data: Buffer;
  try {
    data = fs.readFileSync(/*turbopackIgnore: true*/ file);
  } catch {
    return new Response("Not built yet.", { status: 404 });
  }
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${path.basename(file)}"`,
      "Cache-Control": "no-store",
    },
  });
}
