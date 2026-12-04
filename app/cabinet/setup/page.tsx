import { CabinetSetup } from "@/components/CabinetSetup";
import { PageHeading } from "@/components/PageHeading";
import { cabinetPicture } from "@/lib/cabinet/places";
import { getDb } from "@/lib/db";

export const metadata = { title: "Set up the cabinet" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

/** The cabinet's layout, set up once: cabinets, their racks or shelves, and each rack's rows. */
export default function CabinetSetupPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-6 pb-10">
      <PageHeading>Set up the cabinet</PageHeading>
      <CabinetSetup picture={cabinetPicture(getDb())} />
    </main>
  );
}
