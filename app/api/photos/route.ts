import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { MAX_PHOTO_BYTES } from "@/lib/photos/limits";
import { PhotoError, savePhoto } from "@/lib/photos/storage";

// A little room for the multipart wrapper around the file.
const MAX_BODY_BYTES = MAX_PHOTO_BYTES + 64 * 1024;

const tooLarge = () =>
  Response.json({ error: "That photo is too large. Try taking it again." }, { status: 413 });

/** Stores one label photo. Multipart form with a single `photo` file field. */
export async function POST(request: Request): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();

  // Refuse an oversized body before reading it, when the size is declared.
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return tooLarge();

  let photo: FormDataEntryValue | null;
  try {
    photo = (await request.formData()).get("photo");
  } catch {
    return Response.json({ error: "Send the photo as a form upload." }, { status: 400 });
  }
  if (!(photo instanceof Blob)) {
    return Response.json({ error: "No photo was sent." }, { status: 400 });
  }
  if (photo.size > MAX_PHOTO_BYTES) return tooLarge();

  try {
    const stored = await savePhoto(new Uint8Array(await photo.arrayBuffer()));
    return Response.json(
      { id: stored.id, path: stored.path, url: `/api/photos/${stored.id}`, bytes: stored.bytes },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof PhotoError) {
      if (error.code === "too-large") return tooLarge();
      return Response.json({ error: error.message }, { status: error.code === "empty" ? 400 : 415 });
    }
    throw error;
  }
}
