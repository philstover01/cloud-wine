// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "data", "drizzle", "coverage", "public"]);
const SOURCE = /\.(ts|tsx|mts|mjs|js|jsx)$/;
// AGENT_OPS: all database access goes through lib/db/.
const FORBIDDEN = /from\s+["'](better-sqlite3|drizzle-orm)(\/[^"']*)?["']|(require|import)\(\s*["'](better-sqlite3|drizzle-orm)/;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : sourceFiles(full);
    return SOURCE.test(entry.name) ? [full] : [];
  });
}

describe("database boundary", () => {
  it("only lib/db imports the database driver or the ORM", () => {
    const allowed = path.join(ROOT, "lib", "db") + path.sep;
    const self = path.join(ROOT, "tests", "db", "boundary.test.ts");
    const offenders = sourceFiles(ROOT)
      .filter((file) => !file.startsWith(allowed) && file !== self)
      .filter((file) => FORBIDDEN.test(fs.readFileSync(file, "utf8")))
      .map((file) => path.relative(ROOT, file));

    expect(offenders).toEqual([]);
  });
});
