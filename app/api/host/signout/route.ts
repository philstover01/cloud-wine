import { signOut } from "@/lib/ai/chatgpt";
import { hostOnlyResponse, isLocalFormPost, localOrigin } from "@/lib/auth/host";

const ACCOUNT_ID = /^[0-9a-f]{32}$/;

/** Signs one person out of ChatGPT on this install. Host-only. */
export async function POST(request: Request): Promise<Response> {
  if (!isLocalFormPost(request.headers)) return hostOnlyResponse();
  const page = `${localOrigin(request.headers)}/host/signin`;

  let accountId: unknown;
  try {
    accountId = (await request.formData()).get("account");
  } catch {
    accountId = null;
  }
  if (typeof accountId !== "string" || !ACCOUNT_ID.test(accountId)) {
    return Response.redirect(`${page}?error=failed`, 303);
  }

  const result = await signOut(accountId);
  if (!result) return Response.redirect(`${page}?error=failed`, 303);
  return Response.redirect(`${page}?signedout=${result.revoked ? "confirmed" : "unconfirmed"}`, 303);
}
