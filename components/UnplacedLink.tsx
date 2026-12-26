import Link from "next/link";
import { unplacedWords } from "@/lib/cabinet/unplaced";

/** "3 bottles not placed yet", on the cellar home and the Cabinet screen. Opens the list of them. Nothing when there are none. */
export function UnplacedLink({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <Link
      href="/cabinet/unplaced"
      className="flex min-h-11 w-full items-center justify-between gap-2 rounded-card border border-mist bg-white px-3 text-sm text-ink tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:bg-mist/30"
    >
      {unplacedWords(count)}
      <span className="text-sky underline underline-offset-2">Place {count === 1 ? "it" : "them"}</span>
    </Link>
  );
}
