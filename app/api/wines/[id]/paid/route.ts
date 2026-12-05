import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { wineFromRoute } from "@/lib/research/request";
import { parsePaid } from "@/lib/value/money";
import { setPaid } from "@/lib/value/paid";

type Context = { params: Promise<{ id: string }> };

/**
 * Notes what was paid for the wine's bottles. JSON body:
 * `{ "paid": 24.5 }` (US dollars per bottle; null or "" clears it) for every
 * bottle of the wine in the cellar, or with `"bottleId": 12` for one bottle.
 */
export async function PUT(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const found = await wineFromRoute(context);
  if ("response" in found) return found.response;

  const body: unknown = await request.json().catch(() => undefined);
  if (typeof body !== "object" || body === null || Array.isArray(body) || !("paid" in body)) {
    return Response.json({ error: "Say what one bottle cost, or null to clear it." }, { status: 400 });
  }
  const { paid: given, bottleId } = body as { paid?: unknown; bottleId?: unknown };
  if (bottleId !== undefined && !(typeof bottleId === "number" && Number.isInteger(bottleId) && bottleId > 0)) {
    return Response.json({ error: "That bottle is not on the list." }, { status: 404 });
  }
  const paid = parsePaid(given);
  if (!paid.ok) return Response.json({ error: "Some details need another look.", paid: paid.error }, { status: 422 });

  const changed = setPaid(found.db, found.wineId, paid.cents, bottleId as number | undefined);
  if (!changed.ok) {
    if (changed.reason === "no-bottles") return Response.json({ error: "There are no bottles of this wine in the cellar." }, { status: 409 });
    if (changed.reason === "not-this-wine") return Response.json({ error: "That bottle is not one of this wine." }, { status: 404 });
    return Response.json({ error: "That wine is not on the list." }, { status: 404 });
  }
  return Response.json({ bottles: changed.bottles });
}
