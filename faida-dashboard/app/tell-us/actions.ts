"use server";

import { createEnquiry, formToValues, type EnquiryValues } from "@/lib/pilot/enquiries";
import { PilotError } from "@/lib/pilot/service";
import { getPilotStore } from "@/lib/pilot/store";

export type TellUsState = { ok?: boolean; error?: string; values?: EnquiryValues; attempt: number; name?: string };

const MIN_SECONDS = 3;

/** Public: stores a programme enquiry. Bots that fill the hidden field or submit instantly are ignored. */
export async function submitEnquiryAction(prev: TellUsState, fd: FormData): Promise<TellUsState> {
  const values = formToValues(fd);
  const attempt = prev.attempt + 1;
  const started = Number(fd.get("started_at") || 0);
  if (String(fd.get("website") || "") || (started && Date.now() - started < MIN_SECONDS * 1000)) {
    return { ok: true, attempt, name: String(values.contact_name || "") }; // looks like a bot: pretend it worked
  }
  if (!getPilotStore()) return { error: "The form isn't connected to a database on this server yet. Please write to us instead.", values, attempt };
  try {
    await createEnquiry(values);
    return { ok: true, attempt, name: String(values.contact_name || "").split(/\s+/)[0] };
  } catch (e) {
    if (e instanceof PilotError) return { error: e.message, values, attempt };
    throw e;
  }
}
