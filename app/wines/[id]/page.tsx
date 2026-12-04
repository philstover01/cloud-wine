import { headers } from "next/headers";
import Link from "next/link";
import { WinePage } from "@/components/WinePage";
import { aiMemberOf, getAccountFromHeaders } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { winePage } from "@/lib/wines/page";
import { PageHeading } from "@/components/PageHeading";

export const metadata = { title: "Wine" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

type WinePageRouteProps = { params: Promise<{ id: string }> };

/** One wine, its drinking window and its bottles: /wines/12. */
export default async function WinePageRoute({ params }: WinePageRouteProps) {
  const { id } = await params;
  const today = new Date();
  // Whose phone this is, so the page can say when research is off for them until they sign in with ChatGPT.
  const account = getAccountFromHeaders(await headers());
  const asker = account ? aiMemberOf(account) : undefined;
  const wine = /^[1-9]\d{0,14}$/.test(id) ? winePage(getDb(), Number(id), today, asker) : undefined;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-4 pt-4 pb-10">
      {wine ? (
        <WinePage wine={wine} today={today} />
      ) : (
        <div className="flex flex-col gap-5 px-2 pt-4">
          <PageHeading>That wine is not on the list</PageHeading>
          <p className="text-base text-ink/80">It may have been changed on another phone.</p>
          <Link
            href="/"
            className="flex min-h-14 items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas"
          >
            Back to the start
          </Link>
        </div>
      )}
    </main>
  );
}
