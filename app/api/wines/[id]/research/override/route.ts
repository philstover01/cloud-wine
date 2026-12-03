import { aiMemberOf, getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { clearOwnDates, parseOwnDateChanges, setOwnDates } from "@/lib/research/override";
import { researchReport } from "@/lib/research/report";
import { wineFromRoute } from "@/lib/research/request";

type Context = { params: Promise<{ id: string }> };

const LOOK_AGAIN = "Some dates need another look.";

/**
 * Sets or clears a person's own dates for a wine. JSON body with any of
 * `readyFrom`, `peak` and `drinkBy`: a year sets that date as the person's
 * own, null goes back to the researched date, a missing key changes nothing.
 * `{ "drinkBy": 2040 }`. Answers with the research report as it now stands.
 */
export async function PUT(request: Request, context: Context): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();
  const found = await wineFromRoute(context);
  if ("response" in found) return found.response;

  const body: unknown = await request.json().catch(() => undefined);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Send the dates as JSON." }, { status: 400 });
  }
  const parsed = parseOwnDateChanges(body);
  if (!parsed.ok) return Response.json({ error: LOOK_AGAIN, fields: parsed.errors }, { status: 422 });
  if (Object.keys(parsed.changes).length === 0) {
    return Response.json({ error: "Say which date to change." }, { status: 400 });
  }

  const saved = setOwnDates(found.db, found.wineId, parsed.changes, { createdBy: account.id });
  if (!saved.ok) return Response.json({ error: LOOK_AGAIN, fields: saved.errors }, { status: 422 });
  return Response.json(researchReport(found.db, found.wineId, new Date(), aiMemberOf(account)));
}

/** Clears every date set by hand: the wine goes back to its researched window. */
export async function DELETE(request: Request, context: Context): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();
  const found = await wineFromRoute(context);
  if ("response" in found) return found.response;

  clearOwnDates(found.db, found.wineId, { createdBy: account.id });
  return Response.json(researchReport(found.db, found.wineId, new Date(), aiMemberOf(account)));
}
