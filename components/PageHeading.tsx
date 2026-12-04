import type { ReactNode } from "react";

/** The look of every screen's heading: left-aligned, in Burgundy (DESIGN.md), the same on every screen. */
export const PAGE_HEADING = "text-left text-2xl font-semibold break-words text-burgundy";

/**
 * A screen's heading. Every screen uses this one, so headings line up the same
 * way everywhere (CW-75): on the left, never centered. The cellar's own heading
 * is for screen readers only and the pairing page's is the wordmark; those two
 * are the only other `<h1>`s.
 */
export function PageHeading({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h1 id={id} className={PAGE_HEADING}>
      {children}
    </h1>
  );
}
