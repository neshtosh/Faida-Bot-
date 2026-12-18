/**
 * The signed-in organisation staff member (Supabase Auth) and their organisation.
 * Server only.
 */
import { redirect } from "next/navigation";
import { getPilotStore, type Row } from "./store";
import { isOrgAuthConfigured, orgSupabase } from "./orgSupabase";
import { can, type Permission } from "./roles";

export type OrgContext = { member: Row; org: Row; accessToken?: string };

/** Looks up the staff member linked to a Supabase user. Null if inactive or the organisation is suspended. */
export async function memberForUser(userId: string): Promise<{ member: Row; org: Row } | { problem: "none" | "suspended" }> {
  const store = getPilotStore();
  if (!store) return { problem: "none" };
  const [member] = await store.list("org_members", { auth_user_id: userId }, { limit: 1 });
  if (!member || !member.active) return { problem: "none" };
  const org = await store.get("organisations", member.org_id);
  if (!org) return { problem: "none" };
  if (org.status === "suspended") return { problem: "suspended" };
  return { member, org };
}

/** The signed-in, active staff member and their organisation, or null. */
export async function getOrgContext(): Promise<OrgContext | null> {
  if (!isOrgAuthConfigured()) return null;
  const sb = orgSupabase();
  const { data } = await sb.auth.getUser();
  if (!data.user) return null;
  const found = await memberForUser(data.user.id);
  if ("problem" in found) return null;
  const { data: s } = await sb.auth.getSession();
  return { ...found, accessToken: s.session?.access_token };
}

/** For pages and actions: the signed-in member, or a redirect to the login page. */
export async function requireOrgContext(permission?: Permission): Promise<OrgContext> {
  const ctx = await getOrgContext();
  if (!ctx) redirect("/org/login");
  if (permission && !can(ctx.member.role, permission)) {
    redirect(`/org?err=${encodeURIComponent("Your role can't do that.")}`);
  }
  return ctx;
}
