import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { addBottlesByHand } from "@/lib/cellar/manual";
import { getDb } from "@/lib/db";
import { queueResearchForNewWines } from "@/lib/research/queue";
import { parseWineDetails } from "@/lib/wines/details";
import { ADD_RANGE, parseQuantity } from "@/lib/wines/quantity";

/**
 * Adds bottles of a wine typed in by hand, with no label photo. JSON body:
 * `{ "wine": { producer, name, vintage, … }, "quantity": 2 }` (quantity
 * defaults to one). The wine is matched to one already on the list, or created.
 */
export async function POST(request: Request): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();

  const body = (await request.json().catch(() => null)) as { wine?: unknown; quantity?: unknown } | null;
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Send the wine as JSON." }, { status: 400 });
  }

  const parsed = parseWineDetails(body.wine);
  const quantity = parseQuantity(body.quantity ?? 1, ADD_RANGE);
  if (!parsed.ok || !quantity.ok) {
    return Response.json(
      {
        error: "Some details need another look.",
        fields: parsed.ok ? {} : parsed.errors,
        ...(quantity.ok ? {} : { quantity: quantity.error }),
      },
      { status: 422 },
    );
  }

  const db = getDb();
  const saved = addBottlesByHand(db, { wine: parsed.wine, quantity: quantity.quantity });
  // A wine new to the list gets its drinking window researched in the background.
  queueResearchForNewWines(db, saved, { createdBy: account.id });
  return Response.json(
    {
      wineId: saved.wine.id,
      matched: saved.matched,
      added: saved.added,
      bottleIds: saved.bottleIds,
      bottlesInCellar: saved.bottlesInCellar,
    },
    { status: 201 },
  );
}
