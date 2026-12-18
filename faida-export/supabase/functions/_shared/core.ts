/**
 * Shared plumbing for Faida's Edge Functions: the service-role client,
 * JSON responses, and the two ways a caller proves who it is:
 *   - internal: the dashboard's server and pg_cron send FAIDA_FUNCTIONS_SECRET
 *     in the x-faida-secret header
 *   - staff: an organisation staff member's Supabase session (Authorization: Bearer)
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

export type Row = Record<string, any> & { id: string };

/** A problem to show the person, not a crash. */
export class FaidaError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

let client: SupabaseClient | null = null;

export function admin(): SupabaseClient {
  if (!client) {
    client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

/** Unwraps a Supabase result, throwing on error. */
export async function q<T = any>(p: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}

export const now = () => new Date().toISOString();

function safeEqual(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The dashboard's server or pg_cron. */
export function requireInternal(req: Request) {
  const secret = Deno.env.get("FAIDA_FUNCTIONS_SECRET") || "";
  if (!secret) throw new FaidaError("FAIDA_FUNCTIONS_SECRET isn't set on the Edge Functions.", 500);
  if (!safeEqual(req.headers.get("x-faida-secret") || "", secret)) throw new FaidaError("Not allowed.", 401);
}

export type StaffContext = { userId: string; member: Row; org: Row };

/** An organisation staff member signed in with Supabase Auth, in an organisation that isn't suspended. */
export async function requireStaff(req: Request): Promise<StaffContext> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) throw new FaidaError("Please sign in.", 401);
  const { data, error } = await admin().auth.getUser(token);
  if (error || !data.user) throw new FaidaError("Please sign in again.", 401);
  const [member] = await q(admin().from("org_members").select("*").eq("auth_user_id", data.user.id).limit(1));
  if (!member || !member.active) throw new FaidaError("This account isn't part of an organisation on Faida.", 403);
  const org = await q(admin().from("organisations").select("*").eq("id", member.org_id).maybeSingle());
  if (!org || org.status === "suspended") throw new FaidaError("Your organisation's account is paused. Write to onboard@faidahelp.co.ke.", 403);
  return { userId: data.user.id, member, org };
}

/** A POST-only JSON endpoint. Expected problems come back as { error } with their status. */
export function serve(handler: (req: Request, body: Record<string, any>) => Promise<unknown>) {
  Deno.serve(async (req) => {
    if (req.method !== "POST") return json({ error: "Use POST." }, 405);
    try {
      const body = await req.json().catch(() => ({}));
      return json((await handler(req, body)) ?? { ok: true });
    } catch (e) {
      if (e instanceof FaidaError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: "Something went wrong on Faida's side. Please try again." }, 500);
    }
  });
}

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
