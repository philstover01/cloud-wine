import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { getDb, getWine } from "@/lib/db";
import { getCurrentResearch } from "@/lib/research/pipeline";
import { isResearchQueued } from "@/lib/research/queue";

type Context = { params: Promise<{ id: string }> };

const NOT_FOUND = "That wine is not on the list.";

/**
 * The research in force for a wine: its drinking window, how sure it is and
 * why, the sources, and where the wine stands today. `research` is null until
 * the wine has been researched; `researching` says whether that is under way.
 */
export async function GET(request: Request, context: Context): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();

  const { id } = await context.params;
  if (!/^[1-9]\d{0,14}$/.test(id)) return Response.json({ error: NOT_FOUND }, { status: 404 });
  const wineId = Number(id);
  const db = getDb();
  if (!getWine(db, wineId)) return Response.json({ error: NOT_FOUND }, { status: 404 });

  const { research, status } = getCurrentResearch(db, wineId);
  return Response.json({
    status,
    researching: isResearchQueued(wineId),
    research: research && {
      id: research.id,
      readyFrom: research.readyFrom,
      peak: research.peak,
      drinkBy: research.drinkBy,
      rung: research.rung,
      confidence: research.confidence,
      reason: research.reason,
      sources: research.sources,
      overridden: research.overridden,
      createdAt: research.createdAt,
    },
  });
}
