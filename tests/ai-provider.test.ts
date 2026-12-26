// @vitest-environment node
import https from "node:https";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AiConfigurationError, AiError, availableAiProviders, getAiProvider } from "@/lib/ai";
import { stubLabelImage } from "@/lib/ai/stub";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("getAiProvider", () => {
  it("defaults to the stub", () => {
    expect(getAiProvider({}).name).toBe("stub");
    expect(getAiProvider({ AI_PROVIDER: "" }).name).toBe("stub");
    expect(availableAiProviders()).toContain("stub");
  });

  it("selects by AI_PROVIDER, ignoring case and spaces", () => {
    expect(getAiProvider({ AI_PROVIDER: "stub" }).name).toBe("stub");
    expect(getAiProvider({ AI_PROVIDER: " Stub " }).name).toBe("stub");
  });

  it("reads process.env when no environment is passed", () => {
    vi.stubEnv("AI_PROVIDER", "stub");
    expect(getAiProvider().name).toBe("stub");
    vi.stubEnv("AI_PROVIDER", "nope");
    expect(() => getAiProvider()).toThrow(AiConfigurationError);
  });

  it("gives a clear configuration error for an unknown provider", () => {
    expect(() => getAiProvider({ AI_PROVIDER: "skynet" })).toThrow(AiConfigurationError);
    expect(() => getAiProvider({ AI_PROVIDER: "skynet" })).toThrow(/Unknown AI_PROVIDER "skynet"\. Available: stub/);
    expect(() => getAiProvider({ AI_PROVIDER: "constructor" })).toThrow(AiError);
  });
});

describe("the stub provider", () => {
  it("never touches the network", async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error("network call in a stub test")));
    vi.stubGlobal("fetch", fetchSpy);
    const httpsSpy = vi.spyOn(https, "request");

    const ai = getAiProvider({});
    const wine = await ai.readLabel(stubLabelImage("tidewater-pinot-2021"));
    await ai.researchWine(wine);
    await ai.recommend([{ bottleId: 1, wine, status: "peak" }], { description: "Dinner" });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(httpsSpy).not.toHaveBeenCalled();
  });

  it("imports nothing but its own files and the seam types", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const path = join(dir, entry);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(entry)) files.push(path);
      }
    };
    walk(join(process.cwd(), "lib/ai/stub"));
    files.push(join(process.cwd(), "lib/ai/types.ts"));
    expect(files.length).toBeGreaterThanOrEqual(4);
    for (const file of files) {
      const imports = [...readFileSync(file, "utf8").matchAll(/^(?:import|export)\b[^;]*?\bfrom\s+"([^"]+)"/gms)].map((m) => m[1]);
      for (const specifier of imports) expect(specifier, file).toMatch(/^\.\.?\//);
    }
  });
});
