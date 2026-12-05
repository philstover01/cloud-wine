import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { placeRun } from "@/lib/cabinet/places";
import { PLACE_PROBLEMS } from "@/lib/cabinet/route-words";
import { parsePosition } from "@/lib/cabinet/setup";
import { getDb } from "@/lib/db";
import { MAX_ADD_QUANTITY } from "@/lib/wines/quantity";

/**
 * Several bottles added together, put in consecutive places from the one
 * chosen. JSON body: `{ "bottleIds": [4, 5, 6], "rowId": 12, "across": 1, "depth": 1 }`
 * (across and depth null for a bin). Bottles past a taken place or the end of
 * the row are left with no place; `stopped` says why ("taken", "row-end" or
 * "full") and `rowNumber` which row, so the rest can be placed by hand.
 */
export async function POST(request: Request): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const body = (await request.json().catch(() => null)) as { bottleIds?: unknown } | null;
  const ids = body && typeof body === "object" ? body.bottleIds : null;
  const valid =
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.length <= MAX_ADD_QUANTITY &&
    ids.every((id) => typeof id === "number" && Number.isInteger(id) && id > 0) &&
    new Set(ids).size === ids.length;
  if (!valid) return Response.json({ error: "Say which bottles to place." }, { status: 400 });
  const position = parsePosition(body);
  if (!position) return Response.json({ error: "Say which place: a row, and a slot in it." }, { status: 400 });

  const run = placeRun(getDb(), ids as number[], position.rowId, position.slot);
  if (!run.ok) {
    const status = run.reason === "not-found" ? 404 : run.reason === "no-such-place" ? 422 : 409;
    return Response.json({ error: PLACE_PROBLEMS[run.reason], reason: run.reason }, { status });
  }
  return Response.json({ placed: run.placed, stopped: run.stopped, rowNumber: run.rowNumber });
}
