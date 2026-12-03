import Link from "next/link";
import { WhatToOpen } from "@/components/WhatToOpen";
import { getDb, listBottles } from "@/lib/db";

export const metadata = { title: "What should we open?" };

// Always read from the database as it is now.
export const dynamic = "force-dynamic";

/** Suggestions from the cellar for a dinner or an event, one tap from home. */
export default function WhatToOpenPage() {
  const empty = listBottles(getDb(), { status: "in_cellar" }).length === 0;
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 pt-8 pb-10">
      <h1 className="text-center text-2xl font-semibold text-burgundy">What should we open?</h1>
      {empty ? (
        <>
          <p className="text-center text-base text-ink/80">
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
          <p className="text-center text-sm text-ink/80">
            Say what the evening is and we will pick a few bottles from the cellar.
          </p>
          <WhatToOpen />
        </>
      )}
    </main>
  );
}
