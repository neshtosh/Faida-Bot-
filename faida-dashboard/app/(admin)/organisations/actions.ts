"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth";
import { createOrganisation, PilotError } from "@/lib/pilot/service";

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
