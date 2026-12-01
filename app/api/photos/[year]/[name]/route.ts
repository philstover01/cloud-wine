import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { readPhoto } from "@/lib/photos/storage";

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
