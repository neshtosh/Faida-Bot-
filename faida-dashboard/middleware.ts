import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { ORG_COOKIE, verifyOrgSessionToken } from "@/lib/pilot/orgSession";

// Routes reachable without an admin session. "/" (organisations) and "/people" are the
// public site (see rewrites in next.config.js) and its assets live under /site. /api/cron/scrape
// checks CRON_SECRET itself. "/tell-us" is the public programme enquiry form.
const PUBLIC_PATHS = ["/", "/people", "/login", "/api/auth/login", "/api/auth/logout", "/api/cron/scrape", "/org/login", "/tell-us"];

// The organisation workspace (docs/PILOT.md) has its own staff login, separate
// from Faida's admin login. Pages check the member's role and organisation again.
function isOrgPath(pathname: string) {
  return pathname === "/org" || pathname.startsWith("/org/") || pathname.startsWith("/api/org/");
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC_PATHS.includes(pathname)) return NextResponse.next();
  // Invite links (from the email organisations get after the enquiry form) check their own token
  if (pathname.startsWith("/org/invite/")) return NextResponse.next();

  if (isOrgPath(pathname)) {
    if (await verifyOrgSessionToken(req.cookies.get(ORG_COOKIE)?.value)) return NextResponse.next();
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.redirect(new URL("/org/login", req.url));
  }

  const ok = await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (ok) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const loginUrl = new URL("/login", req.url);
  loginUrl.searchParams.set("next", pathname + search);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|site/).*)"],
};
