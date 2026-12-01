"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { createOrganisation, PilotError } from "@/lib/pilot/service";
import * as onboarding from "@/lib/pilot/onboarding";

export type CreateOrgState = { error?: string; org?: string; email?: string; tempPassword?: string };

/** Faida admin only: creates a partner organisation and its first admin account. */
export async function createOrganisationAction(_prev: CreateOrgState, fd: FormData): Promise<CreateOrgState> {
  if (!(await verifySessionToken(cookies().get(SESSION_COOKIE)?.value))) return { error: "Your admin session has expired. Sign in again." };
  try {
    const r = await createOrganisation({
      name: String(fd.get("name") || ""),
      kind: String(fd.get("kind") || "ngo"),
      adminName: String(fd.get("adminName") || ""),
      adminEmail: String(fd.get("adminEmail") || ""),
    });
    revalidatePath("/organisations");
    return { org: r.org.name, email: r.email, tempPassword: r.tempPassword };
  } catch (e) {
    if (e instanceof PilotError) return { error: e.message };
    throw e;
  }
}

/**
 * Faida admin: manage an organisation. One form field, `op`, picks what to do:
 * send_now, hold, release, resend (the invite); suspend, reactivate, delete.
 */
export async function manageOrganisationAction(fd: FormData) {
  if (!(await verifySessionToken(cookies().get(SESSION_COOKIE)?.value))) redirect("/login");
  const id = String(fd.get("id") || "");
  const op = String(fd.get("op") || "");
  const back = `/organisations/${id}`;
  let target = back;
  try {
    let msg = "";
    switch (op) {
      case "send_now": await onboarding.sendInviteNow(id); msg = "The invite goes out within a minute."; break;
      case "hold": await onboarding.holdInvite(id); msg = "Invite held. It won't go out until you release it."; break;
      case "release": await onboarding.releaseInvite(id); msg = "Invite released. It goes out at its scheduled time, or at once if that has passed."; break;
      case "resend": await onboarding.resendInvite(id, onboarding.siteOrigin()); msg = "A new invite goes out within a minute. Earlier links no longer work."; break;
      case "suspend": await onboarding.suspendOrganisation(id); msg = "Suspended. Their staff can't sign in, and their emails and WhatsApp messages wait."; break;
      case "reactivate": await onboarding.reactivateOrganisation(id); msg = "Reactivated."; break;
      case "delete": {
        const name = await onboarding.deleteOrganisation(id, String(fd.get("confirm_name") || ""));
        target = `/organisations?msg=${encodeURIComponent(`${name} and everything in it was deleted.`)}`;
        break;
      }
      default: throw new PilotError("Unknown action.");
    }
    if (op !== "delete") target = `${back}?msg=${encodeURIComponent(msg)}`;
  } catch (e) {
    if (!(e instanceof PilotError)) throw e;
    target = `${back}?err=${encodeURIComponent(e.message)}`;
  }
  revalidatePath("/organisations");
  redirect(target);
}
