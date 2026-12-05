"use client";

import { type PlaceNode, flattenPlaces } from "@/lib/origins/ladder";

// A place as a <select> value: its rungs from the country down.
const valueOf = (path: readonly string[]) => (path.length === 0 ? "" : JSON.stringify(path));
function pathOf(value: string): string[] {
  if (value === "") return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((rung): rung is string => typeof rung === "string") : [];
  } catch {
    return [];
  }
}

// Each rung down is set in a little further, with no-break spaces a <select> keeps.
const indent = (depth: number) => "   ".repeat(depth);

/**
 * The "Anywhere" filter: every place the wines name, at every rung from the
 * country down ("United States", then "California", then "Santa Ynez
 * Valley"), each with how many bottles are there or under it.
 */
export function PlaceSelect({
  places,
  value,
  onChange,
  className,
}: {
  places: readonly PlaceNode[];
  value: readonly string[];
  onChange: (path: string[]) => void;
  className: string;
}) {
  const options = flattenPlaces(places);
  const selected = valueOf(value);
  // A place from the page address that no wine names any longer still shows as chosen.
  const missing = selected !== "" && !options.some((node) => valueOf(node.path) === selected);
  return (
    <label>
      <span className="sr-only">Place</span>
      <select value={selected} onChange={(event) => onChange(pathOf(event.target.value))} className={className}>
        <option value="">Anywhere</option>
        {missing && <option value={selected}>{value.join(" › ")}</option>}
        {options.map((node) => (
          <option key={valueOf(node.path)} value={valueOf(node.path)}>
            {`${indent(node.depth)}${node.name} (${node.count})`}
          </option>
        ))}
      </select>
    </label>
  );
}
