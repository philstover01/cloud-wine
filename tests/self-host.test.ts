import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const guide = read("docs/SELF_HOST.md");
const templates = ["deploy/macos/com.cloudwine.app.plist", "deploy/macos/com.cloudwine.backup.plist"];

describe.each(templates)("%s", (file) => {
  const text = read(file);
  const doc = new DOMParser().parseFromString(text, "application/xml");

  it("is well-formed XML with a label matching its file name", () => {
    expect(doc.querySelector("parsererror")).toBeNull();
    const label = doc.querySelector("plist > dict > string")?.textContent;
    expect(label).toBe(path.basename(file, ".plist"));
  });

  it("only uses placeholders the guide fills in", () => {
    const placeholders = new Set(text.match(/__[A-Z_]+__/g));
    expect(placeholders.size).toBeGreaterThan(0);
    for (const placeholder of placeholders) {
      expect(guide).toContain(`s|${placeholder}|`);
    }
  });

  it("is installed by the guide", () => {
    expect(guide).toContain(path.basename(file));
  });
});

describe("the app's launchd template", () => {
  it("listens on this machine only", () => {
    const text = read(templates[0]);
    expect(text).toContain("<string>127.0.0.1</string>");
    expect(text).not.toContain("0.0.0.0");
  });
});
