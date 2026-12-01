/**
 * Programme enquiries from the public "Tell us about your programme" form
 * (/tell-us). Storing one and setting up the workspace happens in the Edge
 * Function submit-enquiry (faida-export/supabase/functions); this module
 * reads the form and serves the admin pages. Server only.
 */
import { requirePilotStore } from "./store";
import { PilotError } from "./service";

export type EnquiryValues = Record<string, string | string[]>;

export function formToValues(fd: FormData): EnquiryValues {
  const out: EnquiryValues = {};
  fd.forEach((value, key) => {
    if (key.startsWith("$")) return; // Next's internal action fields
    const v = String(value);
    if (key in out) out[key] = ([] as string[]).concat(out[key] as string[], v);
    else out[key] = ["apply_today", "wants"].includes(key) ? [v] : v;
  });
  return out;
}

export async function listEnquiries(status?: string) {
  const store = requirePilotStore();
  return store.list("programme_enquiries", status ? { status } : {}, { orderBy: "created_at", desc: true });
}

export async function getEnquiry(id: string) {
  const e = await requirePilotStore().get("programme_enquiries", id);
  if (!e) throw new PilotError("Enquiry not found.");
  return e;
}

export async function updateEnquiry(id: string, patch: { status?: string; notes?: string }) {
  const e = await getEnquiry(id);
  const body: Record<string, unknown> = {};
  if (patch.status && ["new", "contacted", "declined"].includes(patch.status) && e.status !== "set_up") body.status = patch.status;
  if (patch.notes !== undefined) body.notes = patch.notes.slice(0, 4000);
  return requirePilotStore().update("programme_enquiries", e.id, body);
}
