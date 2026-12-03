// @vitest-environment node
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAiProvider } from "@/lib/ai";
import { getDataDir } from "@/lib/db";
import { isDemoMode } from "@/lib/demo/seed";
import { demoDataDir, demoEnv, resetDemoData } from "../../scripts/demo.mjs";

let work: string;
beforeEach(async () => {
  work = await mkdtemp(path.join(tmpdir(), "cloud-wine-demo-test-"));
});
afterEach(() => rm(work, { recursive: true, force: true }));

describe("npm run demo", () => {
  it("is a script in package.json", async () => {
    const pkg = JSON.parse(await readFile(path.resolve(__dirname, "../../package.json"), "utf8"));
    expect(pkg.scripts.demo).toBe("node scripts/demo.mjs");
  });

  it("keeps its data in a folder of its own, outside the repository", () => {
    const dir = demoDataDir();
    expect(path.basename(dir)).toBe("cloud-wine-demo");
    expect(dir.startsWith(tmpdir())).toBe(true);
    expect(path.relative(process.cwd(), dir).startsWith("..")).toBe(true);
    expect(dir).not.toBe(getDataDir({}));
  });

  it("runs on the stub and its own data, whatever the environment says", () => {
    const env = demoEnv(
      { PATH: "/usr/bin", DATA_DIR: "/srv/our-cellar", AI_PROVIDER: "openai", OPENAI_API_KEY: "not-a-real-key" },
      path.join(work, "demo"),
    );
    expect(env.PATH).toBe("/usr/bin");
    expect(isDemoMode(env)).toBe(true);
    expect(getDataDir(env)).toBe(path.join(work, "demo"));
    expect(getAiProvider(env).name).toBe("stub");
  });

  it("starts from nothing each time, and leaves everything else alone", async () => {
    const demo = path.join(work, "cloud-wine-demo");
    const neighbour = path.join(work, "data");
    await mkdir(path.join(demo, "photos"), { recursive: true });
    await mkdir(neighbour);
    await writeFile(path.join(demo, "cloud-wine.sqlite"), "last time");
    await writeFile(path.join(neighbour, "cloud-wine.sqlite"), "the real cellar");

    await resetDemoData(demo);

    await expect(stat(demo)).rejects.toThrow();
    expect(await readFile(path.join(neighbour, "cloud-wine.sqlite"), "utf8")).toBe("the real cellar");
    // Nothing there yet is fine too.
    await resetDemoData(demo);
  });
});
