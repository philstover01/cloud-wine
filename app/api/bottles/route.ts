import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { saveConfirmedBottle } from "@/lib/cellar/confirm";
import { getDb } from "@/lib/db";
import { isPhotoId, readPhoto } from "@/lib/photos/storage";
import { parseWineDetails } from "@/lib/wines/details";

/**
 * Adds a bottle from a confirmed label. JSON body:
 * `{ "photoId": "2026/….jpg", "wine": { producer, name, vintage, … } }`.
 * The wine is matched to one already on the list, or created.
 */
export async function POST(request: Request): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();

  const body = (await request.json().catch(() => null)) as { photoId?: unknown; wine?: unknown } | null;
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
  if (!parsed.ok) {
    return Response.json({ error: "Some details need another look.", fields: parsed.errors }, { status: 422 });
  }

  const saved = saveConfirmedBottle(getDb(), { wine: parsed.wine, photoPath: `photos/${photoId}` });
  return Response.json(
    {
      wineId: saved.wine.id,
      bottleId: saved.bottle.id,
      matched: saved.matched,
      bottlesInCellar: saved.bottlesInCellar,
    },
    { status: saved.alreadySaved ? 200 : 201 },
  );
}
