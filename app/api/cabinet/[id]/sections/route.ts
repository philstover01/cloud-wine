import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { addSection } from "@/lib/cabinet/places";
import { parseId } from "@/lib/cabinet/route-words";
import { parseSection } from "@/lib/cabinet/setup";
import { getDb } from "@/lib/db";

type Context = { params: Promise<{ id: string }> };

/**
 * Adds a rack or shelf at the right of a cabinet. JSON body:
 * `{ "name": "Left rack", "rows": [{ "across": 2, "depth": 3 }, …, { "bin": 12 }] }`, rows from the top.
 */
export async function POST(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  const id = parseId((await context.params).id);
  if (id === null) return Response.json({ error: "That cabinet is not set up here." }, { status: 404 });
  const parsed = parseSection(await request.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: "Some details need another look.", fields: parsed.errors }, { status: 422 });
  const saved = addSection(getDb(), id, parsed.section.name, parsed.section.rows);
  if (!saved.ok) return Response.json({ error: "That cabinet is not set up here." }, { status: 404 });
  return Response.json({ section: { id: saved.sectionId } }, { status: 201 });
}
