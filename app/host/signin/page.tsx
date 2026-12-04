import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listAccounts, type AccountSummary } from "@/lib/ai/chatgpt";
import { MoveDevicesOffer } from "@/components/MoveDevicesOffer";
import { getAccountFromHeaders } from "@/lib/auth";
import { isLoopbackRequest } from "@/lib/auth/host";
import { moveOffers, syncMembersFromSignIns } from "@/lib/auth/members";
import { getDb } from "@/lib/db";
import { PageHeading } from "@/components/PageHeading";

export const metadata: Metadata = { title: "Sign in with ChatGPT" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  confirmed: "Signed out. Cloud Wine no longer has access to that ChatGPT plan.",
  unconfirmed:
    "Signed out here, but ChatGPT did not confirm it. To be sure, also disconnect Cloud Wine in ChatGPT settings.",
};

const PROBLEMS: Record<string, string> = {
  wrong_account: "That account is not saved on this computer.",
  failed: "That did not work. Try again.",
};

function statusOf(account: AccountSummary): string {
  if (!account.signedIn) return "Signed out. Sign in again to use this plan.";
  if (!account.planUsage) return "Signed in, but plan usage was not allowed, so AI requests are off.";
  return "Signed in. AI requests from this person use their ChatGPT plan.";
}

const primaryButton =
  "inline-flex min-h-11 items-center justify-center rounded-xl bg-burgundy px-5 text-base font-medium text-canvas";
const quietButton =
  "inline-flex min-h-11 items-center justify-center rounded-xl border border-mist bg-white px-4 text-base font-medium text-ink";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Host-only page: sign in to ChatGPT, see who is signed in, sign out.
 * Anyone not on the machine that runs Cloud Wine gets "not found".
 */
export default async function HostSignInPage({ searchParams }: Props) {
  const requestHeaders = await headers();
  if (!isLoopbackRequest(requestHeaders)) notFound();

  const params = await searchParams;
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
  const notice = NOTICES[one(params.signedout)];
  const problemKey = one(params.error);
  const problem = problemKey ? (PROBLEMS[problemKey] ?? PROBLEMS.failed) : undefined;

  const accounts = await listAccounts();
  // A completed sign-in makes the person a member. If someone added by hand looks
  // like the same person and has devices paired, offer to move them across.
  const db = getDb();
  await syncMembersFromSignIns(db, { accounts });
  const offers = moveOffers(db, { usedHere: getAccountFromHeaders(requestHeaders, { db })?.memberId ?? null });
  const provider = (process.env.AI_PROVIDER ?? "").trim().toLowerCase() || "stub";

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 pt-12 pb-16">
      <header className="flex flex-col gap-2">
        <PageHeading>Sign in with ChatGPT</PageHeading>
        <p className="text-base text-ink/80">
          Cloud Wine reads labels and researches drinking windows on your own ChatGPT plan. Each person in the
          household signs in once, here on this computer. Phones never sign in to ChatGPT.
        </p>
      </header>

      {notice ? (
        <p role="status" className="rounded-card border border-mist bg-white p-4 text-base">
          {notice}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="rounded-card border border-mist bg-white p-4 text-base">
          {problem}
        </p>
      ) : null}

      {offers.length > 0 ? (
        <section aria-label="Devices paired before signing in" className="flex flex-col gap-2">
          {offers.map((offer) => (
            <MoveDevicesOffer key={`${offer.from.id}-${offer.to.id}`} offer={offer} />
          ))}
        </section>
      ) : null}

      {accounts.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {accounts.map((account) => (
            <li key={account.id} className="flex flex-col gap-3 rounded-card border border-mist bg-white p-4">
              <div className="flex flex-col gap-1">
                <p className="text-base font-medium break-all">{account.email ?? "ChatGPT account"}</p>
                <p className="text-sm text-ink/80">{statusOf(account)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {!account.signedIn || !account.planUsage ? (
                  <form method="post" action="/api/host/signin">
                    <input type="hidden" name="account" value={account.id} />
                    <button type="submit" className={quietButton}>
                      Sign in again
                    </button>
                  </form>
                ) : null}
                {account.signedIn ? (
                  <form method="post" action="/api/host/signout">
                    <input type="hidden" name="account" value={account.id} />
                    <button type="submit" className={quietButton}>
                      Sign out
                    </button>
                  </form>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-card border border-mist bg-white p-4 text-base">Nobody has signed in yet.</p>
      )}

      <form method="post" action="/api/host/signin">
        <button type="submit" className={`${primaryButton} w-full`}>
          {accounts.length > 0 ? "Sign in another person" : "Sign in with ChatGPT"}
        </button>
      </form>

      <p className="text-sm text-ink/80">
        You will be sent to ChatGPT and brought back here. It does not give Cloud Wine access to your ChatGPT
        conversations.
      </p>
      <p className="text-sm text-ink/80">
        Signing in adds the person to the{" "}
        <Link href="/host/members" className="font-medium text-sky underline">
          household
        </Link>
        , where you can pair their phone.
      </p>
      {provider !== "chatgpt" ? (
        <p className="text-sm text-ink/80">
          Signing in is saved, but it is only used once <code>AI_PROVIDER=chatgpt</code> is set in{" "}
          <code>.env.local</code>. It is currently <code>{provider}</code>.
        </p>
      ) : null}
    </main>
  );
}
