// @vitest-environment node
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { filesUnder, read } from "../shown-texts";

/**
 * CW-87: the global `fetch` cannot reach OpenAI on the Mac that runs Cloud
 * Wine, so nothing under `lib/ai` or `scripts` may use it. Provider calls go
 * through `aiFetch` (lib/ai/http.ts).
 */
const SOURCE = /\.(ts|tsx|mts|mjs|js|cjs)$/;
const GLOBALS = new Set(["globalThis", "global", "window", "self"]);
/** `siwc:check -- net` sends one request through it on purpose, to compare the two. */
const ALLOWED = [`${path.join("scripts", "siwc-check.ts")} globalThis.fetch`];

/** Each use of the global fetch as a value. Its type (`typeof fetch`) and a property of something else (`options.fetch`) are fine. */
function globalFetches(file: string, source: string): string[] {
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const isGlobal = (node: ts.Node) => ts.isIdentifier(node) && GLOBALS.has(node.text);
  const visit = (node: ts.Node) => {
    if (ts.isTypeNode(node)) return;
    if (ts.isPropertyAccessExpression(node) && node.name.text === "fetch" && isGlobal(node.expression)) found.push(`${file} ${node.getText()}`);
    if (ts.isElementAccessExpression(node) && isGlobal(node.expression) && /^["'`]fetch["'`]$/.test(node.argumentExpression.getText())) found.push(`${file} ${node.getText()}`);
    if (ts.isVariableDeclaration(node) && node.initializer && isGlobal(node.initializer) && ts.isObjectBindingPattern(node.name)) {
      if (node.name.elements.some((one) => (one.propertyName ?? one.name).getText() === "fetch")) found.push(`${file} ${node.getText()}`);
    }
    if (ts.isIdentifier(node) && node.text === "fetch") {
      const up = node.parent;
      const isName =
        (ts.isPropertyAccessExpression(up) && up.name === node) ||
        ((ts.isPropertyAssignment(up) || ts.isPropertySignature(up) || ts.isMethodDeclaration(up) || ts.isPropertyDeclaration(up)) && up.name === node) ||
        ts.isBindingElement(up);
      if (!isName) found.push(`${file} fetch`);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

describe("the global fetch", () => {
  it("is not used under lib/ai or scripts", () => {
    const files = ["lib/ai", "scripts"].flatMap((dir) => filesUnder(path.normalize(dir), SOURCE));
    expect(files).toEqual(expect.arrayContaining([path.join("lib", "ai", "chatgpt", "oauth.ts"), path.join("scripts", "signin.ts"), path.join("scripts", "update.mjs")]));
    expect(files.flatMap((file) => globalFetches(file, read(file)))).toEqual(ALLOWED);
  });

  it("is found however it is written, and nothing else is", () => {
    const uses = [
      "await fetch(url);",
      "const send = options.fetch ?? globalThis.fetch;",
      "const send = options.fetch ?? fetch;",
      "run({ fetch });",
      "window['fetch'](url);",
      "const { fetch: send } = globalThis;",
    ];
    for (const use of uses) expect(globalFetches("sample.ts", use), use).toHaveLength(1);
    const fine = [
      "type Send = typeof fetch;",
      "const o: { fetch?: typeof fetch } = {};",
      "options.fetch(url);",
      "run({ fetch: aiFetch });",
      'run("git", ["fetch"]);',
      "// fetch(url)",
      "aiFetch(url);",
    ];
    for (const use of fine) expect(globalFetches("sample.ts", use), use).toEqual([]);
  });
});
