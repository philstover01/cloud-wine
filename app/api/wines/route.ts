import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { addBottlesByHand } from "@/lib/cellar/manual";
import { getDb } from "@/lib/db";
import { parseWineDetails } from "@/lib/wines/details";
import { ADD_RANGE, parseQuantity } from "@/lib/wines/quantity";

/**
 * Adds bottles of a wine typed in by hand, with no label photo. JSON body:
 * `{ "wine": { producer, name, vintage, … }, "quantity": 2 }` (quantity
 * defaults to one). The wine is matched to one already on the list, or created.
 */
export async function POST(request: Request): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();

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

  const saved = addBottlesByHand(getDb(), { wine: parsed.wine, quantity: quantity.quantity });
  return Response.json(
    {
      wineId: saved.wine.id,
      matched: saved.matched,
      added: saved.added,
      bottlesInCellar: saved.bottlesInCellar,
    },
    { status: 201 },
  );
}
