import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { researchProgress } from "@/lib/research/progress";
import { resumeResearchQueue } from "@/lib/research/queue";

/**
 * Lifts a pause on the research queue and carries on at once. If whatever
 * paused it still holds, the queue pauses again after one try.
 */
export async function POST(request: Request): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const db = getDb();
  resumeResearchQueue(db);
  return Response.json(researchProgress(db), { status: 202 });
}
