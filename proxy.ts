import { NextResponse, type NextRequest } from "next/server";
import { notSignedInResponse } from "@/lib/auth";
import { PAIR_PAGE, decideAccess } from "@/lib/auth/access";
import { hostOnlyResponse } from "@/lib/auth/host";

/**
 * Runs before every page and route. Nothing is served to a device that has
 * not been paired, except the pairing page itself; host-only pages are served
 * only on the machine that runs Cloud Wine. The rule is in lib/auth/access.ts.
 */
export function proxy(request: NextRequest): Response {
  switch (decideAccess(request.nextUrl.pathname, request.headers)) {
    case "allow":
      return NextResponse.next();
    case "not-found":
      return hostOnlyResponse();
    case "unauthorized":
      return notSignedInResponse();
    case "pair":
      return NextResponse.redirect(new URL(PAIR_PAGE, request.nextUrl), { status: 307, headers: { "Cache-Control": "no-store" } });
  }
}

export const config = {
  // Everything except the app's own built scripts and styles, which hold no household data.
  matcher: ["/((?!_next/static|_next/image).*)"],
};
