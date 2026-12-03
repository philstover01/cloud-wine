import { AiConfigurationError, AiRateLimitError, AiSignInRequiredError, getAiProvider } from "@/lib/ai";
import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { isPhotoId, readPhoto } from "@/lib/photos/storage";

const TYPE_IT_IN = "Type the details in instead.";

/**
 * Reads a stored label photo into wine details for the confirm screen.
 * JSON body: `{ "photoId": "2026/….jpg" }`. Nothing is saved here.
 */
export async function POST(request: Request): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();

  const body = (await request.json().catch(() => null)) as { photoId?: unknown } | null;
  const photoId = body?.photoId;
  if (typeof photoId !== "string" || !isPhotoId(photoId)) {
    return Response.json({ error: "Say which photo to read." }, { status: 400 });
  }
  const photo = await readPhoto(photoId);
  if (!photo) {
    return Response.json({ error: "That photo is no longer here. Take it again." }, { status: 404 });
  }

  try {
    // The label is read on the plan of the member whose device asked, never anyone else's.
    const ai = getAiProvider(process.env, { name: account.name, accountId: account.aiAccountId });
    const details = await ai.readLabel({ data: photo.bytes, mediaType: photo.contentType });
    return Response.json({ details });
  } catch (error) {
    // The detail is for whoever runs the server; the person at the cabinet gets a plain line.
    console.error("Label read failed:", error instanceof Error ? error.message : error);
    if (error instanceof AiSignInRequiredError) {
      // Not a fault with the photo: this member has no ChatGPT sign-in to read it with.
      const until = account.aiAccountId ? "sign in with ChatGPT again" : "sign in with ChatGPT";
      return Response.json(
        {
          error: `Label reading is off for you until you ${until} on the computer that runs Cloud Wine. ${TYPE_IT_IN}`,
          reason: "sign_in",
        },
        { status: 403 },
      );
    }
    if (error instanceof AiConfigurationError) {
      return Response.json(
        { error: `Label reading is not set up on this server. ${TYPE_IT_IN}` },
        { status: 503 },
      );
    }
    if (error instanceof AiRateLimitError) {
      return Response.json(
        { error: `Label reading is busy right now. ${TYPE_IT_IN}` },
        { status: 429 },
      );
    }
    return Response.json({ error: `We could not read this label. ${TYPE_IT_IN}` }, { status: 502 });
  }
}
