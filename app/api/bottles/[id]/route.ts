import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { changeConsumed, putBackBottle } from "@/lib/cellar/consume";
import { parseConsumedChanges } from "@/lib/cellar/consumed-details";
import { getDb } from "@/lib/db";

type Context = { params: Promise<{ id: string }> };

const NOT_FOUND = "That bottle is not on the list.";

/**
 * Changes a bottle that has been drunk, or undoes the drinking. JSON body:
 * - `{ "consumed": false }` puts the bottle back in the cellar (undo); its
 *   rating and note go with it.
 * - any of `{ "drunkOn": "2026-12-02", "rating": 4, "note": "…" }` changes
 *   the day, the rating (1 to 5, null for none) or the note (null for none).
 */
export async function PATCH(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();

  const { id } = await context.params;
  if (!/^[1-9]\d{0,14}$/.test(id)) return Response.json({ error: NOT_FOUND }, { status: 404 });

  const body: unknown = await request.json().catch(() => undefined);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Send the changes as JSON." }, { status: 400 });
  }
  const { consumed } = body as { consumed?: unknown };

  if (consumed !== undefined) {
    if (consumed !== false) {
      return Response.json({ error: "To mark a bottle as opened, use the wine's own address." }, { status: 400 });
    }
    const back = putBackBottle(getDb(), Number(id));
    if (!back.ok) return Response.json({ error: NOT_FOUND }, { status: 404 });
    return Response.json({ bottle: { id: Number(id), wineId: back.wineId, inCellar: true }, bottlesInCellar: back.bottlesInCellar });
  }

  const parsed = parseConsumedChanges(body);
  if (!parsed.ok) return Response.json({ error: "Some details need another look.", fields: parsed.errors }, { status: 422 });
  if (Object.keys(parsed.changes).length === 0) return Response.json({ error: "Say what to change." }, { status: 400 });

  const changed = changeConsumed(getDb(), Number(id), parsed.changes);
  if (!changed.ok) {
    if (changed.reason === "not-found") return Response.json({ error: NOT_FOUND }, { status: 404 });
    return Response.json({ error: "That bottle is in the cellar, not opened." }, { status: 409 });
  }
  return Response.json({ bottle: changed.bottle, bottlesInCellar: changed.bottlesInCellar });
}
