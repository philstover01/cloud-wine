import { AddBottle } from "@/components/AddBottle";
import { ConfirmBottle } from "@/components/ConfirmBottle";
import { isPhotoId } from "@/lib/photos/storage";

export const metadata = { title: "Add a bottle" };

type AddPageProps = { searchParams: Promise<{ photo?: string | string[] }> };

/**
 * /add?photo=2026/….jpg is the confirm screen, reached straight after taking
 * the photo. /add by itself is where "Add" in the bar at the top leads: the
 * camera is one tap away, with the other ways to add under it.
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
          <h1 className="text-2xl font-semibold text-burgundy">Add a bottle</h1>
          <p className="pb-44 text-base text-ink/80">
            Photograph the label and the details are read for you. Several bottles in a row, or typing one in, are just
            under the button.
          </p>
          <AddBottle />
        </>
      )}
    </main>
  );
}
