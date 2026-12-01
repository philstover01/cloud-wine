// Shared by the browser (downscale before upload) and the server (reject
// anything larger). No Node imports here.

/** Longest edge of an uploaded label photo, in pixels. */
export const MAX_PHOTO_EDGE = 1600;

/** JPEG quality used when the browser re-encodes a photo. */
export const PHOTO_JPEG_QUALITY = 0.82;

/** The server refuses uploads larger than this. */
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

/** Scales a size down to fit within `maxEdge`, keeping its shape. Never scales up. */
export function fitWithin(width: number, height: number, maxEdge: number = MAX_PHOTO_EDGE) {
  const longest = Math.max(width, height);
  if (!(longest > 0) || longest <= maxEdge) return { width, height };
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
