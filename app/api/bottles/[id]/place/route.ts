import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { assignPlace, freePlace } from "@/lib/cabinet/places";
import { PLACE_PROBLEMS, parseId } from "@/lib/cabinet/route-words";
import { parsePosition } from "@/lib/cabinet/setup";
import { getBottle, getDb } from "@/lib/db";

type Context = { params: Promise<{ id: string }> };

/**
 * Puts a bottle in the cellar in a place in the cabinet, or moves it there.
 * JSON body: `{ "rowId": 12, "across": 1, "depth": 2 }` (across and depth null for a bin).
 */
export async function PUT(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const id = parseId((await context.params).id);
  if (id === null) return Response.json({ error: PLACE_PROBLEMS["not-found"] }, { status: 404 });
  const position = parsePosition(await request.json().catch(() => null));
  if (!position) return Response.json({ error: "Say which place: a row, and a slot in it." }, { status: 400 });
  const assigned = assignPlace(getDb(), id, position.rowId, position.slot);
  if (!assigned.ok) {
    const status = assigned.reason === "not-found" ? 404 : assigned.reason === "no-such-place" ? 422 : 409;
    return Response.json({ error: PLACE_PROBLEMS[assigned.reason], reason: assigned.reason }, { status });
  }
  return Response.json({ place: { bottleId: id, rowId: position.rowId, ...position.slot, address: assigned.address } });
}

/** Takes a bottle out of its place; it stays in the cellar. */
export async function DELETE(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const id = parseId((await context.params).id);
  const db = getDb();
  if (id === null || !getBottle(db, id)) return Response.json({ error: PLACE_PROBLEMS["not-found"] }, { status: 404 });
  freePlace(db, id);
  return Response.json({ place: null });
}
