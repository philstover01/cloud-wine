import { type Db, getDb, getWine } from "@/lib/db";

const NOT_FOUND = "That wine is not on the list.";

type Context = { params: Promise<{ id: string }> };

/** The wine a `/api/wines/:id/…` route is about, or the 404 to answer with. */
export async function wineFromRoute(context: Context): Promise<{ db: Db; wineId: number } | { response: Response }> {
  const { id } = await context.params;
  const db = getDb();
  if (!/^[1-9]\d{0,14}$/.test(id) || !getWine(db, Number(id))) {
    return { response: Response.json({ error: NOT_FOUND }, { status: 404 }) };
  }
  return { db, wineId: Number(id) };
}
