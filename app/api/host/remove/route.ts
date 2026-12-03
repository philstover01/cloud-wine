import { listAccounts } from "@/lib/ai/chatgpt";
import { getDb } from "@/lib/db";
import { hostOnlyResponse, isLocalFormPost, localOrigin } from "@/lib/auth/host";
import { removeMember } from "@/lib/auth/members";

/**
 * Removes a person from the household. Host-only. A person with paired
 * devices is not removed until the form says so (`confirm=yes`): the browser
 * is sent back to the household page, which asks first.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isLocalFormPost(request.headers)) return hostOnlyResponse();
  const page = `${localOrigin(request.headers)}/host/members`;

  let memberId = Number.NaN;
  let confirmed = false;
  try {
    const form = await request.formData();
    memberId = Number(form.get("member"));
    confirmed = form.get("confirm") === "yes";
  } catch {
    // Handled below.
  }
  if (!Number.isSafeInteger(memberId) || memberId <= 0) return Response.redirect(`${page}?error=failed`, 303);

  const removed = removeMember(getDb(), memberId, { confirmed, accounts: await listAccounts() });
  if (removed.ok) return Response.redirect(`${page}?removed=${removed.unpaired}`, 303);
  if (removed.reason === "has-devices") return Response.redirect(`${page}?remove=${removed.member.id}`, 303);
  return Response.redirect(`${page}?error=${removed.reason === "signed-in" ? "signed_in" : "failed"}`, 303);
}
