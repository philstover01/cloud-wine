import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };

/** Files a markdown document points at inside the repository (links and images). */
function localTargets(markdown: string) {
  const found = [
    ...[...markdown.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]),
    ...[...markdown.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]),
  ];
  return found.filter((t) => !/^(https?:|#|mailto:)/.test(t)).map((t) => t.split("#")[0]);
}

/** The npm scripts a document tells the reader to run inside a code block. */
function scriptsInCodeBlocks(markdown: string) {
  const blocks = [...markdown.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((m) => m[1]).join("\n");
  return [...blocks.matchAll(/npm run ([a-z:-]+)/g)].map((m) => m[1]);
}

describe.each(["README.md", "CONTRIBUTING.md"])("%s", (file) => {
  const text = read(file);

  it("only points at files that exist", () => {
    const targets = localTargets(text);
    expect(targets.length).toBeGreaterThan(0);
    for (const target of targets) {
      expect(existsSync(path.join(root, target)), target).toBe(true);
    }
  });

  it("only tells the reader to run commands that exist", () => {
    const scripts = scriptsInCodeBlocks(text);
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) {
      expect(pkg.scripts, script).toHaveProperty(script);
    }
  });

  it("writes the name as two words", () => {
    expect(text).not.toMatch(/CloudWine/);
  });
});

describe("README.md", () => {
  const readme = read("README.md");

  it("says what it is, how to try it, how to start, and how Sign in with ChatGPT is used", () => {
    for (const heading of [
      "## Try it",
      "## Quick start with your own cellar",
      "## How Sign in with ChatGPT is used",
      "## What works today",
    ]) {
      expect(readme).toContain(heading);
    }
    expect(readme).toContain("npm run demo");
    expect(readme).toContain("CONTRIBUTING.md");
  });

  it("has a person added and paired before the first bottle, in the own-cellar quick start", () => {
    const start = readme.indexOf("## Quick start with your own cellar");
    const quickStart = readme.slice(start, readme.indexOf("\n## ", start + 1));
    const order = ["npm start", 'npm run member -- add "', 'npm run member -- pair "', "Pair this device", "Add a bottle"].map((step) =>
      quickStart.indexOf(step),
    );
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // The link lands on the section of the self-host guide that has the steps in full.
    expect(quickStart).toContain("docs/SELF_HOST.md#4-build-start-and-pair");
    expect(read("docs/SELF_HOST.md")).toContain("\n## 4. Build, start and pair\n");
  });

  it("says the demo needs no pairing on the computer itself, and that other devices still pair", () => {
    const start = readme.indexOf("## Try it");
    const tryIt = readme.slice(start, readme.indexOf("\n## ", start + 1));
    expect(tryIt).toContain("no pairing");
    expect(tryIt).toMatch(/Any other device is asked to pair/);
    // Nothing is described as still on its way that a new person would already meet.
    expect(readme).not.toMatch(/pull request under review/);
  });

  it("shows screenshots, each a real PNG with a description", () => {
    const images = [...readme.matchAll(/<img[^>]*>/g)].map((m) => m[0]);
    expect(images.length).toBeGreaterThanOrEqual(3);
    for (const image of images) {
      const src = /src="([^"]+)"/.exec(image)?.[1] ?? "";
      expect(src).toMatch(/^docs\/screenshots\/[a-z-]+\.png$/);
      expect(/alt="([^"]+)"/.exec(image)?.[1]?.length ?? 0).toBeGreaterThan(20);
      const signature = readFileSync(path.join(root, src)).subarray(0, 8).toString("hex");
      expect(signature).toBe("89504e470d0a1a0a");
    }
  });

  it("names every provider the example settings offer, and no key or token", () => {
    const offered = new Set([...read(".env.example").matchAll(/AI_PROVIDER=([a-z]+)/g)].map((m) => m[1]));
    expect(offered.size).toBeGreaterThan(0);
    for (const provider of offered) expect(readme).toContain(`\`${provider}\``);
    expect(readme).not.toMatch(/sk-[A-Za-z0-9]{8,}|oaiapp_[A-Za-z0-9]+/);
  });
});

describe("CONTRIBUTING.md", () => {
  it("lists the five checks a pull request must pass", () => {
    const text = read("CONTRIBUTING.md");
    for (const command of ["npm ci", "npm run lint", "npm run typecheck", "npm test", "npm run build"]) {
      expect(text).toContain(command);
    }
  });
});
