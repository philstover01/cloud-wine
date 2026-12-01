import { Wordmark } from "@/components/Wordmark";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <h1>
        <Wordmark className="text-6xl" />
      </h1>
      <p className="text-base text-ink/80">
        Your household&rsquo;s wine list. The cellar is still being set up.
      </p>
    </main>
  );
}
