"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { setUpPartner, updateEnquiry } from "@/lib/pilot/enquiries";
import { siteOrigin } from "@/lib/pilot/onboarding";
import { PilotError } from "@/lib/pilot/service";

async function requireAdmin() {
  if (!(await verifySessionToken(cookies().get(SESSION_COOKIE)?.value))) redirect("/login");
}

/** Faida admin: change an enquiry's status or notes. */
export async function updateEnquiryAction(fd: FormData) {
  await requireAdmin();
  const id = String(fd.get("id") || "");
  await updateEnquiry(id, {
    status: fd.has("status") ? String(fd.get("status")) : undefined,
    notes: fd.has("notes") ? String(fd.get("notes")) : undefined,
  });
  revalidatePath("/enquiries");
  redirect(`/enquiries/${id}?saved=1`);
}

export type SetUpState = { error?: string; email?: string; organisation?: string; programme?: string; orgId?: string; sendAfter?: string };

/** Faida admin: create the organisation, its first admin and a draft programme from an enquiry, and email the invite now. */
export async function setUpPartnerAction(_prev: SetUpState, fd: FormData): Promise<SetUpState> {
  if (!(await verifySessionToken(cookies().get(SESSION_COOKIE)?.value))) return { error: "Your admin session has expired. Sign in again." };
  try {
    return await setUpPartner(String(fd.get("id") || ""), { delaySeconds: 0, origin: siteOrigin() });
  } catch (e) {
    if (e instanceof PilotError) return { error: e.message };
    throw e;
  }
}
