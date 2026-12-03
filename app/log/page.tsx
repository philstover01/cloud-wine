import Link from "next/link";
import { Log } from "@/components/Log";
import { getDb } from "@/lib/db";
import { parseLogView } from "@/lib/log/log";
import { logBottles } from "@/lib/log/read";

export const metadata = { title: "The full log" };
// Always read from the database as it is now.
export const dynamic = "force-dynamic";

type LogPageProps = { searchParams?: Promise<Record<string, string | string[] | undefined>> };

/** Every bottle ever logged, in the cellar or drunk: /log. */
export default async function LogPage({ searchParams }: LogPageProps) {
  const bottles = logBottles(getDb());
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pt-4 pb-10">
      <Link
        href="/"
        className="flex min-h-11 items-center self-start text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
      >
        Back to the cellar
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-burgundy">The full log</h1>
        <p className="text-base text-ink/80">Every bottle you have logged, in the cellar and drunk.</p>
      </div>
      <Log bottles={bottles} initialView={parseLogView((await searchParams) ?? {})} />
      <Link
        href="/import"
        className="flex min-h-11 items-center self-start text-sm text-sky underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky"
      >
        Bring in a cellar from another app
      </Link>
    </main>
  );
}
