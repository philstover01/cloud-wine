import { WalkTheRack } from "@/components/WalkTheRack";
import { cabinetPicture } from "@/lib/cabinet/places";
import { getDb } from "@/lib/db";

export const metadata = { title: "Walk the rack" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

/** Guided loading: name each place of a rack in turn and photograph the bottle there. */
export default function WalkPage() {
  const picture = cabinetPicture(getDb());
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-6">
      <WalkTheRack picture={picture} />
    </main>
  );
}
