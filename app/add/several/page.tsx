import { RapidAdd } from "@/components/RapidAdd";

export const metadata = { title: "Add several bottles" };

/** Rapid add: photograph several bottles in a row, then check them as a batch. */
export default function AddSeveralPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-5 px-6 pt-8">
      <RapidAdd />
    </main>
  );
}
