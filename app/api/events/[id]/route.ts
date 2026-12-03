import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { parseEventDetails } from "@/lib/events/details";
import { changeEvent, eventView, removeEvent } from "@/lib/events/events";

type Context = { params: Promise<{ id: string }> };

const NOT_FOUND = "That event is not on the list.";
const notFound = () => Response.json({ error: NOT_FOUND }, { status: 404 });

async function eventId(context: Context): Promise<number | null> {
  const { id } = await context.params;
  return /^[1-9]\d{0,14}$/.test(id) ? Number(id) : null;
}

/** One event with the bottles opened at it. */
export async function GET(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const id = await eventId(context);
  const event = id === null ? undefined : eventView(getDb(), id);
  return event ? Response.json({ event }) : notFound();
}

/**
 * Changes an event. The body is as for `POST /api/events`, and is the whole
 * event: `bottleIds` names every drunk bottle that stays or joins (one left
 * out leaves the event and stays drunk), and `open` takes more from the cellar.
 */
export async function PUT(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const id = await eventId(context);
  if (id === null) return notFound();

  const body: unknown = await request.json().catch(() => undefined);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Send the event as JSON." }, { status: 400 });
  }
  const parsed = parseEventDetails(body);
  if (!parsed.ok) return Response.json({ error: "Some details need another look.", fields: parsed.errors }, { status: 422 });

  const saved = changeEvent(getDb(), id, parsed.details);
  if (!saved.ok) return saved.reason === "not-found" ? notFound() : Response.json({ error: saved.error }, { status: 409 });
  return Response.json({ event: saved.event });
}

/** Deletes an event. The bottles opened at it stay marked as drunk. */
export async function DELETE(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const id = await eventId(context);
  if (id === null || !removeEvent(getDb(), id)) return notFound();
  return Response.json({ deleted: true });
}
