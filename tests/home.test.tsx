import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import HomePage from "@/app/page";
import manifest from "@/app/manifest";

describe("home page", () => {
  it("shows the wordmark as two capitalised words in the display face", () => {
    render(<HomePage />);
    const wordmark = screen.getByTestId("wordmark");
    expect(wordmark).toHaveTextContent(/^Cloud Wine$/);
    expect(wordmark).toHaveClass("font-display", "text-burgundy");
    expect(screen.getByRole("heading", { level: 1 })).toContainElement(wordmark);
  });
});

describe("design tokens", () => {
  const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");

  it("matches the DESIGN.md palette and faces", () => {
    expect(css).toContain("--color-burgundy: #6b1f3a");
    expect(css).toContain("--color-sky: #4a6fa5");
    expect(css).toContain("--color-mist: #c9d8ea");
    expect(css).toContain("--color-canvas: #f3f6fa");
    expect(css).toContain("--color-ink: #1e2430");
    expect(css).toMatch(/--font-display:\s*"Parisienne"/);
    expect(css).toMatch(/--font-sans:\s*"DM Sans Variable"/);
  });
});

describe("web manifest", () => {
  it("names the app and points at icons that exist", () => {
    const m = manifest();
    expect(m.name).toBe("Cloud Wine");
    expect(m.theme_color).toBe("#6B1F3A");
    expect(m.icons?.length).toBeGreaterThanOrEqual(3);
    for (const icon of m.icons ?? []) {
      const bytes = readFileSync(join(process.cwd(), "public", icon.src));
      // PNG signature
      expect(bytes.subarray(1, 4).toString("ascii")).toBe("PNG");
    }
  });
});
