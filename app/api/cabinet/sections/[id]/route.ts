import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { changeSection, removeSection } from "@/lib/cabinet/places";
import { inUseWords, parseId } from "@/lib/cabinet/route-words";
import { parseSection } from "@/lib/cabinet/setup";
import { getDb } from "@/lib/db";

type Context = { params: Promise<{ id: string }> };

const NOT_FOUND = "That rack is not set up here.";

/**
 * Renames a rack and changes its rows (body as when adding one). Refused while
 * a bottle sits in a place the change would take away.
 */
export async function PUT(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const id = parseId((await context.params).id);
  if (id === null) return Response.json({ error: NOT_FOUND }, { status: 404 });
  const parsed = parseSection(await request.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: "Some details need another look.", fields: parsed.errors }, { status: 422 });
  const saved = changeSection(getDb(), id, parsed.section.name, parsed.section.rows);
  if (!saved.ok) {
    if (saved.reason === "not-found") return Response.json({ error: NOT_FOUND }, { status: 404 });
    return Response.json({ error: inUseWords(saved.bottles, "change"), bottles: saved.bottles }, { status: 409 });
  }
  return Response.json({ section: { id } });
}

/** Removes a rack. While bottles sit in it, only with `?confirm=1`; they stay in the cellar with no place. */
export async function DELETE(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const id = parseId((await context.params).id);
  if (id === null) return Response.json({ error: NOT_FOUND }, { status: 404 });
  const confirmed = new URL(request.url).searchParams.get("confirm") === "1";
  const removed = removeSection(getDb(), id, confirmed);
  if (!removed.ok) {
    if (removed.reason === "not-found") return Response.json({ error: NOT_FOUND }, { status: 404 });
    return Response.json({ error: inUseWords(removed.bottles, "rack"), bottles: removed.bottles }, { status: 409 });
  }
  return Response.json({ removed: true, unplaced: removed.unplaced });
}
