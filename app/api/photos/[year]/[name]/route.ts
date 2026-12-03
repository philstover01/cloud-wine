import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { getDb, getPhotoByPath } from "@/lib/db";
import { deletePhoto, isPhotoId, readPhoto } from "@/lib/photos/storage";

type Context = { params: Promise<{ year: string; name: string }> };

/** Serves a stored label photo, to signed-in people only. */
export async function GET(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();

  const { year, name } = await context.params;
  const photo = await readPhoto(`${year}/${name}`);
  if (!photo) return Response.json({ error: "Photo not found." }, { status: 404 });

  return new Response(photo.bytes, {
    headers: {
      "Content-Type": photo.contentType,
      "Content-Length": String(photo.bytes.length),
      // Private to the signed-in browser; never stored by shared caches.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/**
 * Discards a photo that was taken and then not wanted (cancel or retake on the
 * confirm screen). A photo that belongs to a bottle is never removed here.
 * Asking twice is fine: a photo that is already gone answers the same way.
 */
export async function DELETE(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();

  const { year, name } = await context.params;
  const id = `${year}/${name}`;
  if (!isPhotoId(id)) return Response.json({ error: "Photo not found." }, { status: 404 });
  if (getPhotoByPath(getDb(), `photos/${id}`)) {
    return Response.json({ error: "That photo belongs to a bottle in the cellar." }, { status: 409 });
  }

  return Response.json({ removed: await deletePhoto(id) });
}
