import Link from "next/link";
import { ConfirmBottle } from "@/components/ConfirmBottle";
import { isPhotoId } from "@/lib/photos/storage";

export const metadata = { title: "Check the label" };

type AddPageProps = { searchParams: Promise<{ photo?: string | string[] }> };

/** The confirm screen: /add?photo=2026/….jpg, reached straight after taking the photo. */
export default async function AddPage({ searchParams }: AddPageProps) {
  const { photo } = await searchParams;
  const photoId = typeof photo === "string" && isPhotoId(photo) ? photo : null;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-5 px-6 pt-8">
      {photoId ? (
        <ConfirmBottle key={photoId} photoId={photoId} />
      ) : (
        <>
          <h1 className="text-2xl font-semibold text-burgundy">No photo to check</h1>
          <p className="text-base text-ink/80">Start by photographing a label.</p>
          <Link
            href="/"
            className="flex min-h-14 items-center justify-center rounded-card bg-burgundy px-6 text-base font-medium text-canvas"
          >
            Back to the start
          </Link>
        </>
      )}
    </main>
  );
}
