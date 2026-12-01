/**
 * Organisation staff sign in with Supabase Auth (email and password).
 * This is the server-side client that reads and writes their session cookies.
 * Faida's own admin login (lib/auth.ts) is separate.
 *
 * Needs SUPABASE_URL and SUPABASE_ANON_KEY (the project's anon or publishable key).
 */
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { noStoreFetch } from "@/lib/supabase";

export function supabaseAuthEnv() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const key = process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_PUBLISHABLE_KEY || "";
  return { url, key };
}

export function isOrgAuthConfigured(): boolean {
  const { url, key } = supabaseAuthEnv();
  return !!(url && key);
}

/** A Supabase client acting as the signed-in staff member (server components and actions). */
export function orgSupabase() {
  const { url, key } = supabaseAuthEnv();
  const store = cookies();
  return createServerClient(url, key, {
    global: { fetch: noStoreFetch },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Server components can't set cookies; middleware refreshes the session instead
        }
      },
    },
  });
}
