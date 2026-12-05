import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { addMoreOfWine } from "@/lib/cellar/manual";
import { wineFromRoute } from "@/lib/research/request";
import { ADD_RANGE, parseQuantity } from "@/lib/wines/quantity";

type Context = { params: Promise<{ id: string }> };

/**
 * "Add more of this wine": more bottles of a wine already on the list, with
 * no photo. JSON body: `{ "quantity": 3 }` (1 to 99). Answers with the new
 * bottles, so each can be given a place, and the wine's count in the cellar.
 */
export async function POST(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const found = await wineFromRoute(context);
  if ("response" in found) return found.response;

  const body = (await request.json().catch(() => null)) as { quantity?: unknown } | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Say how many bottles to add." }, { status: 400 });
  }
  const count = parseQuantity(body.quantity ?? "", ADD_RANGE);
  if (!count.ok) return Response.json({ error: "Some details need another look.", quantity: count.error }, { status: 422 });

  const added = addMoreOfWine(found.db, found.wineId, count.quantity);
  if (!added.ok) return Response.json({ error: "That wine is not on the list." }, { status: 404 });
  return Response.json(
    { wineId: found.wineId, added: added.added, bottleIds: added.bottleIds, bottlesInCellar: added.bottlesInCellar },
    { status: 201 },
  );
}
