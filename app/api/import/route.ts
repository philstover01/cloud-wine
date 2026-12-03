import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { MAX_IMPORT_CHARACTERS, readImport } from "@/lib/import/read";
import { checkImport, saveImport } from "@/lib/import/save";
import { queueResearchForNewWines } from "@/lib/research/queue";

/**
 * Brings in a cellar exported from another app. JSON body:
 * `{ "text": "<the CSV file>", "save": false, "addToListed": false }`.
 *
 * Without `save` nothing is written: the answer says what the file holds, which
 * wines are already on the list and which rows cannot be read. With `save` the
 * wines and bottles are added; wines already on the list are left as they are
 * unless `addToListed` is true.
 */
export async function POST(request: Request): Promise<Response> {
  const account = await getSignedInAccount(request);
  if (!account) return notSignedInResponse();

  const body = (await request.json().catch(() => null)) as { text?: unknown; save?: unknown; addToListed?: unknown } | null;
  if (!body || typeof body !== "object" || typeof body.text !== "string") {
    return Response.json({ error: "Send the file's text as JSON." }, { status: 400 });
  }
  if (body.text.length > MAX_IMPORT_CHARACTERS) {
    return Response.json({ error: "This file is too big to bring in at once. Split it and bring in each part." }, { status: 413 });
  }

  const read = readImport(body.text);
  if (!read.ok) return Response.json({ error: read.error }, { status: 422 });

  const db = getDb();
  const wines = checkImport(db, read.wines);
  const report = {
    source: read.source,
    columns: read.columns,
    wines: wines.map(({ label, quantity, rows, listed }) => ({ label, quantity, rows, listed })),
    skipped: read.skipped,
  };
  if (body.save !== true) return Response.json(report);

  const result = saveImport(db, read.wines, { addToListed: body.addToListed === true });
  // Each wine new to the list gets its drinking window researched in the background.
  queueResearchForNewWines(db, result.saved, { createdBy: account.id });
  return Response.json(
    { ...report, saved: { newWines: result.newWines, bottles: result.bottles, leftAlone: result.leftAlone } },
    { status: 201 },
  );
}
