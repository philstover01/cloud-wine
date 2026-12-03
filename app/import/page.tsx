import { ImportBottles } from "@/components/ImportBottles";

export const metadata = { title: "Bring in a cellar" };

/** Bring in a cellar exported from CellarTracker or InVintory: /import. */
export default function ImportPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-5 px-6 pt-8">
      <ImportBottles />
    </main>
  );
}
