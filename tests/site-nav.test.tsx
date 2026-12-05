import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const at = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => at.pathname, useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import AddPage from "@/app/add/page";
import { MORE_LINKS, SiteNav, hasSiteNav, sectionOf } from "@/components/SiteNav";

afterEach(() => {
  at.pathname = "/";
});

const nav = () => screen.getByRole("navigation", { name: "Main" });
const more = () => within(nav()).getByRole("button", { name: "More" });

describe("the way around", () => {
  it("offers Cellar, Add and More, each big enough to tap", () => {
    at.pathname = "/wines/12/window";
    render(<SiteNav />);

    expect(within(nav()).getByRole("link", { name: "Cellar" })).toHaveAttribute("href", "/");
    expect(within(nav()).getByRole("link", { name: "Add" })).toHaveAttribute("href", "/add");
    expect(more()).toHaveAttribute("aria-expanded", "false");
    for (const item of [...within(nav()).getAllByRole("link"), more()]) expect(item.className).toContain("min-h-12");
  });

  it("carries the wordmark, small but above the 20px floor, on every screen it is on", () => {
    for (const pathname of ["/", "/add", "/wines/12", "/map"]) {
      at.pathname = pathname;
      const { unmount } = render(<SiteNav />);
      const wordmark = screen.getByTestId("wordmark");
      expect(wordmark).toHaveTextContent(/^Cloud Wine$/);
      expect(wordmark).toHaveClass("font-display", "text-burgundy", "text-[1.75rem]");
      // Not a heading of its own: each screen's heading is its own.
      expect(wordmark.closest("h1, h2, h3")).toBeNull();
      unmount();
    }
  });

  it("opens More on the map, the cabinet, the log, events and what to open, and closes it again", () => {
    render(<SiteNav />);
    expect(within(nav()).queryByRole("link", { name: "The map" })).toBeNull();

    fireEvent.click(more());
    expect(more()).toHaveAttribute("aria-expanded", "true");
    expect(
      within(nav())
        .getAllByRole("link")
        .slice(2)
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["What should we open?", "/open"],
      ["The map", "/map"],
      ["The cabinet", "/cabinet"],
      ["The full log", "/log"],
      ["Events", "/events"],
      ["Cellar value", "/value"],
    ]);
    for (const link of within(nav()).getAllByRole("link").slice(2)) expect(link.className).toContain("min-h-12");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(within(nav()).queryByRole("link", { name: "The map" })).toBeNull();

    fireEvent.click(more());
    fireEvent.pointerDown(document.body);
    expect(within(nav()).queryByRole("link", { name: "The map" })).toBeNull();

    fireEvent.click(more());
    fireEvent.click(within(nav()).getByRole("link", { name: "The map" }));
    expect(within(nav()).queryByRole("link", { name: "The map" })).toBeNull();
  });

  it("closes More when the screen changes", () => {
    const { rerender } = render(<SiteNav />);
    fireEvent.click(more());
    at.pathname = "/log";
    rerender(<SiteNav />);
    expect(more()).toHaveAttribute("aria-expanded", "false");
  });

  it("marks where you are", () => {
    render(<SiteNav />);
    expect(within(nav()).getByRole("link", { name: "Cellar" })).toHaveAttribute("aria-current", "page");
    expect(within(nav()).getByRole("link", { name: "Add" })).not.toHaveAttribute("aria-current");

    expect(sectionOf("/")).toBe("cellar");
    expect(sectionOf("/wines/3/edit")).toBe("cellar");
    expect(sectionOf("/add")).toBe("add");
    expect(sectionOf("/add/by-hand")).toBe("add");
    expect(sectionOf("/import")).toBe("add");
    for (const { href } of MORE_LINKS) expect(sectionOf(href)).toBe("more");
    expect(sectionOf("/events/4/edit")).toBe("more");
    expect(sectionOf("/opening")).toBeNull();
  });

  it("is left off the pairing screen and the pages only the computer itself is served", () => {
    for (const pathname of ["/pair", "/host/members", "/host/signin"]) {
      expect(hasSiteNav(pathname)).toBe(false);
      at.pathname = pathname;
      const { container, unmount } = render(<SiteNav />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
    expect(hasSiteNav("/")).toBe(true);
    expect(hasSiteNav("/pairing-notes")).toBe(true);
  });

  it("is in the layout every screen shares, above the screen", () => {
    const layout = readFileSync(join(process.cwd(), "app/layout.tsx"), "utf8");
    expect(layout).toMatch(/<SiteNav \/>\s*\{children\}/);
  });
});

describe("/add with no photo", () => {
  it("is where Add leads: the camera one tap away, and the other ways to add", async () => {
    render(await AddPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { level: 1, name: "Add a bottle" })).toBeInTheDocument();
    expect(screen.getByLabelText("Add a bottle")).toHaveAttribute("type", "file");
    expect(screen.getByRole("link", { name: "Add several in a row" })).toHaveAttribute("href", "/add/several");
    expect(screen.getByRole("link", { name: "Type one in" })).toHaveAttribute("href", "/add/by-hand");
    expect(screen.getByRole("link", { name: "Import from another app" })).toHaveAttribute("href", "/import");
    for (const link of within(screen.getByRole("navigation", { name: "Other ways to add" })).getAllByRole("link")) {
      expect(link).toHaveClass("min-h-12");
      expect(link).toHaveAccessibleDescription();
    }
  });
});
