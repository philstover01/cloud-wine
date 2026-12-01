import { fitWithin, MAX_PHOTO_EDGE, PHOTO_JPEG_QUALITY } from "./limits";

/**
 * Shrinks a camera photo in the browser before upload: longest edge
 * MAX_PHOTO_EDGE, re-encoded as JPEG, EXIF rotation applied. Returns the
 * original file untouched if the browser cannot decode it; the server's size
 * cap still applies.
 */
export async function downscalePhoto(file: Blob): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    try {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, MAX_PHOTO_EDGE);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) return file;
      context.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", PHOTO_JPEG_QUALITY),
      );
      return blob ?? file;
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}
