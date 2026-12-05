// Shared by the screens shown after bottles are added. No database here.

import { countOf } from "./list";

/**
 * The line under "Added to the cellar": how many bottles were added and, when
 * the wine was already on the list, how many of it are in the cellar now.
 * "3 bottles added. A new wine for the list." / "2 bottles added, now 5 in the cellar."
 */
export function addedWords({ added, matched, bottlesInCellar }: { added: number; matched: boolean; bottlesInCellar: number }): string {
  if (added === 0) return `Already added. Now ${bottlesInCellar} in the cellar.`;
  const bottles = `${countOf(added, "bottle")} added`;
  return matched ? `${bottles}, now ${bottlesInCellar} in the cellar.` : `${bottles}. A new wine for the list.`;
}
