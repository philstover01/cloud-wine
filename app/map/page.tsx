import Link from "next/link";
import { CellarMap } from "@/components/CellarMap";
import { getDb } from "@/lib/db";
import { parseMapScope } from "@/lib/map/pins";
import { mapBottles } from "@/lib/map/read";

export const metadata = { title: "The map" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

type MapPageProps = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

/** Where the wines come from, on a map: /map. */
export default async function MapPage({ searchParams }: MapPageProps) {
  const bottles = mapBottles(getDb());
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-4 pb-10">
      <Link
        href="/"
        className="flex min-h-11 items-center self-start text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
      >
        Back to the cellar
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-burgundy">The map</h1>
        <p className="text-base text-ink/80">Where your wines come from.</p>
      </div>
      <CellarMap bottles={bottles} initialScope={parseMapScope((await searchParams) ?? {})} />
    </main>
  );
}
