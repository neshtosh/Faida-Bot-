/**
 * Reads for the admin pages about organisations that signed themselves up
 * (migration 11_org_onboarding.sql). Everything that changes them (the form,
 * invites, suspending, deleting) runs in Supabase Edge Functions
 * (faida-export/supabase/functions). Server only.
 */
import { requirePilotStore } from "./store";

export async function getOrganisationOverview(orgId: string) {
  const store = requirePilotStore();
  const org = await store.get("organisations", orgId);
  if (!org) return null;
  const [members, programmes, invites, enquiries] = await Promise.all([
    store.list("org_members", { org_id: orgId }, { orderBy: "created_at" }),
    store.list("programmes", { org_id: orgId }, { orderBy: "created_at" }),
    store.list("org_invites", { org_id: orgId }, { orderBy: "created_at", desc: true }),
    store.list("programme_enquiries", { org_id: orgId }, { orderBy: "created_at", desc: true }),
  ]);
  const invite = invites.find((i) => i.status !== "cancelled") || null;
  return { org, members, programmes, invites, invite, enquiry: enquiries[0] || null };
}
