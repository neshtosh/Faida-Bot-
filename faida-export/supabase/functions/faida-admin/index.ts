/**
 * faida-admin — internal. Faida staff's actions on partner organisations,
 * called by the admin dashboard's server after it has checked the admin
 * session (x-faida-secret).
 *
 * Body: { action, ... }
 *   set_up_enquiry   { enquiry_id }                       workspace from an older enquiry; invite now
 *   create_org       { name, kind, admin_name, admin_email } organisation added by hand; invite now
 *   send_now         { org_id }    the waiting invite goes out now
 *   hold / release   { org_id }    stop / restart the waiting invite
 *   resend           { org_id }    a new invite to the admin who hasn't set a password
 *   suspend          { org_id }    staff can't sign in (Supabase users banned); messages wait
 *   reactivate       { org_id }
 *   delete           { org_id, confirm_name }  the organisation, its staff's Supabase users and everything in it
 */
import { admin, FaidaError, now, q, requireInternal, serve, type Row } from "../_shared/core.ts";
import { createWorkspace, isEmail, memberByEmail, ORG_KINDS } from "../_shared/workspace.ts";
import { latestInvite, scheduleInvite, sendInvite } from "../_shared/invites.ts";

const BAN = "876000h"; // about 100 years: until reactivated

async function getOrg(id: string): Promise<Row> {
  const org = await q(admin().from("organisations").select("*").eq("id", id).maybeSingle());
  if (!org) throw new FaidaError("Organisation not found.", 404);
  return org;
}

async function members(orgId: string): Promise<Row[]> {
  return q(admin().from("org_members").select("*").eq("org_id", orgId).order("created_at"));
}

async function inviteNow(orgId: string, memberId: string) {
  const invite = await scheduleInvite({ orgId, memberId, kind: "org_invite", delaySeconds: 0 });
  await sendInvite(invite);
}

serve(async (req, body) => {
  requireInternal(req);
  const sb = admin();
  const orgId = String(body.org_id || "");

  switch (body.action) {
    case "set_up_enquiry": {
      const e = await q(sb.from("programme_enquiries").select("*").eq("id", String(body.enquiry_id || "")).maybeSingle());
      if (!e) throw new FaidaError("Enquiry not found.", 404);
      if (e.status === "set_up") throw new FaidaError("This enquiry has already been set up.");
      const { org, member, programme } = await createWorkspace(e);
      await inviteNow(org.id, member.id);
      return { org_id: org.id, organisation: org.name, programme: programme.name, email: member.email };
    }

    case "create_org": {
      const name = String(body.name || "").trim();
      const adminName = String(body.admin_name || "").trim();
      const email = String(body.admin_email || "").trim().toLowerCase();
      if (!name || !adminName || !isEmail(email)) throw new FaidaError("Organisation name, admin name and a valid email are required.");
      if (await memberByEmail(email)) throw new FaidaError("That email already has an account.");
      const kind = ORG_KINDS.has(String(body.kind)) ? String(body.kind) : "ngo";
      const org = await q(sb.from("organisations").insert({
        name, kind, status: "pending", profile: { contact_name: adminName, contact_email: email },
      }).select().single());
      const member = await q(sb.from("org_members").insert({ org_id: org.id, name: adminName, email, role: "org_admin" }).select().single());
      await inviteNow(org.id, member.id);
      return { org_id: org.id, organisation: org.name, email };
    }

    case "send_now": {
      const inv = await latestInvite(orgId);
      if (!inv || !["scheduled", "held"].includes(inv.status)) throw new FaidaError("There's no invite waiting to go out. Send a new one instead.");
      if ((await getOrg(orgId)).status === "suspended") throw new FaidaError("Reactivate the organisation first.");
      await q(sb.from("org_invites").update({ status: "scheduled", send_after: now(), updated_at: now() }).eq("id", inv.id));
      await sendInvite({ ...inv, status: "scheduled" });
      return { ok: true };
    }

    case "hold": {
      const inv = await latestInvite(orgId);
      if (!inv || inv.status !== "scheduled") throw new FaidaError("There's no invite waiting to go out.");
      await q(sb.from("org_invites").update({ status: "held", updated_at: now() }).eq("id", inv.id));
      return { ok: true };
    }

    case "release": {
      const inv = await latestInvite(orgId);
      if (!inv || inv.status !== "held") throw new FaidaError("There's no held invite.");
      await q(sb.from("org_invites").update({ status: "scheduled", updated_at: now() }).eq("id", inv.id));
      return { ok: true };
    }

    case "resend": {
      const org = await getOrg(orgId);
      if (org.status === "suspended") throw new FaidaError("Reactivate the organisation first.");
      const admins = (await members(orgId)).filter((m) => m.role === "org_admin");
      if (!admins.length) throw new FaidaError("This organisation has no admin to invite.");
      const inv = await latestInvite(orgId);
      const member = admins.find((m) => m.id === inv?.member_id) || admins[0];
      await inviteNow(orgId, member.id);
      return { ok: true, email: member.email };
    }

    case "suspend": {
      await getOrg(orgId);
      await q(sb.from("organisations").update({ status: "suspended", suspended_at: now(), updated_at: now() }).eq("id", orgId));
      for (const m of await members(orgId)) {
        if (m.auth_user_id) await sb.auth.admin.updateUserById(m.auth_user_id, { ban_duration: BAN });
      }
      return { ok: true };
    }

    case "reactivate": {
      await getOrg(orgId);
      const ms = await members(orgId);
      for (const m of ms) {
        if (m.auth_user_id) await sb.auth.admin.updateUserById(m.auth_user_id, { ban_duration: "none" });
      }
      const accepted = await q(sb.from("org_invites").select("id").eq("org_id", orgId).eq("status", "accepted").limit(1));
      const hasPassword = accepted.length > 0 || ms.some((m) => !!m.password_hash);
      await q(sb.from("organisations").update({ status: hasPassword ? "active" : "pending", suspended_at: null, updated_at: now() }).eq("id", orgId));
      return { ok: true };
    }

    case "delete": {
      const org = await getOrg(orgId);
      if (String(body.confirm_name || "").trim().toLowerCase() !== String(org.name).trim().toLowerCase()) {
        throw new FaidaError(`Type the organisation's name, ${org.name}, to delete it.`);
      }
      const ms = await members(orgId);
      const enquiries = await q(sb.from("programme_enquiries").select("*").eq("org_id", orgId));
      for (const m of ms) if (m.auth_user_id) await sb.auth.admin.deleteUser(m.auth_user_id);
      await q(sb.from("organisations").delete().eq("id", orgId));
      for (const e of enquiries) {
        await q(sb.from("programme_enquiries").update({
          status: "declined", updated_at: now(),
          notes: `${e.notes ? `${e.notes}\n` : ""}Workspace deleted ${now().slice(0, 10)}.`,
        }).eq("id", e.id));
      }
      return { ok: true, organisation: org.name };
    }

    default:
      throw new FaidaError("Unknown action.");
  }
});
