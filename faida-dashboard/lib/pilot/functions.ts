/**
 * Calls Faida's Supabase Edge Functions (faida-export/supabase/functions).
 *   internal: true      sends FAIDA_FUNCTIONS_SECRET (Faida admin actions)
 *   accessToken: "..."  acts as the signed-in staff member
 * A problem the function reports for the person (4xx with { error }) becomes a PilotError.
 */
import { PilotError } from "./service";
import { supabaseAuthEnv } from "./orgSupabase";

export function functionsConfigured(): boolean {
  return !!(supabaseAuthEnv().url && process.env.FAIDA_FUNCTIONS_SECRET);
}

export async function callFunction<T = Record<string, any>>(
  name: string,
  body: Record<string, unknown>,
  opts: { internal?: boolean; accessToken?: string } = {},
): Promise<T> {
  const { url, key } = supabaseAuthEnv();
  if (!url) throw new PilotError("This server isn't connected to Supabase yet (SUPABASE_URL).");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (key) headers.apikey = key;
  if (opts.internal) {
    if (!process.env.FAIDA_FUNCTIONS_SECRET) throw new PilotError("FAIDA_FUNCTIONS_SECRET isn't set on this server.");
    headers["x-faida-secret"] = process.env.FAIDA_FUNCTIONS_SECRET;
  }
  if (opts.accessToken) headers.Authorization = `Bearer ${opts.accessToken}`;
  const res = await fetch(`${url.replace(/\/+$/, "")}/functions/v1/${name}`, { method: "POST", headers, body: JSON.stringify(body), cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status < 500 && data?.error) throw new PilotError(data.error);
    throw new Error(`Edge Function ${name} failed (${res.status}): ${data?.error || data?.message || "no details"}`);
  }
  return data as T;
}
