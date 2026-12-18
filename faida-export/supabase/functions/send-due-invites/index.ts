/**
 * send-due-invites — internal (pg_cron every minute, migration 12).
 * Sends every invite whose send_after time has passed, as a Supabase Auth
 * invite email. Invites of suspended organisations wait.
 */
import { requireInternal, serve } from "../_shared/core.ts";
import { sendDueInvites } from "../_shared/invites.ts";

serve(async (req) => {
  requireInternal(req);
  return await sendDueInvites();
});
