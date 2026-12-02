import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { queueResearchForCellar } from "@/lib/research/queue";

/**
 * Researches the whole cellar again, in the background: every wine with a
 * bottle in the cellar, one at a time. Answers at once with how many wines
 * were put in line. Earlier results are kept, and dates set by hand stay.
 */
export async function POST(request: Request): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();
  const queued = queueResearchForCellar(getDb(), { createdBy: account.id });
  return Response.json({ queued }, { status: 202 });
}
