import Link from "next/link";
import { AddBottle } from "@/components/AddBottle";
import { ConfirmBottle } from "@/components/ConfirmBottle";
import { isPhotoId } from "@/lib/photos/storage";
import { PageHeading } from "@/components/PageHeading";

export const metadata = { title: "Add a bottle" };

/** The ways to add besides one photo, which the fixed button at the bottom takes. */
const OTHER_WAYS = [
  { href: "/add/several", label: "Add several in a row", hint: "Photograph one label after another, then check them together." },
  { href: "/add/by-hand", label: "Type one in", hint: "For a bottle without a label to photograph." },
  { href: "/cabinet/walk", label: "Walk the rack", hint: "Go along a rack place by place, so each bottle gets its place as you add it." },
  { href: "/import", label: "Import from another app", hint: "A CellarTracker or InVintory export." },
] as const;

type AddPageProps = { searchParams: Promise<{ photo?: string | string[] }> };

/**
 * /add?photo=2026/….jpg is the confirm screen, reached straight after taking
 * the photo. /add by itself is where "Add" in the bar at the top leads: the
 * camera is one tap away at the bottom, and the other ways to add are listed.
 */
export default async function AddPage({ searchParams }: AddPageProps) {
  const { photo } = await searchParams;
  const photoId = typeof photo === "string" && isPhotoId(photo) ? photo : null;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 px-6 pt-8">
      {photoId ? (
        <ConfirmBottle key={photoId} photoId={photoId} />
      ) : (
        <>
          <PageHeading>Add a bottle</PageHeading>
          <p className="text-base text-ink/80">
            Photograph the label with the button at the bottom and the details are read for you.
          </p>
          <nav aria-label="Other ways to add" className="flex flex-col pb-24">
            {OTHER_WAYS.map(({ href, label, hint }) => (
              <Link
                key={href}
                href={href}
                aria-label={label}
                aria-describedby={`${href.slice(1).replace("/", "-")}-hint`}
                className="flex min-h-12 flex-col justify-center border-b border-mist py-2 first:border-t focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky active:bg-mist/30"
              >
                <span className="text-base font-medium text-sky underline underline-offset-2">{label}</span>
                <span id={`${href.slice(1).replace("/", "-")}-hint`} className="text-sm text-ink/80">
                  {hint}
                </span>
              </Link>
            ))}
          </nav>
          <AddBottle />
        </>
      )}
    </main>
  );
}
