import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { consumeBottle } from "@/lib/cellar/consume";
import { wineFromRoute } from "@/lib/research/request";

type Context = { params: Promise<{ id: string }> };

/**
 * Marks one bottle of the wine as drunk, now. No body. Answers with the
 * bottle (for the day, rating and note to be changed, or the whole thing
 * undone, through `/api/bottles/:id`) and how many are left in the cellar.
 */
export async function POST(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const found = await wineFromRoute(context);
  if ("response" in found) return found.response;

  const consumed = consumeBottle(found.db, found.wineId);
  if (!consumed.ok) {
    if (consumed.reason === "not-found") return Response.json({ error: "That wine is not on the list." }, { status: 404 });
    return Response.json({ error: "There are no bottles of this wine in the cellar." }, { status: 409 });
  }
  return Response.json({ bottle: consumed.bottle, bottlesInCellar: consumed.bottlesInCellar });
}
