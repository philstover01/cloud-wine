/**
 * A wine's place as a ladder: country › region › sub-region › appellation ›
 * vineyard ("United States › California › Central Coast › Santa Barbara
 * County › Santa Ynez Valley › Sta. Rita Hills"). The bundled table supplies
 * the rungs between the country and the most specific place it knows, so a
 * wine that names only "Sta. Rita Hills" still sits under California. Pure: no
 * database, so screens may import it.
 *
 * The same ladder, without the vineyard, is the wine's path for browsing the
 * cellar and the map by place (`placeTree`).
 */
import { normaliseForMatch } from "@/lib/wines/identity";
import { PLACE_FIELDS, type Place, findPlace, knownCountry, placeChain } from "./lookup";

/** A wine's place, as far as it is known. */
export type WinePlace = Place & { vineyard?: string | null };

export type LadderRung = {
  name: string;
  /** "About this place" from the table; null for a place the table has no line for, a country or a vineyard. */
  about: string | null;
  kind: "country" | "place" | "vineyard";
};

const text = (value: string | null | undefined) => value?.trim() ?? "";
const sameName = (a: string, b: string) => normaliseForMatch(a) === normaliseForMatch(b);

/**
 * The wine's place, broadest first. The most specific field the table knows
 * (appellation, then sub-region, then region) gives the rungs above it; fields
 * narrower than that which the table does not know follow as written. A wine
 * the table knows nothing about is its country, region, sub-region and
 * appellation as written. The vineyard, when there is one, is the last rung.
 */
export function placeLadder(place: WinePlace): LadderRung[] {
  const rungs: LadderRung[] = [];
  const add = (name: string, about: string | null, kind: LadderRung["kind"]) => {
    if (name !== "" && !rungs.some((rung) => sameName(rung.name, name))) rungs.push({ name, about, kind });
  };
  const country = knownCountry(place.country) ?? text(place.country);

  const index = PLACE_FIELDS.findIndex((field) => findPlace(place[field], place.country));
  if (index === -1) {
    add(country, null, "country");
    for (const field of ["region", "subRegion", "appellation"] as const) add(text(place[field]), null, "place");
  } else {
    const entry = findPlace(place[PLACE_FIELDS[index]], place.country)!;
    add(knownCountry(place.country) ?? entry.country, null, "country");
    for (const step of placeChain(entry)) add(step.name, step.about, "place");
    // Narrower fields the table does not have, as the wine writes them ("Somewhere small" under Napa Valley).
    for (const field of PLACE_FIELDS.slice(0, index).reverse()) {
      const name = text(place[field]);
      if (name !== "" && !findPlace(name, place.country)) add(name, null, "place");
    }
  }
  add(text(place.vineyard), null, "vineyard");
  return rungs;
}

/** "United States › California › Sta. Rita Hills". Empty when the wine names no place. */
export function ladderLine(rungs: readonly LadderRung[]): string {
  return rungs.map((rung) => rung.name).join(" › ");
}

/** The most specific rung with an "About this place" line, if any. */
export function aboutThePlace(rungs: readonly LadderRung[]): { name: string; about: string } | null {
  for (let i = rungs.length - 1; i >= 0; i -= 1) {
    const { name, about } = rungs[i];
    if (about) return { name, about };
  }
  return null;
}

/** The wine's path for browsing by place: its ladder without the vineyard. Empty when it names no place. */
export function placePath(place: WinePlace): string[] {
  return placeLadder(place)
    .filter((rung) => rung.kind !== "vineyard")
    .map((rung) => rung.name);
}

/** True when `path` starts with every rung of `prefix`, however each is spelled. An empty prefix matches all. */
export function pathStartsWith(path: readonly string[], prefix: readonly string[]): boolean {
  return prefix.length <= path.length && prefix.every((name, i) => sameName(name, path[i]));
}

/** One place to browse by, with what is under it. */
export type PlaceNode = {
  name: string;
  /** From the country down to this place. */
  path: string[];
  /** Everything at this place or under it. */
  count: number;
  /** What stops at this place, naming nothing narrower. */
  own: number;
  /** A to Z. */
  children: PlaceNode[];
};

const byName = (a: PlaceNode, b: PlaceNode) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });

/**
 * The places to browse by, as a tree from the countries down, with a count at
 * every rung. Each item is counted once at every place on its path. Spellings
 * that differ only in case or accents are one place, shown as first met.
 * Items with no place are left out.
 */
export function placeTree(items: readonly { path: readonly string[]; count: number }[]): PlaceNode[] {
  const roots: PlaceNode[] = [];
  for (const { path, count } of items) {
    let level = roots;
    let parent = null as PlaceNode | null;
    for (const name of path) {
      let node = level.find((child) => sameName(child.name, name));
      if (!node) {
        node = { name, path: [...(parent?.path ?? []), name], count: 0, own: 0, children: [] };
        level.push(node);
      }
      node.count += count;
      parent = node;
      level = node.children;
    }
    if (parent) parent.own += count;
  }
  const sort = (nodes: PlaceNode[]) => {
    nodes.sort(byName);
    for (const node of nodes) sort(node.children);
  };
  sort(roots);
  return roots;
}

/** The tree in reading order, each place with its depth (0 for a country). */
export function flattenPlaces(nodes: readonly PlaceNode[], depth = 0): (PlaceNode & { depth: number })[] {
  return nodes.flatMap((node) => [{ ...node, depth }, ...flattenPlaces(node.children, depth + 1)]);
}

/** The node at a path, or null when nothing in the tree is there. */
export function findNode(nodes: readonly PlaceNode[], path: readonly string[]): PlaceNode | null {
  let level = nodes;
  let found: PlaceNode | null = null;
  for (const name of path) {
    found = level.find((node) => sameName(node.name, name)) ?? null;
    if (!found) return null;
    level = found.children;
  }
  return found;
}
