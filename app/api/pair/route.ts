import { getDb } from "@/lib/db";
import { pairWithCode } from "@/lib/auth/members";
import { deviceLabel, sessionCookie } from "@/lib/auth/session";

/**
 * Pairs the device that sent the form with the household member the code was
 * made for. Open to unpaired devices by necessity; the one-time code is what
 * lets a device in. A post, not a link, so a message preview that fetches the
 * pairing link cannot spend the code.
 */
export async function POST(request: Request): Promise<Response> {
  let code: unknown;
  try {
    code = (await request.formData()).get("code");
  } catch {
    code = null;
  }

  const pairing = pairWithCode(getDb(), code, deviceLabel(request.headers.get("user-agent")));
  // Relative addresses, so they are right whatever name the phone used to reach the app.
  if (!pairing) {
    return new Response(null, { status: 303, headers: { Location: "/pair?error=code", "Cache-Control": "no-store" } });
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location: "/",
      "Set-Cookie": sessionCookie(pairing.token, request.headers),
      "Cache-Control": "no-store",
    },
  });
}
