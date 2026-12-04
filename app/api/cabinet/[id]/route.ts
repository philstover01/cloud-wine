import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { changeCabinetName, removeCabinet } from "@/lib/cabinet/places";
import { parseName } from "@/lib/cabinet/setup";
import { getDb } from "@/lib/db";
import { inUseWords, parseId } from "@/lib/cabinet/route-words";

type Context = { params: Promise<{ id: string }> };

const NOT_FOUND = "That cabinet is not set up here.";

/** Renames a cabinet. JSON body: `{ "name": "Garage cabinet" }`. */
export async function PATCH(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const id = parseId((await context.params).id);
  if (id === null) return Response.json({ error: NOT_FOUND }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
  const name = parseName(body?.name, "cabinet");
  if (!name.ok) return Response.json({ error: name.error, fields: { name: name.error } }, { status: 422 });
  if (!changeCabinetName(getDb(), id, name.name)) return Response.json({ error: NOT_FOUND }, { status: 404 });
  return Response.json({ cabinet: { id, name: name.name } });
}

/**
 * Removes a cabinet and its racks. While bottles have their place in it, only
 * with `?confirm=1`; they stay in the cellar with no place.
 */
export async function DELETE(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const id = parseId((await context.params).id);
  if (id === null) return Response.json({ error: NOT_FOUND }, { status: 404 });
  const confirmed = new URL(request.url).searchParams.get("confirm") === "1";
  const removed = removeCabinet(getDb(), id, confirmed);
  if (!removed.ok) {
    if (removed.reason === "not-found") return Response.json({ error: NOT_FOUND }, { status: 404 });
    return Response.json({ error: inUseWords(removed.bottles, "cabinet"), bottles: removed.bottles }, { status: 409 });
  }
  return Response.json({ removed: true, unplaced: removed.unplaced });
}
