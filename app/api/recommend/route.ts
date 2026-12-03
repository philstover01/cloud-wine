import { AiConfigurationError, AiRateLimitError, getAiProvider } from "@/lib/ai";
import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { parseOccasion } from "@/lib/sommelier/occasion";
import { suggestBottles } from "@/lib/sommelier/suggest";

/**
 * "What should we open?" JSON body: `{ "description": "…", "guests": 4, "menu": "…" }`
 * (guests and menu optional). Answers `{ picks: [{ bottleId, wine, reason }] }`,
 * only ever with bottles that are in the cellar. Nothing is saved.
 */
export async function POST(request: Request): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();

  const parsed = parseOccasion(await request.json().catch(() => null));
  if (!parsed.ok) {
    return Response.json({ error: "Some details need another look.", fields: parsed.errors }, { status: 400 });
  }

  try {
    const picks = await suggestBottles(getDb(), getAiProvider(), parsed.occasion);
    return Response.json({ picks });
  } catch (error) {
    // The detail is for whoever runs the server; the person choosing a bottle gets a plain line.
    console.error("Recommendation failed:", error instanceof Error ? error.message : error);
    if (error instanceof AiConfigurationError) {
      return Response.json({ error: "Suggestions are not set up on this server." }, { status: 503 });
    }
    if (error instanceof AiRateLimitError) {
      return Response.json({ error: "Suggestions are busy right now. Try again in a minute." }, { status: 429 });
    }
    return Response.json({ error: "We could not come up with suggestions. Try again." }, { status: 502 });
  }
}
