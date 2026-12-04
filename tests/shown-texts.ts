import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

/** The repository root, where the tests run. */
export const ROOT = process.cwd();

/** The folders whose strings can reach a person's screen. */
export const SOURCE_DIRS = ["app", "components", "lib", "scripts"];
const SOURCE = /\.(ts|tsx|mts|mjs|js|jsx)$/;

/** One name from the code, such as "colour" or "wines_colour_check", not words for a person. */
export const isCodeName = (text: string) => /^[a-z][\w./:@[\]-]*$/.test(text) && !/\ben[-_]GB\b/.test(text);

/**
 * Every text a person could be shown from a source file: between tags, and
 * inside quotes (a quoted text that is one name from the code is left out).
 */
export function shownTexts(file: string, source: string): { line: number; text: string }[] {
  const kind = /x$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const found: { line: number; text: string }[] = [];
  const visit = (node: ts.Node) => {
    const quoted =
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      node.kind === ts.SyntaxKind.TemplateHead ||
      node.kind === ts.SyntaxKind.TemplateMiddle ||
      node.kind === ts.SyntaxKind.TemplateTail;
    if (ts.isJsxText(node) || quoted) {
      const text = (node as ts.LiteralLikeNode).text;
      if (ts.isJsxText(node) || !isCodeName(text)) {
        found.push({ line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1, text });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

export function filesUnder(dir: string, wanted: RegExp, skip: string[] = []): string[] {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
    const relative = path.join(dir, entry.name);
    if (skip.includes(relative)) return [];
    if (entry.isDirectory()) return filesUnder(relative, wanted, skip);
    return wanted.test(entry.name) ? [relative] : [];
  });
}

/** Every source file in the folders whose strings can reach a person. */
export const sourceFiles = () => SOURCE_DIRS.flatMap((dir) => filesUnder(dir, SOURCE));

export const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");
