import { getAiProvider } from "@/lib/ai";
import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { READ_FAIL_STATUS, readFailLogLine, readFailReason } from "@/lib/labels/failure";
import { type ReadFailReason, readFailedWords } from "@/lib/labels/reasons";
import { isPhotoId, readPhoto } from "@/lib/photos/storage";

/**
 * Reads a stored label photo into wine details for the confirm screen.
 * JSON body: `{ "photoId": "2026/….jpg" }`. Nothing is saved here. A read that
 * fails answers with a `reason` (`lib/labels/reasons.ts`); the screens choose
 * the words. One attempt is made: the phone asks again once by itself.
 */
export async function POST(request: Request): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();

  const body = (await request.json().catch(() => null)) as { photoId?: unknown } | null;
  const photoId = body?.photoId;
  if (typeof photoId !== "string" || !isPhotoId(photoId)) {
    return Response.json({ error: "Say which photo to read." }, { status: 400 });
  }

  const failed = (reason: ReadFailReason, error?: unknown, status = READ_FAIL_STATUS[reason]) => {
    console.error(readFailLogLine(reason, error));
    // Signed in once, and not any more: the words say "again".
    const again = reason === "sign_in" && Boolean(account.aiAccountId);
    return Response.json(
      { error: readFailedWords({ reason, again }), reason, ...(again ? { again } : {}) },
      { status },
    );
  };

  let photo: Awaited<ReturnType<typeof readPhoto>>;
  try {
    photo = await readPhoto(photoId);
  } catch (error) {
    return failed("photo", error);
  }
  if (!photo) return failed("photo", undefined, 404);

  try {
    // The label is read on the plan of the member whose device asked, never anyone else's.
    const ai = getAiProvider(process.env, { name: account.name, accountId: account.aiAccountId });
    const details = await ai.readLabel({ data: photo.bytes, mediaType: photo.contentType });
    // Neither a producer nor a name is a label that could not be made out, whatever else came back.
    if (!details.producer.trim() && !details.name.trim()) return failed("label");
    return Response.json({ details });
  } catch (error) {
    return failed(readFailReason(error), error);
  }
}
