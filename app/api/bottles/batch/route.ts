import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { saveConfirmedBottles } from "@/lib/cellar/confirm";
import { MAX_RAPID_ADD } from "@/lib/cellar/limits";
import { getDb } from "@/lib/db";
import { queueResearchForNewWines } from "@/lib/research/queue";
import type { WineDetails } from "@/lib/ai/types";
import { isPhotoId, readPhoto } from "@/lib/photos/storage";
import { type WineFieldErrors, parseWineDetails } from "@/lib/wines/details";
import { ADD_RANGE, parseQuantity } from "@/lib/wines/quantity";

/**
 * Adds several bottles at once from confirmed labels (rapid add). JSON body:
 * `{ "bottles": [{ "photoId": "2026/….jpg", "wine": { producer, name, vintage, … }, "quantity": 3 }, …] }`
 * (`quantity`, how many bottles one photo stands for, is 1 when left out;
 * `"existing": true` uses bottles already in the cellar with no place first).
 * Every bottle is checked before anything is saved, and they are saved together
 * or not at all. Problems are reported by position in the list.
 */
export async function POST(request: Request): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();

  const body = (await request.json().catch(() => null)) as { bottles?: unknown } | null;
  const list = body && typeof body === "object" ? body.bottles : null;
  if (!Array.isArray(list) || list.length === 0) {
    return Response.json({ error: "Send the bottles as a list." }, { status: 400 });
  }
  if (list.length > MAX_RAPID_ADD) {
    return Response.json({ error: `Add up to ${MAX_RAPID_ADD} bottles at a time.` }, { status: 400 });
  }

  const photoIds: string[] = [];
  for (const [index, entry] of list.entries()) {
    const photoId = (entry as { photoId?: unknown } | null)?.photoId;
    if (typeof photoId !== "string" || !isPhotoId(photoId)) {
      return Response.json({ error: "Say which photo each bottle belongs to.", index }, { status: 400 });
    }
    if (photoIds.includes(photoId)) {
      return Response.json({ error: "The same photo is in the list twice.", index }, { status: 400 });
    }
    photoIds.push(photoId);
  }

  const wines: WineDetails[] = [];
  const quantities: number[] = [];
  const fields: Record<number, WineFieldErrors> = {};
  const counts: Record<number, string> = {};
  for (const [index, entry] of list.entries()) {
    const parsed = parseWineDetails((entry as { wine?: unknown }).wine);
    if (parsed.ok) wines.push(parsed.wine);
    else fields[index] = parsed.errors;
    const given = (entry as { quantity?: unknown }).quantity;
    const count = given === undefined ? ({ ok: true, quantity: 1 } as const) : parseQuantity(given, ADD_RANGE);
    if (count.ok) quantities.push(count.quantity);
    else counts[index] = count.error;
  }
  if (Object.keys(fields).length > 0 || Object.keys(counts).length > 0) {
    return Response.json({ error: "Some details need another look.", fields, quantities: counts }, { status: 422 });
  }

  for (const [index, photoId] of photoIds.entries()) {
    if (!(await readPhoto(photoId))) {
      return Response.json(
        { error: "One of the photos is no longer here. Remove that bottle and take it again.", index },
        { status: 404 },
      );
    }
  }

  const db = getDb();
  const saved = saveConfirmedBottles(
    db,
    wines.map((wine, index) => ({ wine, photoPath: `photos/${photoIds[index]}`, quantity: quantities[index], useUnplaced: (list[index] as { existing?: unknown }).existing === true })),
  );
  // Each wine new to the list gets its drinking window researched in the background.
  queueResearchForNewWines(db, saved, { createdBy: account.id });

  // One line per wine for the "added" screen, in the order first photographed.
  const summary = new Map<number, { wineId: number; producer: string; name: string; vintage: number | null; added: number; found: number; bottlesInCellar: number }>();
  for (const one of saved) {
    const line = summary.get(one.wine.id) ?? {
      wineId: one.wine.id,
      producer: one.wine.producer,
      name: one.wine.name,
      vintage: one.wine.vintage,
      added: 0,
      found: 0,
      bottlesInCellar: one.bottlesInCellar,
    };
    if (!one.alreadySaved) line.added += one.bottles.length - one.found;
    line.found += one.found;
    summary.set(one.wine.id, line);
  }

  return Response.json(
    {
      bottles: saved.map((one, index) => ({
        photoId: photoIds[index],
        wineId: one.wine.id,
        bottleId: one.bottle.id,
        bottleIds: one.bottles.map((bottle) => bottle.id),
        matched: one.matched,
      })),
      wines: [...summary.values()],
    },
    { status: saved.some((one) => !one.alreadySaved) ? 201 : 200 },
  );
}
