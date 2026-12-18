import { NextRequest, NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";

// Routes reachable without an admin session. "/" (organisations) and "/people" are the
// public site (see rewrites in next.config.js) and its assets live under /site. /api/cron/scrape
// checks CRON_SECRET itself. "/tell-us" is the public programme enquiry form.
const PUBLIC_PATHS = ["/", "/people", "/login", "/api/auth/login", "/api/auth/logout", "/api/cron/scrape", "/tell-us"];

// Organisation staff pages reachable without a session: signing in, choosing a password
// from an invite or reset link, and asking for a reset link.
const ORG_PUBLIC = ["/org/login", "/org/set-password", "/org/forgot"];

// The organisation workspace (docs/PILOT.md) uses Supabase Auth, separate from
// Faida's admin login. Pages check the member's role and organisation again.
function isOrgPath(pathname: string) {
  return pathname === "/org" || pathname.startsWith("/org/") || pathname.startsWith("/api/org/");
}

/** Refreshes the staff member's Supabase session and says whether there is one. */
async function orgSession(req: NextRequest) {
  let res = NextResponse.next({ request: req });
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return { res, signedIn: false };
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await supabase.auth.getUser();
  return { res, signedIn: !!data.user };
}

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC_PATHS.includes(pathname)) return NextResponse.next();

  if (isOrgPath(pathname)) {
    const { res, signedIn } = await orgSession(req);
    if (signedIn || ORG_PUBLIC.includes(pathname)) return res;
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
