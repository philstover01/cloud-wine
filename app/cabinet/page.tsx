import Link from "next/link";
import { CabinetView } from "@/components/CabinetView";
import { PageHeading } from "@/components/PageHeading";
import { UnplacedLink } from "@/components/UnplacedLink";
import { cabinetPicture, cabinetTotals, findWine, unplacedBottles } from "@/lib/cabinet/places";
import { unplacedTotal } from "@/lib/cabinet/unplaced";
import { countOf } from "@/lib/cellar/list";
import { getDb } from "@/lib/db";

export const metadata = { title: "The cabinet" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

type CabinetPageProps = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

const QUIET_LINK =
  "flex min-h-11 items-center text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky";
const PRIMARY =
  "flex min-h-14 items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:opacity-90";

/** Where each bottle sits: /cabinet, and /cabinet?wine=12 to find a wine's bottles. */
export default async function CabinetPage({ searchParams }: CabinetPageProps) {
  const db = getDb();
  const today = new Date();
  const picture = cabinetPicture(db, today);
  const hasRacks = picture.cabinets.some((cabinet) => cabinet.sections.length > 0);
  const wineParam = (await searchParams)?.wine;
  const wineId = typeof wineParam === "string" && /^[1-9]\d{0,14}$/.test(wineParam) ? Number(wineParam) : null;
  const found = wineId !== null ? (findWine(db, wineId, today) ?? null) : null;
  const totals = cabinetTotals(picture);
  const unplaced = unplacedBottles(db).wines;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-6 pb-10">
      <PageHeading>The cabinet</PageHeading>
      {!hasRacks ? (
        <>
          <p className="text-base text-ink/80">
            Set up your cabinet once (its racks or shelves, and how many bottles each row holds) and every bottle can have a
            place you can find again.
          </p>
          <Link href="/cabinet/setup" className={PRIMARY}>
            Set up the cabinet
          </Link>
        </>
      ) : (
        <>
          <p className="text-sm text-ink/80 tabular-nums">
            {countOf(totals.placed, "bottle")} in place, room for {totals.capacity}.
          </p>
          <UnplacedLink count={unplacedTotal(unplaced)} />
          <CabinetView picture={picture} found={found} unplaced={unplaced} />
          <nav aria-label="Cabinet" className="flex flex-wrap gap-x-6">
            <Link href="/cabinet/walk" className={QUIET_LINK}>
              Walk the rack
            </Link>
            <Link href="/cabinet/setup" className={QUIET_LINK}>
              Change the layout
            </Link>
            <Link href="/cabinet/markers" className={QUIET_LINK}>
              Print row markers
            </Link>
          </nav>
        </>
      )}
    </main>
  );
}
