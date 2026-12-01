"use server";

import { redirect } from "next/navigation";
import { autoSetUp, createEnquiry, formToValues, type EnquiryValues } from "@/lib/pilot/enquiries";
import { siteOrigin } from "@/lib/pilot/onboarding";
import { PilotError } from "@/lib/pilot/service";
import { getPilotStore } from "@/lib/pilot/store";

export type TellUsState = { ok?: boolean; error?: string; values?: EnquiryValues; attempt: number; name?: string };

const MIN_SECONDS = 3;

const signInPage = (email: string, existing = false) =>
  `/org/login?email=${encodeURIComponent(email)}&${existing ? "existing=1" : "invited=1"}`;

/**
 * Public: stores a programme enquiry, sets up the organisation's workspace and
 * schedules the invite email (5–10 minutes later), then goes to the sign-in
 * page with the email filled in. Bots that fill the hidden field or submit
 * instantly get the same page, and nothing is stored.
 */
export async function submitEnquiryAction(prev: TellUsState, fd: FormData): Promise<TellUsState> {
  const values = formToValues(fd);
  const attempt = prev.attempt + 1;
  const email = String(values.contact_email || "").trim().toLowerCase();
  const started = Number(fd.get("started_at") || 0);
  if (String(fd.get("website") || "") || (started && Date.now() - started < MIN_SECONDS * 1000)) {
    redirect(signInPage(email)); // looks like a bot: pretend it worked
  }
  if (!getPilotStore()) return { error: "The form isn't connected to a database on this server yet. Please write to onboard@faidahelp.co.ke instead.", values, attempt };
  let target: string;
  try {
    const enquiry = await createEnquiry(values);
    const r = await autoSetUp(enquiry, siteOrigin());
    target = signInPage(r.email, r.existingAccount);
  } catch (e) {
    if (e instanceof PilotError) return { error: e.message, values, attempt };
    throw e;
  }
  redirect(target);
}
