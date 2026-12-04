import Link from "next/link";
import { EditWine } from "@/components/EditWine";
import { getDb, getWine, listBottles } from "@/lib/db";
import { PageHeading } from "@/components/PageHeading";

export const metadata = { title: "Change this wine" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

type EditWinePageProps = { params: Promise<{ id: string }> };

/** Edit a wine's details and its bottle count: /wines/12/edit. */
export default async function EditWinePage({ params }: EditWinePageProps) {
  const { id } = await params;
  const db = getDb();
  const wine = /^[1-9]\d{0,14}$/.test(id) ? getWine(db, Number(id)) : undefined;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 pt-8">
      {wine ? (
        <EditWine
          // A fresh form whenever the stored wine changes.
          key={`${wine.id}-${wine.updatedAt}`}
          wineId={wine.id}
          wine={{
            producer: wine.producer,
            name: wine.name,
            vintage: wine.vintage,
            appellation: wine.appellation,
            region: wine.region,
            subRegion: wine.subRegion,
            country: wine.country,
            vineyard: wine.vineyard,
            grapes: wine.grapes,
            colour: wine.colour,
            style: wine.style,
          }}
          bottlesInCellar={listBottles(db, { wineId: wine.id, status: "in_cellar" }).length}
        />
      ) : (
        <>
          <PageHeading>That wine is not on the list</PageHeading>
          <p className="text-base text-ink/80">It may have been changed on another phone.</p>
          <Link
            href="/"
            className="flex min-h-14 items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas"
          >
            Back to the start
          </Link>
        </>
      )}
    </main>
  );
}
