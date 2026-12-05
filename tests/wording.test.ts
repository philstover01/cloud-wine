// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_HEADING } from "@/components/PageHeading";
import { ROOT, filesUnder, read, shownTexts, sourceFiles } from "./shown-texts";

/**
 * CW-75: the same words and the same look on every screen.
 *
 * A bottle that has left the cellar is "opened", in labels, counts and
 * messages; "drunk" read badly ("0 drunk", "Cellar and drunk"). Names in the
 * code (`drunkOn`, the log's `show=drunk`) stay as they are, as do the words a
 * prompt sends to the model, which no person reads.
 */
const PROMPTS = [path.join("lib", "ai", "openai", "requests.ts")];
const DOC_FILES = ["README.md", "CONTRIBUTING.md", "DESIGN.md"];
const DRUNK = /\b(drunk|drank)\b/gi;

describe("wording", () => {
  it('says "opened", never "drunk", in what the app shows', () => {
    const files = sourceFiles().filter((file) => !PROMPTS.includes(file));
    expect(files.length).toBeGreaterThan(50);
    const found = files.flatMap((file) =>
      shownTexts(file, read(file)).flatMap(({ line, text }) => (text.match(DRUNK) ?? []).map((word) => `${file}:${line} ${word}`)),
    );
    expect(found).toEqual([]);
  });

  it('says "opened" in the documents too', () => {
    const files = [
      ...DOC_FILES.filter((file) => fs.existsSync(path.join(ROOT, file))),
      ...filesUnder("docs", /\.md$/, [path.join("docs", "ops")]),
    ];
    const found = files.flatMap((file) =>
      read(file)
        .split("\n")
        .flatMap((raw, index) => (raw.replace(/`[^`]*`/g, " ").match(DRUNK) ?? []).map((word) => `${file}:${index + 1} ${word}`)),
    );
    expect(found).toEqual([]);
  });

  it('has no "Back to the cellar" link now that the top bar is on every screen', () => {
    const found = sourceFiles().flatMap((file) =>
      shownTexts(file, read(file))
        .filter(({ text }) => /back to the cellar/i.test(text))
        .map(({ line }) => `${file}:${line}`),
    );
    expect(found).toEqual([]);
  });
});

describe("what the cellar is worth", () => {
  // CW-80: a price is always an estimate, never an appraisal.
  const VALUE_SCREENS = [path.join("components", "WineValue.tsx"), path.join("components", "CellarValue.tsx")];

  it('says "estimate" on every screen that shows a price', () => {
    for (const file of VALUE_SCREENS) {
      const texts = shownTexts(file, read(file)).map(({ text }) => text).join(" ");
      expect(texts, file).toMatch(/\bestimate/i);
      expect(texts, file).toMatch(/not an appraisal/i);
      expect(texts, file).not.toMatch(/\bappraised\b|\bvaluation\b/i);
    }
  });
});

describe("page headings", () => {
  const tsx = () => ["app", "components"].flatMap((dir) => filesUnder(dir, /\.tsx$/));

  it("are left-aligned, one look for every screen", () => {
    expect(PAGE_HEADING).toContain("text-left");
    expect(PAGE_HEADING).not.toMatch(/text-(center|right)/);
  });

  it("all come from PageHeading", () => {
    // The only other <h1>s: the cellar's, for screen readers, and the pairing page's wordmark.
    const allowed = [/<h1 className="sr-only">/, /<h1 className="text-center">\s*<Wordmark/];
    const own = path.join("components", "PageHeading.tsx");
    const found = tsx()
      .filter((file) => file !== own)
      .flatMap((file) => {
        const source = read(file);
        return [...source.matchAll(/<h1\b[^]*?>(?:\s*<\w+)?/g)]
          .filter((match) => !allowed.some((ok) => ok.test(match[0])))
          .map((match) => `${file}:${source.slice(0, match.index).split("\n").length}`);
      });
    expect(found).toEqual([]);
    expect(tsx().filter((file) => read(file).includes("<PageHeading")).length).toBeGreaterThan(15);
  });
});

describe("the top bar", () => {
  it("sits above everything else that floats on a screen", () => {
    const layers = sourceFiles()
      .filter((file) => file !== path.join("components", "SiteNav.tsx"))
      .flatMap((file) => [...read(file).matchAll(/\bz-(\d+)\b/g)].map((match) => Number(match[1])));
    const bar = read(path.join("components", "SiteNav.tsx")).match(/<header[^>]*\bsticky top-0 z-(\d+)\b/);
    expect(bar).not.toBeNull();
    expect(layers.every((layer) => layer < Number(bar![1]))).toBe(true);
  });

  it("leaves room above anything a screen scrolls into view", () => {
    expect(read(path.join("app", "globals.css"))).toMatch(/scroll-padding-top:\s*calc\(4rem \+ env\(safe-area-inset-top\)\)/);
  });
});
