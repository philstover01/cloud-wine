import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { type OpenDatabase, openDatabase } from "@/lib/db";

export type TempDatabase = OpenDatabase & { dataDir: string; cleanup: () => void };

/** A freshly migrated database in a throwaway DATA_DIR. */
export function openTempDatabase(): TempDatabase {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-wine-test-"));
  const opened = openDatabase({ dataDir });
  return {
    ...opened,
    dataDir,
    cleanup: () => {
      opened.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** A clock that advances one minute each time it is read. */
export function tickingClock(start = "2026-11-30T18:00:00.000Z") {
  let t = new Date(start).getTime();
  return () => {
    const now = new Date(t);
    t += 60_000;
    return now;
  };
}
