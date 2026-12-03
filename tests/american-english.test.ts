// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * CW-69: the people who use Cloud Wine are in the US, so what they read is in
 * American English: "Color", "gray", "December 3, 2026".
 *
 * What is checked:
 *  - in `app/`, `components/`, `lib/` and `scripts/`: the words a person can be
 *    shown, which are the text between tags and the text inside quotes. Names
 *    in the code (`wine.colour`, `WINE_COLOURS`, the `colour` column) and
 *    comments are left alone, and so is a quoted text that is one name such as
 *    "colour" or "area_centre";
 *  - in `docs/` (except `docs/ops/`, the workers' own queue and log, which is a
 *    record and is written on `main`), and in README, CONTRIBUTING and DESIGN:
 *    everything outside `code`.
 *
 * A prompt names the fields the model fills in, one to a line ("- colour: red,
 * white, …"); the name at the start of such a line is a name in the code too.
 *
 * A word that is right as it stands (a place or a producer) goes in ALLOWED.
 */
const ROOT = process.cwd();
const SOURCE_DIRS = ["app", "components", "lib", "scripts"];
const SOURCE = /\.(ts|tsx|mts|mjs|js|jsx)$/;
const DOC_FILES = ["README.md", "CONTRIBUTING.md", "DESIGN.md"];
const DOC_DIR = "docs";
const DOC_SKIP = path.join("docs", "ops");

/** Proper names that hold a British-looking word, in lower case. */
const ALLOWED = new Set<string>(["centre-val de loire", "greywether cellars"]);

const BRITISH = new RegExp(
  "\\b(" +
    [
      // -our
      "\\w*colou?red|\\w*colour\\w*", "\\w*favour\\w*", "\\w*honour\\w*", "flavour\\w*", "savour\\w*", "\\w*neighbour\\w*",
      "behaviour\\w*", "humour\\w*", "labour\\w*", "rumour\\w*", "odour\\w*", "vigour", "rigour", "endeavour\\w*",
      // -re
      "centre[sd]?", "\\w*metres?", "\\w*litres?", "theatres?", "fibres?",
      // -ise / -yse
      "(?:recogn|organ|real|summar|custom|normal|capital|apolog|priorit|categor|minim|maxim|optim|author|emphas|special|final|personal|memor|util|initial|serial|synchron|standard|general|character|critic|modern|familiar|visual|local)is(?:e|es|ed|ing|ation|ations)",
      "(?:un)?(?:recogn|organ|author)ised",
      "analys(?:e|es|ed|ing)",
      // doubled l, and the rest
      "cancell(?:ed|ing)", "labell(?:ed|ing)", "travell(?:ed|ing|er|ers)", "modell(?:ed|ing)", "fulfil", "enrol",
      "grey\\w*", "licence[sd]?", "defence", "offence", "practis(?:e|ed|ing)", "judgement", "ageing", "catalogue[sd]?",
      "programmes?", "whilst", "amongst", "learnt", "artefacts?", "cheques?", "mould\\w*", "sceptic\\w*", "storeys?", "cosy",
    ].join("|") +
    ")\\b",
  "gi",
);
// "colored" is American; the first alternative above is only there to catch "coloured".
const AMERICAN_AFTER_ALL = /^\w*colored$/i;

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec";
/** "3 December 2026": the day before the month. */
const DAY_FIRST = new RegExp(`\\b\\d{1,2} (?:${MONTHS})\\.? \\d{4}\\b`, "g");
const BRITISH_LOCALE = /\ben[-_]GB\b/g;

/** The British spellings, day-first dates and British date settings in a piece of text. */
function britishIn(text: string): string[] {
  const lower = text.toLowerCase();
  const allowed = [...ALLOWED].filter((name) => lower.includes(name));
  const words = [...text.matchAll(BRITISH)]
    .map((match) => match[0])
    .filter((word) => !AMERICAN_AFTER_ALL.test(word))
    .filter((word) => !allowed.some((name) => name.includes(word.toLowerCase())));
  return [...words, ...(text.match(DAY_FIRST) ?? []), ...(text.match(BRITISH_LOCALE) ?? [])];
}

/** One name from the code, such as "colour" or "wines_colour_check", not words for a person. */
const isCodeName = (text: string) => /^[a-z][\w./:@[\]-]*$/.test(text) && !/\ben[-_]GB\b/.test(text);

/** Every text a person could be shown from a source file: between tags, and inside quotes. */
function shownTexts(file: string, source: string): { line: number; text: string }[] {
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

/** "- colour: red, white, …" in a prompt: the field's name goes, what is said about it stays. */
const withoutFieldNames = (text: string) => text.replace(/^(\s*- )[a-z][a-z_]*(?=:)/gm, "$1");

function sourceFaults(file: string, source: string): string[] {
  return shownTexts(file, source).flatMap(({ line, text }) =>
    britishIn(withoutFieldNames(text)).map((word) => `${file}:${line} ${word}`),
  );
}

/** A document without its code: fenced blocks and `spans` are names, commands and file contents. */
function docFaults(file: string, source: string): string[] {
  let fenced = false;
  return source.split("\n").flatMap((raw, index) => {
    if (/^\s*(```|~~~)/.test(raw)) {
      fenced = !fenced;
      return [];
    }
    if (fenced) return [];
    return britishIn(raw.replace(/`[^`]*`/g, " ")).map((word) => `${file}:${index + 1} ${word}`);
  });
}

function filesUnder(dir: string, wanted: RegExp, skip: string[] = []): string[] {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
    const relative = path.join(dir, entry.name);
    if (skip.includes(relative)) return [];
    if (entry.isDirectory()) return filesUnder(relative, wanted, skip);
    return wanted.test(entry.name) ? [relative] : [];
  });
}

const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8");

describe("American English", () => {
  it("has no British spelling or day-first date in what the app shows", () => {
    const files = SOURCE_DIRS.flatMap((dir) => filesUnder(dir, SOURCE));
    expect(files.length).toBeGreaterThan(50);
    expect(files.flatMap((file) => sourceFaults(file, read(file)))).toEqual([]);
  });

  it("has none in the documents", () => {
    const files = [...DOC_FILES.filter((file) => fs.existsSync(path.join(ROOT, file))), ...filesUnder(DOC_DIR, /\.md$/, [DOC_SKIP])];
    expect(files).toEqual(expect.arrayContaining(["README.md", "DESIGN.md", path.join("docs", "SELF_HOST.md"), path.join("docs", "IMPORT.md")]));
    expect(files.some((file) => file.startsWith(DOC_SKIP))).toBe(false);
    expect(files.flatMap((file) => docFaults(file, read(file)))).toEqual([]);
  });
});

describe("the check itself", () => {
  it("finds the common British spellings", () => {
    const british = [
      "Colour", "colours", "coloured", "grey", "Greyish", "favourite", "favour", "honour", "flavours", "neighbours", "neighbouring",
      "behaviour", "centre", "centred", "metres", "kilometre", "litre", "recognise", "Recognised", "organise", "organisation",
      "summarise", "authorised", "unauthorised", "normalise", "capitalised", "analyse", "cancelled", "Cancelling", "labelled",
      "travelling", "licence", "defence", "judgement", "ageing", "catalogue", "whilst", "practise", "programme",
    ];
    for (const word of british) expect(britishIn(`Before ${word} after.`), word).toEqual([word]);
  });

  it("lets American spellings and ordinary words through", () => {
    const fine =
      "Color, colored, gray, favorite, honor, flavor, neighbors, behavior, center, centered, meters, liter, recognize, organization, " +
      "summarize, authorized, analyze, canceled, canceling, labeled, traveling, license, licensed, defense, judgment, aging, catalog, " +
      "while, practice, program. Otherwise a wise promise: rise, raise, revise, advise, precise, exercise, surprise, expertise, " +
      "Greywether Cellars, Domaine de la Roche Grise, a parameter, a perimeter, a diameter, glitter, an entree, concentrated, " +
      "the Centre-Val de Loire.";
    expect(britishIn(fine)).toEqual([]);
  });

  it("finds a day-first date and a British date setting, and lets the American order through", () => {
    expect(britishIn("Drunk on 3 December 2026.")).toEqual(["3 December 2026"]);
    expect(britishIn("Paired 12 Dec 2026")).toEqual(["12 Dec 2026"]);
    expect(britishIn("en-GB")).toEqual(["en-GB"]);
    expect(britishIn("Drunk on December 3, 2026. Paired Dec 12, 2026. Drink by 2031. en-US")).toEqual([]);
  });

  it("reads the words on the screen and leaves the names in the code alone", () => {
    const source = [
      "// The colour of the wine, in grey.",
      "type Wine = { colour: string };",
      'const column = "colour";',
      'const check = "wines_colour_check";',
      'const format = new Intl.DateTimeFormat("en-GB");',
      'const label = "Any colour";',
      "const message = `No ${column} is authorised here`;",
      "const prompt = `Report:\n- colour: red or white, never grey.\n- style: still.`;",
      'export const Row = (wine: Wine) => <label htmlFor="colour" aria-labelledby="x">Colour {wine.colour}</label>;',
    ].join("\n");
    expect(sourceFaults("sample.tsx", source)).toEqual([
      "sample.tsx:5 en-GB",
      "sample.tsx:6 colour",
      "sample.tsx:7 authorised",
      "sample.tsx:8 grey",
      "sample.tsx:11 Colour",
    ]);
  });

  it("reads a document's prose and leaves its code alone", () => {
    const doc = ["# Licence", "The `colour` column holds the colour.", "```", "grey = true", "```", "Recognised by a `Centre` column."].join("\n");
    expect(docFaults("sample.md", doc)).toEqual(["sample.md:1 Licence", "sample.md:2 colour", "sample.md:6 Recognised"]);
  });
});
