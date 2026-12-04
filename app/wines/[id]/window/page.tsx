import Link from "next/link";
import { DrinkingWindow } from "@/components/DrinkingWindow";
import { getDb, getWine } from "@/lib/db";
import { researchReport } from "@/lib/research/report";
import { describeWine } from "@/lib/wines/describe";
import { PageHeading } from "@/components/PageHeading";

export const metadata = { title: "Drinking window" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

type WindowPageProps = { params: Promise<{ id: string }> };

/** A wine's drinking window, its own dates and a fresh look: /wines/12/window. */
export default async function WindowPage({ params }: WindowPageProps) {
  const { id } = await params;
  const db = getDb();
  const wine = /^[1-9]\d{0,14}$/.test(id) ? getWine(db, Number(id)) : undefined;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 pt-8">
      {wine ? (
        <DrinkingWindow wineId={wine.id} wineName={describeWine(wine)} report={researchReport(db, wine.id)} />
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
