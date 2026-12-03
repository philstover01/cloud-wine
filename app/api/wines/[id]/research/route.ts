import { aiMemberOf, getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { queueResearch } from "@/lib/research/queue";
import { researchReport } from "@/lib/research/report";
import { wineFromRoute } from "@/lib/research/request";

type Context = { params: Promise<{ id: string }> };

/**
 * A wine's research: the drinking window in force, which of its dates are the
 * person's own, where the wine stands today, the newest research (how sure it
 * is and why, its sources) and every earlier result. `research` is null until
 * the wine has been researched; `researching` says whether that is under way.
 */
export async function GET(request: Request, context: Context): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();
  const found = await wineFromRoute(context);
  if ("response" in found) return found.response;
  return Response.json(researchReport(found.db, found.wineId, new Date(), aiMemberOf(account)));
}

/**
 * Researches the wine again, in the background. Answers at once with the
 * report as it stands (`researching` true); the new result is added to the
 * history when it arrives, and dates set by hand stay as they are.
 */
export async function POST(request: Request, context: Context): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();
  const found = await wineFromRoute(context);
  if ("response" in found) return found.response;

  queueResearch(found.db, [found.wineId], { createdBy: account.id, again: true });
  return Response.json(researchReport(found.db, found.wineId, new Date(), aiMemberOf(account)), { status: 202 });
}
