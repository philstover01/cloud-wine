import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { exportFilename, logToCsv, logToJson } from "@/lib/log/export";
import { logEntries } from "@/lib/log/read";

// Always read from the database as it is now.
export const dynamic = "force-dynamic";

/**
 * The whole log as a file to keep: `?format=csv` (the default) for a
 * spreadsheet, `?format=json` for a program. Every bottle ever logged, in the
 * order they were logged, whatever the log screen is narrowed to.
 */
export async function GET(request: Request): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();

  const format = new URL(request.url).searchParams.get("format") ?? "csv";
  if (format !== "csv" && format !== "json") {
    return Response.json({ error: "The log can be exported as csv or json." }, { status: 400 });
  }

  const now = new Date();
  const entries = logEntries(getDb());
  // The byte order mark is there so spreadsheet apps read accents ("Côte-Rôtie") as UTF-8.
  const body = format === "csv" ? `﻿${logToCsv(entries)}` : logToJson(entries, now);
  return new Response(body, {
    headers: {
      "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFilename(format, now)}"`,
      "Cache-Control": "no-store",
    },
  });
}
