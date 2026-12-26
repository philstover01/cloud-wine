import Link from "next/link";
import { AddBottle } from "@/components/AddBottle";
import { Cellar } from "@/components/Cellar";
import { ResearchProgress } from "@/components/ResearchProgress";
import { UnplacedLink } from "@/components/UnplacedLink";
import { unplacedBottles } from "@/lib/cabinet/places";
import { unplacedTotal } from "@/lib/cabinet/unplaced";
import { cellarInventory } from "@/lib/cellar/inventory";
import { parseCellarFilters } from "@/lib/cellar/list";
import { getDb, listLog } from "@/lib/db";
import { readCellarValue } from "@/lib/value/read";
import { cellarValueLine } from "@/lib/value/value";
import { PageHeading } from "@/components/PageHeading";

// Always read from the database as it is now.
export const dynamic = "force-dynamic";

type HomePageProps = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

const QUIET_LINK =
  "flex min-h-11 items-center text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";

/**
 * The cellar home: what is in the cellar and what to drink first, compact
 * enough that a hundred bottles is not a long scroll. The wordmark is in the
 * bar at the top; "What should we open?" is under More. Adding a bottle is one
 * tap away at the bottom.
 */
export default async function HomePage({ searchParams }: HomePageProps) {
  const today = new Date();
  const db = getDb();
  const wines = cellarInventory(db, today);

  if (wines.length === 0) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-6 pt-16 pb-28">
        <PageHeading>Nothing in the cellar yet</PageHeading>
        <p className="text-base text-ink/80">
          Your household&rsquo;s wine list. Start by photographing a label.
        </p>
        <ResearchProgress />
        {/* An emptied cellar still has a history. */}
        {listLog(db).length > 0 && (
          <nav aria-label="More" className="flex gap-6">
            <Link href="/log" className={QUIET_LINK}>
              The full log
            </Link>
            <Link href="/events" className={QUIET_LINK}>
              Events
            </Link>
          </nav>
        )}
        <AddBottle />
      </main>
    );
  }

  const valueLine = cellarValueLine(readCellarValue(db, today));
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center gap-3 px-3 pt-3 pb-24">
      <h1 className="sr-only">Your cellar</h1>
      <ResearchProgress />
      <UnplacedLink count={unplacedTotal(unplacedBottles(db).wines)} />
      <Cellar
        wines={wines}
        year={today.getFullYear()}
        initialFilters={parseCellarFilters((await searchParams) ?? {})}
      />
      {valueLine && (
        <Link href="/value" data-testid="cellar-value" className={`${QUIET_LINK} tabular-nums`}>
          {valueLine}
        </Link>
      )}
      <nav aria-label="More" className="flex flex-wrap justify-center gap-x-6">
        <Link href="/map" className={QUIET_LINK}>
          The map
        </Link>
        <Link href="/log" className={QUIET_LINK}>
          The full log
        </Link>
        <Link href="/events" className={QUIET_LINK}>
          Events
        </Link>
      </nav>
      <AddBottle />
    </main>
  );
}
