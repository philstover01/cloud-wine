import Link from "next/link";
import { AddBottle } from "@/components/AddBottle";
import { Cellar } from "@/components/Cellar";
import { ResearchProgress } from "@/components/ResearchProgress";
import { Wordmark } from "@/components/Wordmark";
import { cellarInventory } from "@/lib/cellar/inventory";
import { parseCellarFilters } from "@/lib/cellar/list";
import { getDb, listLog } from "@/lib/db";

// Always read from the database as it is now.
export const dynamic = "force-dynamic";

type HomePageProps = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

/** The cellar home: what is in the cellar and what to drink first. Adding a bottle is one tap away. */
export default async function HomePage({ searchParams }: HomePageProps) {
  const today = new Date();
  const db = getDb();
  const wines = cellarInventory(db, today);

  if (wines.length === 0) {
    return (
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center gap-4 px-6 pt-16 pb-44 text-center">
        <h1>
          <Wordmark className="text-6xl" />
        </h1>
        <p className="text-base text-ink/80">
          Your household&rsquo;s wine list. Start by photographing a label.
        </p>
        <ResearchProgress />
        {/* An emptied cellar still has a history. */}
        {listLog(db).length > 0 && (
          <nav aria-label="More" className="flex gap-6">
            <Link href="/log" className="flex min-h-11 items-center text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky">
              The full log
            </Link>
            <Link href="/events" className="flex min-h-11 items-center text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky">
              Events
            </Link>
          </nav>
        )}
        <AddBottle />
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center gap-5 px-4 pt-8 pb-48">
      <h1>
        <Wordmark className="text-5xl" />
      </h1>
      <ResearchProgress />
      <Link
        href="/open"
        className="flex min-h-12 w-full items-center justify-center rounded-card border border-mist bg-white px-4 text-base font-medium text-burgundy active:bg-mist/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
      >
        What should we open?
      </Link>
      <Cellar
        wines={wines}
        year={today.getFullYear()}
        initialFilters={parseCellarFilters((await searchParams) ?? {})}
      />
      <nav aria-label="More" className="flex flex-wrap justify-center gap-x-6">
        <Link
          href="/map"
          className="flex min-h-11 items-center text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
        >
          The map
        </Link>
        <Link
          href="/log"
          className="flex min-h-11 items-center text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
        >
          The full log
        </Link>
        <Link
          href="/events"
          className="flex min-h-11 items-center text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
        >
          Events
        </Link>
      </nav>
      <AddBottle />
    </main>
  );
}
