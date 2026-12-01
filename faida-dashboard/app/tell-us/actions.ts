"use server";

import { redirect } from "next/navigation";
import { formToValues, type EnquiryValues } from "@/lib/pilot/enquiries";
import { callFunction } from "@/lib/pilot/functions";
import { PilotError } from "@/lib/pilot/service";

export type TellUsState = { ok?: boolean; error?: string; values?: EnquiryValues; attempt: number; name?: string };

/**
 * Public: sends the enquiry to the Edge Function submit-enquiry, which stores
 * it, sets up the organisation's workspace and schedules the invite email
 * (5–10 minutes later). Then goes to the sign-in page with the email filled in.
 */
export async function submitEnquiryAction(prev: TellUsState, fd: FormData): Promise<TellUsState> {
  const values = formToValues(fd);
  const attempt = prev.attempt + 1;
  let target: string;
  try {
    const r = await callFunction<{ email: string; existingAccount: boolean }>("submit-enquiry", {
      values, website: String(fd.get("website") || ""), started_at: Number(fd.get("started_at") || 0),
    });
    target = `/org/login?email=${encodeURIComponent(r.email)}&${r.existingAccount ? "existing=1" : "invited=1"}`;
  } catch (e) {
    if (e instanceof PilotError) return { error: e.message, values, attempt };
    console.error(e);
    return { error: "We couldn't send the form just now. Please try again, or write to onboard@faidahelp.co.ke.", values, attempt };
  }
  redirect(target);
}
