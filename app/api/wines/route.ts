import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { addBottlesByHand } from "@/lib/cellar/manual";
import { getDb } from "@/lib/db";
import { queueResearchForNewWines } from "@/lib/research/queue";
import { parsePaid } from "@/lib/value/money";
import { parseWineDetails } from "@/lib/wines/details";
import { ADD_RANGE, parseQuantity } from "@/lib/wines/quantity";

/**
 * Adds bottles of a wine typed in by hand, with no label photo. JSON body:
 * `{ "wine": { producer, name, vintage, … }, "quantity": 2 }` (quantity
 * defaults to one), and optionally `"paid": 24.5`, what each bottle cost in
 * US dollars. `"existing": true` uses bottles already in the cellar with no
 * place first, as for a photo (`POST /api/bottles`). The wine is matched to
 * one already on the list, or created.
 */
export async function POST(request: Request): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();

  const body = (await request.json().catch(() => null)) as { wine?: unknown; quantity?: unknown; paid?: unknown; existing?: unknown } | null;
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Send the wine as JSON." }, { status: 400 });
  }

  const parsed = parseWineDetails(body.wine);
  const quantity = parseQuantity(body.quantity ?? 1, ADD_RANGE);
  const paid = parsePaid(body.paid);
  if (!parsed.ok || !quantity.ok || !paid.ok) {
    return Response.json(
      {
        error: "Some details need another look.",
        fields: parsed.ok ? {} : parsed.errors,
        ...(quantity.ok ? {} : { quantity: quantity.error }),
        ...(paid.ok ? {} : { paid: paid.error }),
      },
      { status: 422 },
    );
  }

  const db = getDb();
  const saved = addBottlesByHand(db, { wine: parsed.wine, quantity: quantity.quantity, paidCents: paid.cents, useUnplaced: body.existing === true });
  // A wine new to the list gets its drinking window researched in the background.
  queueResearchForNewWines(db, saved, { createdBy: account.id });
  return Response.json(
    {
      wineId: saved.wine.id,
      matched: saved.matched,
      added: saved.added,
      found: saved.found,
      bottleIds: saved.bottleIds,
      bottlesInCellar: saved.bottlesInCellar,
    },
    { status: 201 },
  );
}
