import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const guide = read("docs/SELF_HOST.md");
const templates = ["deploy/macos/com.cloudwine.app.plist", "deploy/macos/com.cloudwine.backup.plist",
  "deploy/macos/com.cloudwine.update.plist",
];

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

describe("the guide, after the first real install (CW-64)", () => {
  const section = (number: number) => {
    const start = guide.search(new RegExp(`^## ${number}\\. `, "m"));
    const next = guide.slice(start + 1).search(/^## /m);
    return guide.slice(start, next === -1 ? undefined : start + 1 + next);
  };

  it("no longer says it has not been run", () => {
    expect(guide).not.toMatch(/not yet run/i);
  });

  it("pairs before the app is opened, and says what an unpaired browser sees", () => {
    const text = section(4);
    expect(text).toContain("Pair this device");
    expect(text.indexOf("npm run member -- pair")).toBeGreaterThan(-1);
    expect(text.indexOf("npm run member -- pair")).toBeLessThan(text.indexOf("http://localhost:3000"));
  });

  it("says the app starts at login, with automatic login as a numbered step", () => {
    const text = section(5);
    expect(text).toMatch(/when you log in/);
    expect(text).toMatch(/does not start when the Mac is switched on/);
    expect(text).toMatch(/^\d\. \*\*Turn on automatic login\.\*\*/m);
  });

  it("documents the time added to a second backup on the same day, and who can read backups", () => {
    const text = section(6);
    expect(text).toContain("cloud-wine-YYYY-MM-DD-HHMMSS");
    expect(text).toContain("drwx------");
  });

  it("explains the install scripts npm asks about", () => {
    expect(section(2)).toContain("allowScripts");
  });

  it("checks for an existing serve or Funnel configuration and for a tailnet-only result", () => {
    const text = section(7);
    for (const command of ["tailscale funnel status", "tailscale serve status", "tailscale funnel reset", "curl -I https://"]) {
      expect(text).toContain(command);
    }
    expect(text).toContain("tailnet only");
    expect(text.indexOf("tailscale funnel status")).toBeLessThan(text.indexOf("tailscale serve --bg 3000"));
  });

  it("explains the iCloud Private Relay notice on an iPhone", () => {
    const text = section(8);
    expect(text).toContain("Private Relay");
    expect(text).toContain("Show IP Address");
  });
});
