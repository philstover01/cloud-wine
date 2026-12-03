import { ManualAdd } from "@/components/ManualAdd";

export const metadata = { title: "Add a bottle by hand" };

/** Add a bottle by typing, one tap from home. */
export default function AddByHandPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 pt-8">
      <ManualAdd />
    </main>
  );
}
