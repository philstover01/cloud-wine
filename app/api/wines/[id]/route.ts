import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { editWine } from "@/lib/cellar/manual";
import { getDb } from "@/lib/db";
import { parseWineDetails } from "@/lib/wines/details";
import { CELLAR_RANGE, parseQuantity } from "@/lib/wines/quantity";
import { describeWine } from "@/lib/wines/describe";

type Context = { params: Promise<{ id: string }> };

const NOT_FOUND = "That wine is not on the list.";

/**
 * Edits a wine. JSON body, either part optional:
 * `{ "wine": { producer, name, vintage, … }, "bottlesInCellar": 3 }`.
 * `wine` replaces every detail; `bottlesInCellar` corrects the count.
 */
export async function PATCH(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();

  const { id } = await context.params;
  if (!/^[1-9]\d{0,14}$/.test(id)) return Response.json({ error: NOT_FOUND }, { status: 404 });

  const body = (await request.json().catch(() => null)) as { wine?: unknown; bottlesInCellar?: unknown } | null;
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Send the changes as JSON." }, { status: 400 });
  }
  const hasWine = body.wine !== undefined;
  const hasQuantity = body.bottlesInCellar !== undefined;
  if (!hasWine && !hasQuantity) {
    return Response.json({ error: "Say what to change." }, { status: 400 });
  }

  const parsed = hasWine ? parseWineDetails(body.wine) : null;
  const quantity = hasQuantity ? parseQuantity(body.bottlesInCellar, CELLAR_RANGE) : null;
  if ((parsed && !parsed.ok) || (quantity && !quantity.ok)) {
    return Response.json(
      {
        error: "Some details need another look.",
        fields: parsed && !parsed.ok ? parsed.errors : {},
        ...(quantity && !quantity.ok ? { quantity: quantity.error } : {}),
      },
      { status: 422 },
    );
  }

  const edited = editWine(getDb(), Number(id), {
    wine: parsed?.ok ? parsed.wine : undefined,
    bottlesInCellar: quantity?.ok ? quantity.quantity : undefined,
  });
  if (!edited.ok) {
    if (edited.reason === "not-found") return Response.json({ error: NOT_FOUND }, { status: 404 });
    return Response.json(
      {
        error: `${describeWine(edited.other)} is already on the list as its own wine. Change the producer, the name or the vintage.`,
        duplicateOf: edited.other.id,
      },
      { status: 409 },
    );
  }

  const { wine } = edited;
  return Response.json({
    wine: {
      id: wine.id,
      producer: wine.producer,
      name: wine.name,
      vintage: wine.vintage,
      appellation: wine.appellation,
      region: wine.region,
      subRegion: wine.subRegion,
      country: wine.country,
      vineyard: wine.vineyard,
      grapes: wine.grapes,
      colour: wine.colour,
      style: wine.style,
    },
    bottlesInCellar: edited.bottlesInCellar,
  });
}
