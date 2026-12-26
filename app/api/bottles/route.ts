import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { saveConfirmedBottle } from "@/lib/cellar/confirm";
import { getDb } from "@/lib/db";
import { queueResearchForNewWines } from "@/lib/research/queue";
import { isPhotoId, readPhoto } from "@/lib/photos/storage";
import { parsePaid } from "@/lib/value/money";
import { parseWineDetails } from "@/lib/wines/details";
import { ADD_RANGE, parseQuantity } from "@/lib/wines/quantity";

/**
 * Adds a bottle from a confirmed label. JSON body:
 * `{ "photoId": "2026/….jpg", "wine": { producer, name, vintage, … } }`,
 * and optionally `"paid": 24.5`, what each bottle cost in US dollars, and
 * `"quantity": 3`, how many bottles of it this one photo stands for (1 to 99,
 * 1 when left out). `"existing": true` says these are bottles already in the
 * cellar with no place: those are used first and only the rest are added
 * (`found` and `added` in the answer say how many of each). The wine is matched to one already on the list, or
 * created; a new wine is queued for research once, however many bottles.
 */
export async function POST(request: Request): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();

  const body = (await request.json().catch(() => null)) as { photoId?: unknown; wine?: unknown; paid?: unknown; quantity?: unknown; existing?: unknown } | null;
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Send the bottle as JSON." }, { status: 400 });
  }

  const photoId = body.photoId;
  if (typeof photoId !== "string" || !isPhotoId(photoId)) {
    return Response.json({ error: "Say which photo this bottle belongs to." }, { status: 400 });
  }
  if (!(await readPhoto(photoId))) {
    return Response.json({ error: "That photo is no longer here. Take it again." }, { status: 404 });
  }

  const parsed = parseWineDetails(body.wine);
  const paid = parsePaid(body.paid);
  const count = body.quantity === undefined ? ({ ok: true, quantity: 1 } as const) : parseQuantity(body.quantity, ADD_RANGE);
  if (!parsed.ok || !paid.ok || !count.ok) {
    return Response.json(
      {
        error: "Some details need another look.",
        fields: parsed.ok ? {} : parsed.errors,
        ...(paid.ok ? {} : { paid: paid.error }),
        ...(count.ok ? {} : { quantity: count.error }),
      },
      { status: 422 },
    );
  }

  const db = getDb();
  const saved = saveConfirmedBottle(db, {
    wine: parsed.wine,
    photoPath: `photos/${photoId}`,
    paidCents: paid.cents,
    quantity: count.quantity,
    useUnplaced: body.existing === true,
  });
  // A wine new to the list gets its drinking window researched in the background.
  queueResearchForNewWines(db, saved, { createdBy: account.id });
  return Response.json(
    {
      wineId: saved.wine.id,
      bottleId: saved.bottle.id,
      bottleIds: saved.bottles.map((bottle) => bottle.id),
      added: saved.alreadySaved ? 0 : saved.bottles.length - saved.found,
      found: saved.found,
      matched: saved.matched,
      bottlesInCellar: saved.bottlesInCellar,
    },
    { status: saved.alreadySaved ? 200 : 201 },
  );
}
