import { redirect } from "next/navigation";
import { UnplacedBottles } from "@/components/UnplacedBottles";
import { cabinetPicture, unplacedBottles } from "@/lib/cabinet/places";
import { getDb } from "@/lib/db";

export const metadata = { title: "Not placed yet" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

/** The bottles in the cellar that have no place in the cabinet, to be placed in two taps each: /cabinet/unplaced. */
export default function UnplacedPage() {
  const db = getDb();
  const { hasRacks, wines } = unplacedBottles(db);
  // Nowhere to put a bottle yet: the Cabinet screen says how to start.
  if (!hasRacks) redirect("/cabinet");
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-6 pb-10">
      <UnplacedBottles picture={cabinetPicture(db)} wines={wines} />
    </main>
  );
}
