/**
 * When two labels are the same wine. A wine is identified by its producer, its
 * name and its vintage; spelling differences that a label reader or a thumb
 * typist would introduce (case, accents, punctuation, spacing) do not count.
 */

/** Lower-case, strip accents and punctuation: "Château d'Ormée" becomes "chateau d ormee". */
export function normaliseForMatch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type WineIdentity = { producer: string; name: string; vintage: number | null };

/** Two wines with the same key are the same wine. A null vintage is non-vintage. */
export function wineIdentityKey(wine: WineIdentity): string {
  return `${normaliseForMatch(wine.producer)}|${normaliseForMatch(wine.name)}|${wine.vintage ?? "nv"}`;
}
