import { getSignedInAccount, notSignedInResponse } from "@/lib/auth";
import { unplacedBottles } from "@/lib/cabinet/places";
import { getDb } from "@/lib/db";

/** The bottles in the cellar with no place in the cabinet yet, by wine. None while there is no cabinet. */
export async function GET(request: Request): Promise<Response> {
  if (!(await getSignedInAccount(request))) return notSignedInResponse();
  return Response.json(unplacedBottles(getDb()));
}
