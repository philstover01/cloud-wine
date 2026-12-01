/**
 * Who is using the app. Every route that reads or writes household data asks
 * here first, so there is one place to enforce sign-in.
 *
 * PLACEHOLDER until CW-07 (household access): there is no sign-in yet, so every
 * request is treated as the local household. CW-07 replaces the body of
 * `getSignedInAccount` with the real session check and the ALLOWED_ACCOUNTS
 * allow-list; callers do not change.
 */
export type Account = {
  /** Stable account identifier. Recorded as `research.created_by` later. */
  id: string;
};

export const LOCAL_ACCOUNT: Account = { id: "local" };

/** The signed-in account for this request, or null when nobody is signed in. */
export async function getSignedInAccount(request: Request): Promise<Account | null> {
  void request;
  return LOCAL_ACCOUNT;
}

export function notSignedInResponse(): Response {
  return Response.json({ error: "Sign in to use Cloud Wine." }, { status: 401 });
}
