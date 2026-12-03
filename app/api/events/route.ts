import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { parseEventDetails } from "@/lib/events/details";
import { eventList, saveEvent } from "@/lib/events/events";

/** Every event, the latest first, with how many bottles were opened at each. */
export async function GET(request: Request): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  return Response.json({ events: eventList(getDb()) });
}

/**
 * Saves an event. JSON body:
 * `{ "name": "Sunday dinner", "date": "2026-11-29", "note": "…",
 *    "bottleIds": [4, 9], "open": [{ "wineId": 3, "bottles": 2 }] }`.
 * `bottleIds` are bottles already marked as drunk; `open` takes bottles from
 * the cellar and marks them as drunk on the day of the event.
 */
export async function POST(request: Request): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();

  const body: unknown = await request.json().catch(() => undefined);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Send the event as JSON." }, { status: 400 });
  }
  const parsed = parseEventDetails(body);
  if (!parsed.ok) return Response.json({ error: "Some details need another look.", fields: parsed.errors }, { status: 422 });

  const saved = saveEvent(getDb(), parsed.details);
  if (!saved.ok) {
    return Response.json({ error: saved.reason === "bottles" ? saved.error : "That event is not on the list." }, { status: 409 });
  }
  return Response.json({ event: saved.event }, { status: 201 });
}
