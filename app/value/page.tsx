import { CellarValue } from "@/components/CellarValue";
import { PageHeading } from "@/components/PageHeading";
import { getDb } from "@/lib/db";
import { readCellarValue } from "@/lib/value/read";

export const metadata = { title: "Cellar value" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

/** What the cellar is worth, as an estimate: /value. */
export default function ValuePage() {
  const value = readCellarValue(getDb(), new Date());
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-4 pb-10">
      <div className="flex flex-col gap-1">
        <PageHeading>Cellar value</PageHeading>
        <p className="text-base text-ink/80">A rough idea of what the bottles in the cellar are worth.</p>
      </div>
      <CellarValue value={value} />
    </main>
  );
}
