/**
 * Invites, sent as Supabase Auth invite emails (auth.admin.inviteUserByEmail),
 * so they go out through the project's SMTP with the "Invite user" template
 * (faida-export/supabase/templates/invite.html).
 *
 * An invite is a row in org_invites with a send_after time. pg_cron calls
 * send-due-invites every minute (migration 12); Faida staff can send one now.
 */
import { admin, FaidaError, now, q, type Row } from "./core.ts";
import { ROLE_LABELS } from "./workspace.ts";

const MAX_ATTEMPTS = 5;

/** Seconds before an organisation's invite goes out: random within FAIDA_INVITE_DELAY_SECONDS (default "300-600"). */
export function inviteDelaySeconds(): number {
  const [a, b] = String(Deno.env.get("FAIDA_INVITE_DELAY_SECONDS") || "300-600").split("-").map((x) => Math.max(0, Number(x) || 0));
  const lo = Math.min(a, b ?? a), hi = Math.max(a, b ?? a);
  const r = new Uint32Array(1);
  crypto.getRandomValues(r);
  return lo + (r[0] % (hi - lo + 1));
}

/** Schedules an invite for a staff member. Any earlier unsent invite of theirs is cancelled. */
export async function scheduleInvite(o: { orgId: string; memberId: string; kind: "org_invite" | "team_invite"; delaySeconds: number; meta?: Row | Record<string, unknown> }) {
  const sb = admin();
  await q(sb.from("org_invites").update({ status: "cancelled", updated_at: now() }).eq("member_id", o.memberId).in("status", ["scheduled", "held"]));
  return q(sb.from("org_invites").insert({
    org_id: o.orgId, member_id: o.memberId, kind: o.kind, meta: o.meta || {},
    send_after: new Date(Date.now() + o.delaySeconds * 1000).toISOString(),
  }).select().single());
}

/**
 * Sends one invite. A staff member who was invited before but never set a
 * password gets a fresh Supabase user, so only the newest link works.
 * Returns "skipped" for a suspended organisation (the invite waits).
 */
export async function sendInvite(invite: Row): Promise<"sent" | "skipped" | "cancelled"> {
  const sb = admin();
  const member = await q(sb.from("org_members").select("*").eq("id", invite.member_id).maybeSingle());
  const org = await q(sb.from("organisations").select("*").eq("id", invite.org_id).maybeSingle());
  if (!member || !org) {
    await q(sb.from("org_invites").update({ status: "cancelled", error: "staff member or organisation gone", updated_at: now() }).eq("id", invite.id));
    return "cancelled";
  }
  if (org.status === "suspended") return "skipped";

  if (member.auth_user_id) {
    const { data } = await sb.auth.admin.getUserById(member.auth_user_id);
    // An invited user is confirmed once they open their link and set a password
    if (data?.user?.email_confirmed_at) {
      await q(sb.from("org_invites").update({ status: "cancelled", error: "already has a password", updated_at: now() }).eq("id", invite.id));
      throw new FaidaError(`${member.email} has already set a password. They can sign in, or use "Forgot your password?".`);
    }
    if (data?.user) await sb.auth.admin.deleteUser(member.auth_user_id);
  }

  const [programme] = await q(sb.from("programmes").select("name").eq("org_id", org.id).order("created_at").limit(1));
  const meta = (invite.meta || {}) as Row;
  const { data, error } = await sb.auth.admin.inviteUserByEmail(member.email, {
    data: {
      kind: invite.kind,
      first_name: String(member.name).split(/\s+/)[0],
      org_name: org.name,
      programme_name: invite.kind === "org_invite" ? programme?.name || "" : "",
      role_label: ROLE_LABELS[member.role] || member.role,
      invited_by: meta.invited_by || "Your organisation's admin",
    },
  });
  if (error || !data?.user) {
    const attempts = (invite.attempts || 0) + 1;
    await q(sb.from("org_invites").update({
      attempts, error: String(error?.message || "no user returned").slice(0, 300), updated_at: now(),
      status: attempts >= MAX_ATTEMPTS ? "failed" : "scheduled",
      send_after: new Date(Date.now() + attempts * 2 * 60 * 1000).toISOString(),
    }).eq("id", invite.id));
    throw new Error(`invite not sent: ${error?.message}`);
  }
  await q(sb.from("org_members").update({ auth_user_id: data.user.id }).eq("id", member.id));
  await q(sb.from("org_invites").update({ status: "sent", sent_at: now(), attempts: (invite.attempts || 0) + 1, error: null, updated_at: now() }).eq("id", invite.id));
  return "sent";
}

/** Sends every scheduled invite whose time has come. */
export async function sendDueInvites(limit = 20) {
  const due = await q(admin().from("org_invites").select("*").eq("status", "scheduled").lte("send_after", now()).order("send_after").limit(limit * 2));
  const result = { sent: 0, failed: 0, skipped: 0 };
  for (const invite of due) {
    if (result.sent + result.failed >= limit) break;
    try {
      const r = await sendInvite(invite);
      if (r === "sent") result.sent++;
      else result.skipped++;
    } catch (e) {
      console.error("invite", invite.id, (e as Error).message);
      result.failed++;
    }
  }
  return result;
}

/** The newest invite of an organisation's (unaccepted) admin. */
export async function latestInvite(orgId: string): Promise<Row | null> {
  const [inv] = await q(admin().from("org_invites").select("*").eq("org_id", orgId).neq("status", "cancelled").order("created_at", { ascending: false }).limit(1));
  return inv || null;
}
