"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Wordmark } from "@/components/Wordmark";

/** What "More" opens. */
export const MORE_LINKS = [
  { href: "/open", label: "What should we open?" },
  { href: "/map", label: "The map" },
  { href: "/cabinet", label: "The cabinet" },
  { href: "/log", label: "The full log" },
  { href: "/events", label: "Events" },
  { href: "/value", label: "Cellar value" },
] as const;

type Section = "cellar" | "add" | "more" | null;

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/** Which of the three the screen at this address belongs to. */
export function sectionOf(pathname: string): Section {
  if (pathname === "/" || under(pathname, "/wines")) return "cellar";
  if (under(pathname, "/add") || under(pathname, "/import")) return "add";
  if (MORE_LINKS.some(({ href }) => under(pathname, href))) return "more";
  return null;
}

/** Screens with no way around the app: pairing a device, and the pages only the computer itself is served. */
export const hasSiteNav = (pathname: string): boolean => !under(pathname, "/pair") && !under(pathname, "/host");

const FOCUS = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky";
const ITEM = `flex min-h-12 flex-1 items-center justify-center border-b-2 px-1 text-base font-medium ${FOCUS}`;
// Selected states are Sky (DESIGN.md), with a line under the word so it is not colour alone.
const look = (selected: boolean) => (selected ? "border-sky text-sky" : "border-transparent text-ink");

/**
 * The way around, on every screen: the wordmark, then Cellar, Add, and More
 * (what to open, the map, the log, events). A quiet bar at the top that stays
 * put while the screen scrolls, clear of the buttons that sit at the bottom of
 * a screen. The wordmark lives here, small, so screens start with their own
 * content rather than a large one.
 */
export function SiteNav() {
  const pathname = usePathname() ?? "/";
  const menuId = useId();
  // The address "More" was opened on: going anywhere else closes it.
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;
  const bar = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenedOn(null);
    };
    const onPress = (event: PointerEvent) => {
      if (bar.current && event.target instanceof Node && !bar.current.contains(event.target)) setOpenedOn(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open]);

  if (!hasSiteNav(pathname)) return null;
  const section = sectionOf(pathname);

  return (
    <header ref={bar} className="sticky top-0 z-20 border-b border-mist bg-canvas pt-[env(safe-area-inset-top)] print:hidden">
      <div className="relative mx-auto flex max-w-md items-center">
        {/* 28px Parisienne: above the 20px floor in DESIGN.md. */}
        <Wordmark className="shrink-0 pr-2 pl-4 text-[1.75rem]" />
        <nav aria-label="Main" className="flex flex-1">
          <Link href="/" aria-current={pathname === "/" ? "page" : undefined} className={`${ITEM} ${look(section === "cellar")}`}>
            Cellar
          </Link>
          <Link href="/add" aria-current={pathname === "/add" ? "page" : undefined} className={`${ITEM} ${look(section === "add")}`}>
            Add
          </Link>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpenedOn(open ? null : pathname)}
            className={`${ITEM} gap-1 ${look(section === "more")}`}
          >
            More
            <svg aria-hidden="true" viewBox="0 0 12 12" className={`h-3 w-3 ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2.5 4.5 6 8l3.5-3.5" />
            </svg>
          </button>
          {open && (
            <ul id={menuId} className="absolute inset-x-2 top-full mt-1 flex flex-col overflow-hidden rounded-card border border-mist bg-white">
              {MORE_LINKS.map(({ href, label }) => (
                <li key={href} className="border-b border-mist last:border-b-0">
                  <Link
                    href={href}
                    aria-current={pathname === href ? "page" : undefined}
                    onClick={() => setOpenedOn(null)}
                    className={`flex min-h-12 items-center px-4 text-base ${under(pathname, href) ? "font-medium text-sky" : "text-ink"} active:bg-mist/30 ${FOCUS}`}
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </nav>
      </div>
    </header>
  );
}
