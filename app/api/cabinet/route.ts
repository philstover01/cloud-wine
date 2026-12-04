import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { addCabinet, cabinetPicture } from "@/lib/cabinet/places";
import { parseName } from "@/lib/cabinet/setup";
import { getDb } from "@/lib/db";

/** The cabinets, their racks and rows, and every bottle in a place (with its wine and status). */
export async function GET(request: Request): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  return Response.json(cabinetPicture(getDb()));
}

/** Adds a cabinet. JSON body: `{ "name": "Wine cabinet" }`. */
export async function POST(request: Request): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
  const name = parseName(body?.name, "cabinet");
  if (!name.ok) return Response.json({ error: name.error, fields: { name: name.error } }, { status: 422 });
  const cabinet = addCabinet(getDb(), name.name);
  return Response.json({ cabinet: { id: cabinet.id, name: cabinet.name } }, { status: 201 });
}
