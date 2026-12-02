import type { WineIdentity } from "./identity";

/** A wine in a line of text: "Castello Vennaro Rocche Alte 2016", or "… NV" for non-vintage. */
export function describeWine(wine: WineIdentity): string {
  return [wine.producer.trim(), wine.name.trim(), wine.vintage ?? "NV"].filter((part) => part !== "").join(" ");
}
