import { countOf } from "@/lib/cellar/list";

/** A route's `:id`, or null when it is not one. */
export const parseId = (value: string): number | null => (/^[1-9]\d{0,14}$/.test(value) ? Number(value) : null);

/** Why a rack or cabinet with bottles in it is not removed or changed straight away. */
export function inUseWords(bottles: number, what: "cabinet" | "rack" | "change"): string {
  const sit = `${countOf(bottles, "bottle")} ${bottles === 1 ? "sits" : "sit"}`;
  if (what === "change") return `${sit} in places this change would take away. Move ${bottles === 1 ? "it" : "them"} first.`;
  return `${sit} in this ${what}. Removing it keeps ${bottles === 1 ? "that bottle" : "them"} in the cellar with no place noted.`;
}

/** What the person reads when a bottle cannot go in a place. */
export const PLACE_PROBLEMS = {
  "not-found": "That bottle is not on the list.",
  "not-in-cellar": "That bottle has been opened, so it has no place in the cabinet.",
  "no-such-place": "That place is not in the cabinet.",
  taken: "Another bottle is in that place. Pick a free one.",
  full: "That bin is full.",
} as const;
