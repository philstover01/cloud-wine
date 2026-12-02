import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { render } from "@testing-library/react";
import HomePage from "@/app/page";
import { closeDb } from "@/lib/db";

/**
 * Renders the home page over an empty cellar in a throwaway DATA_DIR. The page
 * reads the database once, while it is being built, so the database is closed
 * and removed again before this returns.
 */
export async function renderEmptyHome() {
  const previous = process.env.DATA_DIR;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-home-"));
  process.env.DATA_DIR = dataDir;
  try {
    return render(await HomePage({}));
  } finally {
    closeDb();
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}
