"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { PilotError } from "@/lib/pilot/service";
import { callFunction } from "@/lib/pilot/functions";

export type CreateOrgState = { error?: string; org?: string; email?: string; orgId?: string };

const isAdmin = async () => verifySessionToken(cookies().get(SESSION_COOKIE)?.value);

/** Faida admin only: adds an organisation and invites its first admin by email (Edge Function faida-admin). */
export async function createOrganisationAction(_prev: CreateOrgState, fd: FormData): Promise<CreateOrgState> {
  if (!(await isAdmin())) return { error: "Your admin session has expired. Sign in again." };
  try {
    const r = await callFunction<{ org_id: string; organisation: string; email: string }>("faida-admin", {
      action: "create_org",
      name: String(fd.get("name") || ""), kind: String(fd.get("kind") || "ngo"),
      admin_name: String(fd.get("adminName") || ""), admin_email: String(fd.get("adminEmail") || ""),
    }, { internal: true });
    revalidatePath("/organisations");
    return { org: r.organisation, email: r.email, orgId: r.org_id };
  } catch (e) {
    if (e instanceof PilotError) return { error: e.message };
    throw e;
  }
}

const DONE: Record<string, string> = {
  send_now: "The invite has been sent.",
  hold: "Invite held. It won't go out until you release it.",
  release: "Invite released. It goes out at its scheduled time, or within a minute if that has passed.",
  resend: "A new invite has been sent. Earlier links no longer work.",
  suspend: "Suspended. Their staff can't sign in, and their invites and WhatsApp messages wait.",
  reactivate: "Reactivated.",
};

/**
 * Faida admin: manage an organisation (Edge Function faida-admin). The form
 * field `op` picks: send_now, hold, release, resend, suspend, reactivate, delete.
 */
export async function manageOrganisationAction(fd: FormData) {
  if (!(await isAdmin())) redirect("/login");
  const id = String(fd.get("id") || "");
  const op = String(fd.get("op") || "");
  const back = `/organisations/${id}`;
  let target: string;
  try {
    const r = await callFunction<{ organisation?: string }>("faida-admin", {
      action: op, org_id: id, confirm_name: String(fd.get("confirm_name") || ""),
    }, { internal: true });
    target = op === "delete"
      ? `/organisations?msg=${encodeURIComponent(`${r.organisation} and everything in it was deleted.`)}`
      : `${back}?msg=${encodeURIComponent(DONE[op] || "Done.")}`;
  } catch (e) {
    if (!(e instanceof PilotError)) throw e;
    target = `${back}?err=${encodeURIComponent(e.message)}`;
  }
  revalidatePath("/organisations");
  redirect(target);
}
