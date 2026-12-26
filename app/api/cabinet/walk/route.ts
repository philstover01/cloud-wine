import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import type { WineDetails } from "@/lib/ai/types";
import { PLACE_PROBLEMS } from "@/lib/cabinet/route-words";
import { parsePosition } from "@/lib/cabinet/setup";
import { MAX_WALK_SAVE, type WalkBottleInput, saveWalkBottles } from "@/lib/cabinet/walk-save";
import { getDb } from "@/lib/db";
import { isPhotoId, readPhoto } from "@/lib/photos/storage";
import { queueResearchForNewWines } from "@/lib/research/queue";
import { type WineFieldErrors, parseWineDetails } from "@/lib/wines/details";

/**
 * Saves a stretch of "Walk the rack": the bottles of a row or a rack, each
 * with its confirmed details and the place it was found. JSON body:
 * `{ "bottles": [{ "photoId": "2026/….jpg" | null, "wine": { … }, "rowId": 12, "across": 1, "depth": 2 }, …] }`
 * (`photoId` null for "Same wine as the last one"; across and depth null for a
 * bin). `"existing": true` says the bottle is one already in the cellar with no
 * place: it is put there and none is added. Saved together or not at all; problems are reported by position.
 */
export async function POST(request: Request): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();

  const body = (await request.json().catch(() => null)) as { bottles?: unknown } | null;
  const list = body && typeof body === "object" ? body.bottles : null;
  if (!Array.isArray(list) || list.length === 0) {
    return Response.json({ error: "Send the bottles as a list." }, { status: 400 });
  }
  if (list.length > MAX_WALK_SAVE) {
    return Response.json({ error: `Save up to ${MAX_WALK_SAVE} bottles at a time.` }, { status: 400 });
  }

  const photoIds: (string | null)[] = [];
  const positions: { rowId: number; slot: WalkBottleInput["slot"] }[] = [];
  for (const [index, entry] of list.entries()) {
    const photoId = (entry as { photoId?: unknown } | null)?.photoId ?? null;
    if (photoId !== null && (typeof photoId !== "string" || !isPhotoId(photoId))) {
      return Response.json({ error: "Say which photo each bottle belongs to.", index }, { status: 400 });
    }
    if (photoId !== null && photoIds.includes(photoId)) {
      return Response.json({ error: "The same photo is in the list twice.", index }, { status: 400 });
    }
    photoIds.push(photoId);
    const position = parsePosition(entry);
    if (!position) return Response.json({ error: "Say where each bottle sits: a row, and a slot in it.", index }, { status: 400 });
    positions.push(position);
  }

  const wines: WineDetails[] = [];
  const fields: Record<number, WineFieldErrors> = {};
  for (const [index, entry] of list.entries()) {
    const parsed = parseWineDetails((entry as { wine?: unknown }).wine);
    if (parsed.ok) wines.push(parsed.wine);
    else fields[index] = parsed.errors;
  }
  if (Object.keys(fields).length > 0) {
    return Response.json({ error: "Some details need another look.", fields }, { status: 422 });
  }

  for (const [index, photoId] of photoIds.entries()) {
    if (photoId !== null && !(await readPhoto(photoId))) {
      return Response.json(
        { error: "One of the photos is no longer here. Go back to that place and take it again.", index },
        { status: 404 },
      );
    }
  }

  const db = getDb();
  const result = saveWalkBottles(
    db,
    wines.map((wine, index) => ({
      wine,
      photoPath: photoIds[index] === null ? null : `photos/${photoIds[index]}`,
      rowId: positions[index].rowId,
      slot: positions[index].slot,
      useUnplaced: (list[index] as { existing?: unknown }).existing === true,
    })),
  );
  if (!result.ok) {
    return Response.json(
      { error: PLACE_PROBLEMS[result.reason], reason: result.reason, index: result.index },
      { status: result.reason === "no-such-place" ? 422 : 409 },
    );
  }
  // Each wine new to the list gets its drinking window researched in the background.
  queueResearchForNewWines(db, result.saved, { createdBy: account.id });

  return Response.json(
    {
      bottles: result.saved.map((one) => ({
        bottleId: one.bottle.id,
        wineId: one.wine.id,
        matched: one.matched,
        found: one.found > 0,
        address: one.address,
      })),
    },
    { status: result.saved.some((one) => !one.alreadySaved) ? 201 : 200 },
  );
}
