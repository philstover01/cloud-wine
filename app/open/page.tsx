import Link from "next/link";
import { WhatToOpen } from "@/components/WhatToOpen";
import { getDb, listBottles } from "@/lib/db";
import { PageHeading } from "@/components/PageHeading";

export const metadata = { title: "What should we open?" };

// Always read from the database as it is now.
export const dynamic = "force-dynamic";

/** Suggestions from the cellar for a dinner or an event, one tap from home. */
export default function WhatToOpenPage() {
  const empty = listBottles(getDb(), { status: "in_cellar" }).length === 0;
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 pt-8 pb-10">
      <PageHeading>What should we open?</PageHeading>
      {empty ? (
        <>
          <p className="text-base text-ink/80">
            There is nothing in the cellar to choose from yet. Add a bottle first.
          </p>
          <Link
            href="/"
            className="mx-auto flex min-h-11 items-center px-4 text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
          >
            Back to the start
          </Link>
        </>
      ) : (
        <>
          <p className="text-sm text-ink/80">
            Say what the evening is and we will pick a few bottles from the cellar.
          </p>
          <WhatToOpen />
        </>
      )}
    </main>
  );
}
