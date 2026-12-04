#!/usr/bin/env node
// Starts Cloud Wine with a sample cellar, to look around without setting anything up.
//
//   npm run demo                 http://localhost:3000
//   npm run demo -- -p 4000      any `next dev` option can follow the two dashes
//
// The demo never touches a real cellar. It keeps its own database in the
// system's temporary folder (not DATA_DIR), answers from the built-in stub
// provider (no sign-in, no key, no network), and starts from the same sample
// cellar every time: anything added or changed is gone at the next start.
// A browser on this computer is let in without pairing, as the demo's own
// member (lib/auth/demo.ts); any other device still has to pair.
// The sample is lib/demo/cellar.ts; it is written in by instrumentation.ts.
import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Where the demo keeps its database: a folder of its own, outside the repository. */
export function demoDataDir(tmp = tmpdir()) {
  return path.join(tmp, "cloud-wine-demo");
}

/**
 * The environment the demo runs in. Whatever DATA_DIR and AI_PROVIDER are set
 * to (in the shell or in an .env file) is overridden, so the demo can neither
 * open a real cellar nor call a real provider.
 */
export function demoEnv(env = process.env, dataDir = demoDataDir()) {
  return { ...env, CLOUD_WINE_DEMO: "1", AI_PROVIDER: "stub", DATA_DIR: dataDir };
}

/** Removes what the last demo left, so each start begins from the sample cellar. */
export async function resetDemoData(dataDir = demoDataDir()) {
  await rm(dataDir, { recursive: true, force: true });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dataDir = demoDataDir();
  await resetDemoData(dataDir);
  console.log("Cloud Wine demo: a sample cellar on the built-in stub provider.");
  console.log(`Sample data only, kept in ${dataDir} and reset at every start.`);
  console.log("Open it in a browser on this computer: no pairing is needed here. Any other device is asked to pair.\n");

  const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
  const child = spawn(process.execPath, [next, "dev", ...process.argv.slice(2)], {
    stdio: "inherit",
    env: demoEnv(process.env, dataDir),
  });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
  child.on("exit", (code, signal) => {
    process.exitCode = code ?? (signal ? 1 : 0);
  });
}
