/**
 * One-off live checks for docs/SIWC_TEST.md (CW-06). Each sends one real
 * request through whichever provider AI_PROVIDER selects, and prints the result.
 *
 *   npm run siwc:check -- text
 *   npm run siwc:check -- label /path/to/label.jpg
 *   npm run siwc:check -- research "Producer" "Wine name" 2019
 *   npm run siwc:check -- net
 *
 * `net` needs no sign-in: it asks OpenAI for the model list with no
 * credentials, once through the app's own `aiFetch` and once through Node's
 * global `fetch`, and prints how each fared (CW-87). A 401 is a good answer.
 *
 * Reads .env.local like the app does. Never prints a token.
 */
import fs from "node:fs";
import path from "node:path";
import { loadEnvConfig } from "@next/env";
import { API_BASE_URL } from "@/lib/ai/chatgpt/constants";
import { aiFetch } from "@/lib/ai/http";
import { getHostAiProvider, type WineDetails } from "@/lib/ai";
import { netCheck } from "./net-check";

const MEDIA_TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

function wineFrom(producer = "Sample producer", name = "Sample red", vintage?: string): WineDetails {
  const year = Number(vintage);
  return {
    producer,
    name,
    vintage: Number.isInteger(year) && year > 1800 ? year : null,
    appellation: null,
    region: null,
    country: null,
    grapes: [],
    colour: null,
    style: null,
  };
}

async function main([check, ...args]: string[]): Promise<number> {
  if (check === "net") {
    const answered = await netCheck(`${API_BASE_URL}/models`, [
      { name: "aiFetch", send: aiFetch },
      // The one place the global fetch is called on purpose: to compare it.
      { name: "global fetch", send: globalThis.fetch },
    ]);
    return answered[0] ? 0 : 1;
  }

  loadEnvConfig(process.cwd(), false, { info: () => undefined, error: console.error });
  const ai = getHostAiProvider();
  const started = Date.now();
  let result: unknown;

  if (check === "text") {
    result = await ai.recommend([{ bottleId: 1, wine: wineFrom(), status: "peak" }], { description: "Dinner tonight" });
  } else if (check === "label" && args[0]) {
    const mediaType = MEDIA_TYPES[path.extname(args[0]).toLowerCase()];
    if (!mediaType) {
      console.error("The label photo must be a .jpg, .png or .webp file.");
      return 1;
    }
    result = await ai.readLabel({ data: new Uint8Array(fs.readFileSync(args[0])), mediaType });
  } else if (check === "research" && args[0] && args[1]) {
    result = await ai.researchWine(wineFrom(args[0], args[1], args[2]));
  } else {
    console.error('Usage: npm run siwc:check -- text | label <photo> | research "<producer>" "<name>" [vintage] | net');
    return 1;
  }

  console.log(`Provider: ${ai.name}. Completed in ${((Date.now() - started) / 1000).toFixed(1)} seconds.`);
  console.log(JSON.stringify(result, null, 2));
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    // Seam errors carry a message written for people, and never a token.
    console.error(`${error instanceof Error ? error.name : "Error"}: ${error instanceof Error ? error.message : "The request failed."}`);
    process.exit(1);
  },
);
