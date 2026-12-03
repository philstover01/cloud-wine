// The browser's half of label photos: send one, discard one. No Node imports here.

const UPLOAD_FAILED = "That photo did not save. Try again.";

/**
 * Uploads a label photo (shrunk first by `prepare`) and returns its id,
 * "2026/….jpg". Throws an Error whose message can be shown as it is.
 */
export async function uploadPhoto(file: Blob, prepare: (file: Blob) => Promise<Blob>): Promise<string> {
  let result: { id?: string; error?: string } | null;
  let ok: boolean;
  try {
    const body = new FormData();
    body.append("photo", await prepare(file), "label.jpg");
    const response = await fetch("/api/photos", { method: "POST", body });
    ok = response.ok;
    result = (await response.json().catch(() => null)) as typeof result;
  } catch {
    throw new Error(UPLOAD_FAILED);
  }
  if (!ok || !result?.id) throw new Error(result?.error || UPLOAD_FAILED);
  return result.id;
}

/** Removes an uploaded photo that is not wanted after all. False if that did not work. */
export async function discardPhoto(photoId: string): Promise<boolean> {
  try {
    const response = await fetch(`/api/photos/${photoId}`, { method: "DELETE" });
    return response.ok;
  } catch {
    return false;
  }
}
