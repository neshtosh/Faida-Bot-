/**
 * submit-enquiry — public. "Tell us about your programme" (/tell-us).
 *
 * Stores the enquiry and sets up the organisation's workspace at once:
 * the organisation (pending), its admin, a draft programme and a profile
 * from the answers. The invite is scheduled 5–10 minutes later; pg_cron and
 * send-due-invites send it. If the email already has an account, the enquiry
 * waits for Faida staff and no second workspace is made.
 *
 * Body: { values: { field: value | [values] }, website?: string, started_at?: number }
 * Returns: { email, existingAccount }
 */
import { admin, q, serve } from "../_shared/core.ts";
import { createWorkspace, enquiryFromValues, memberByEmail, type Values } from "../_shared/workspace.ts";
import { inviteDelaySeconds, scheduleInvite } from "../_shared/invites.ts";

const MIN_SECONDS = 3;

serve(async (_req, body) => {
  const values = (body.values || {}) as Values;
  const email = String((values.contact_email as string) || "").trim().toLowerCase();
  const started = Number(body.started_at || 0);
  // Bots fill the hidden field or submit at once: answer as if it worked, store nothing
  if (String(body.website || "") || (started && Date.now() - started < MIN_SECONDS * 1000)) {
    return { email, existingAccount: false };
  }

  const enquiry = await q(admin().from("programme_enquiries").insert(enquiryFromValues(values)).select().single());

  if (await memberByEmail(enquiry.contact_email)) {
    await q(admin().from("programme_enquiries").update({
      notes: "This email already had a Faida account, so no new workspace was made. Add the programme in their existing workspace.",
    }).eq("id", enquiry.id));
    return { email: enquiry.contact_email, existingAccount: true };
  }

  const { org, member } = await createWorkspace(enquiry);
  await scheduleInvite({ orgId: org.id, memberId: member.id, kind: "org_invite", delaySeconds: inviteDelaySeconds() });
  return { email: enquiry.contact_email, existingAccount: false };
});
