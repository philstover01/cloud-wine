import { SignInError, startHostSignIn } from "@/lib/ai/chatgpt";
import { hostOnlyResponse, isLocalFormPost, localOrigin } from "@/lib/auth/host";

const ACCOUNT_ID = /^[0-9a-f]{32}$/;

/**
 * Starts a Sign in with ChatGPT sign-in and sends the browser to ChatGPT.
 * Host-only: the browser must be on the machine that runs Cloud Wine,
 * because ChatGPT sends it back to 127.0.0.1.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isLocalFormPost(request.headers)) return hostOnlyResponse();
  const page = `${localOrigin(request.headers)}/host/signin`;

  let accountId: string | undefined;
  try {
    const value = (await request.formData()).get("account");
    if (typeof value === "string" && ACCOUNT_ID.test(value)) accountId = value;
  } catch {
    // No form body: a sign-in for a new person.
  }

  try {
    const started = await startHostSignIn({ accountId, returnTo: page });
    return Response.redirect(started.authorizeUrl, 303);
  } catch (error) {
    const reason = error instanceof SignInError ? error.reason : "failed";
    return Response.redirect(`${page}?error=${encodeURIComponent(reason)}`, 303);
  }
}
