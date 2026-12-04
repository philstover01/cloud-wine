/**
 * Details of a wine that research may fill in when the label did not give
 * them: the vineyard, the appellation, the sub-region, the region, the
 * country and the grapes. Research
 * only ever fills a detail that is empty, and a detail it filled is marked as
 * "from research" until a person changes it. No database in here, so screens
 * can import it.
 */
import type { ResearchedField } from "@/lib/db";
import { isBroadlyLabeled } from "@/lib/origins/lookup";

export type { ResearchedField };

export const RESEARCHED_FIELDS = [
  "vineyard",
  "appellation",
  "subRegion",
  "region",
  "country",
  "grapes",
] as const satisfies readonly ResearchedField[];

/** The details of a wine that research can fill in. */
export type FillableDetails = {
  appellation: string | null;
  region: string | null;
  subRegion?: string | null;
  country: string | null;
  vineyard?: string | null;
  grapes: string[];
};

const PLACE_FIELDS = ["vineyard", "appellation", "subRegion", "region", "country"] as const;

// What may be filled for a wine labeled with a whole state or country: never a narrower place.
const BROAD_PLACE_FIELDS: readonly (typeof PLACE_FIELDS)[number][] = ["country"];

const text = (value: string | null | undefined) => value?.trim() ?? "";
const grapeList = (grapes: readonly string[] | null | undefined) => (grapes ?? []).map(text).filter(Boolean);

/** Whether a wine has nothing in this detail. */
function isEmpty(wine: FillableDetails, field: ResearchedField): boolean {
  return field === "grapes" ? grapeList(wine.grapes).length === 0 : text(wine[field]) === "";
}

/**
 * What research may add to a wine: only details the wine has nothing in, and
 * only where the research found something. Whatever a person typed or
 * confirmed, and whatever an earlier research filled, is never in the answer.
 *
 * A wine labeled with a whole state or country ("California", "Vin de France")
 * is usually a blend of several areas, so it is never given a narrower
 * appellation, sub-region, region or vineyard: only its country and grapes may
 * be filled. Where its grapes come from is kept with the research instead.
 */
export function detailsToFill(wine: FillableDetails, found: FillableDetails | null | undefined): Partial<FillableDetails> {
  const fill: Partial<FillableDetails> = {};
  if (!found) return fill;
  const fields = isBroadlyLabeled(wine) ? BROAD_PLACE_FIELDS : PLACE_FIELDS;
  for (const field of fields) {
    const value = text(found[field]);
    if (value && isEmpty(wine, field)) fill[field] = value;
  }
  const grapes = grapeList(found.grapes);
  if (grapes.length > 0 && isEmpty(wine, "grapes")) fill.grapes = grapes;
  return fill;
}

/** Whether what is filled in includes the appellation, the sub-region, the region or the country. */
export function fillsPlace(fill: Partial<FillableDetails>): boolean {
  return PLACE_FIELDS.some((field) => field !== "vineyard" && fill[field] !== undefined);
}

function sameDetail(before: FillableDetails, after: FillableDetails, field: ResearchedField): boolean {
  if (field !== "grapes") return text(before[field]) === text(after[field]);
  const a = grapeList(before.grapes);
  const b = grapeList(after.grapes);
  return a.length === b.length && a.every((grape, index) => grape === b[index]);
}

/**
 * The marks that are left after a person edits a wine: a detail they changed
 * is theirs from then on, and one they left as it was stays "from research".
 */
export function stillFromResearch(
  marked: readonly ResearchedField[],
  before: FillableDetails,
  after: FillableDetails,
): ResearchedField[] {
  return RESEARCHED_FIELDS.filter(
    (field) => marked.includes(field) && !isEmpty(after, field) && sameDetail(before, after, field),
  );
}

const FIELD_WORDS: Record<ResearchedField, string> = {
  vineyard: "vineyard",
  appellation: "appellation",
  subRegion: "sub-region",
  region: "region",
  country: "country",
  grapes: "grapes",
};

/** "The region, country and grapes are from research, not the label." Empty when nothing is. */
export function fromResearchLine(marked: readonly ResearchedField[]): string {
  const words = RESEARCHED_FIELDS.filter((field) => marked.includes(field)).map((field) => FIELD_WORDS[field]);
  if (words.length === 0) return "";
  const list = words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  // "grapes" alone is plural; any other single detail is singular.
  const verb = words.length === 1 && words[0] !== "grapes" ? "is" : "are";
  return `The ${list} ${verb} from research, not the label.`;
}
