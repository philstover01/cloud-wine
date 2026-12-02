import { AddBottle } from "@/components/AddBottle";
import { ResearchProgress } from "@/components/ResearchProgress";
import { Wordmark } from "@/components/Wordmark";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center gap-4 px-6 pt-16 pb-44 text-center">
      <h1>
        <Wordmark className="text-6xl" />
      </h1>
      <p className="text-base text-ink/80">
        Your household&rsquo;s wine list. Start by photographing a label.
      </p>
      <ResearchProgress />
      <AddBottle />
    </main>
  );
}
