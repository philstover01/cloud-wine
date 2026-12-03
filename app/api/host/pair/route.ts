import { getDb } from "@/lib/db";
import { hostOnlyResponse, isLocalFormPost, localOrigin } from "@/lib/auth/host";
import { MemberError, createPairingCode } from "@/lib/auth/members";

/**
 * Makes a one-time pairing code for a household member and shows it on the
 * household page. Host-only: a code is only ever handed out on the machine
 * that runs Cloud Wine.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isLocalFormPost(request.headers)) return hostOnlyResponse();
  const page = `${localOrigin(request.headers)}/host/members`;

  let memberId = Number.NaN;
  try {
    memberId = Number((await request.formData()).get("member"));
  } catch {
    // Handled below.
  }
  if (!Number.isSafeInteger(memberId) || memberId <= 0) return Response.redirect(`${page}?error=failed`, 303);

  try {
    const { member, code } = createPairingCode(getDb(), memberId);
    // The code is in the address of a page only this computer can open. It works once, for ten minutes.
    return Response.redirect(`${page}?member=${member.id}&code=${code}`, 303);
  } catch (error) {
    if (error instanceof MemberError) return Response.redirect(`${page}?error=failed`, 303);
    throw error;
  }
}
