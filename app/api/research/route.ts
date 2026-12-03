import { needsChatGptSignIn } from "@/lib/ai";
import { aiMemberOf, getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { researchProgress } from "@/lib/research/progress";
import { queueResearchForCellar } from "@/lib/research/queue";

/**
 * How far the research queue has got: how many of the wines queued in this
 * round are researched, and whether the queue is paused and why.
 */
export async function GET(request: Request): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();
  // `signIn: true` is added when research is off for the person asking until they sign in with ChatGPT on the host.
  const signIn = needsChatGptSignIn(process.env, aiMemberOf(account));
  return Response.json({ ...researchProgress(getDb()), ...(signIn ? { signIn } : {}) });
}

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
