/**
 * org-workspace — organisation staff, signed in with Supabase Auth
 * (Authorization: Bearer <their access token>), except legacy_sign_in.
 *
 * Body: { action, ... }
 *   legacy_sign_in  { email, password }  an account made before Supabase Auth: if the
 *                                        old password matches, its Supabase user is created
 *                                        with that password (the dashboard then signs in)
 *   accept_invite   {}                   after choosing a password from an invite link
 *   signed_in       {}                   records the sign-in time
 *   save_profile    { name, kind, about, website, contact_*, area, wards, timezone }   admins only
 *   invite_member   { name, email, role, safeguarding }                      admins only
 *   resend_member_invite { member_id }                                       admins only
 */
import { scryptSync, timingSafeEqual } from "node:crypto";
import { admin, FaidaError, now, q, requireStaff, serve, type StaffContext } from "../_shared/core.ts";
import { isEmail, memberByEmail, ORG_KINDS, ROLE_LABELS } from "../_shared/workspace.ts";
import { scheduleInvite, sendInvite } from "../_shared/invites.ts";

function verifyLegacyPassword(password: string, stored: string): boolean {
  const [scheme, n, saltB64, hashB64] = String(stored || "").split("$");
  if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Uint8Array.from(atob(hashB64), (c) => c.charCodeAt(0));
  const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  const actual = scryptSync(password, salt, expected.length, { N: Number(n) });
  return timingSafeEqual(actual, expected);
}

function requireAdminRole(ctx: StaffContext) {
  if (ctx.member.role !== "org_admin") throw new FaidaError("Only your organisation's admin can do that.", 403);
}

const clip = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

/** An IANA time zone such as Africa/Accra, or null (organisations.profile.timezone, migration 13). */
function validTimeZone(v: unknown): string | null {
  const tz = clip(v, 64);
  if (!tz) return null;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

serve(async (req, body) => {
  const sb = admin();

  if (body.action === "legacy_sign_in") {
    const email = clip(body.email, 200).toLowerCase();
    const member = email ? await memberByEmail(email) : null;
    if (!member || member.auth_user_id || !member.password_hash || !member.active) return { migrated: false };
    if (!verifyLegacyPassword(String(body.password || ""), member.password_hash)) return { migrated: false };
    const org = await q(sb.from("organisations").select("status").eq("id", member.org_id).maybeSingle());
    if (!org || org.status === "suspended") return { migrated: false };
    const { data, error } = await sb.auth.admin.createUser({ email, password: String(body.password), email_confirm: true });
    if (error || !data.user) throw new Error(`legacy account not moved: ${error?.message}`);
    await q(sb.from("org_members").update({ auth_user_id: data.user.id, password_hash: null }).eq("id", member.id));
    return { migrated: true };
  }

  const ctx = await requireStaff(req);

  switch (body.action) {
    case "accept_invite":
    case "signed_in": {
      await q(sb.from("org_members").update({ last_login_at: now(), password_hash: null }).eq("id", ctx.member.id));
      if (body.action === "accept_invite") {
        await q(sb.from("org_invites").update({ status: "accepted", accepted_at: now(), updated_at: now() })
          .eq("member_id", ctx.member.id).eq("status", "sent"));
        if (ctx.org.status === "pending") {
          await q(sb.from("organisations").update({ status: "active", verified_at: now(), verified_by: "invite_accepted", updated_at: now() }).eq("id", ctx.org.id));
        }
      }
      return { ok: true };
    }

    case "save_profile": {
      requireAdminRole(ctx);
      const name = clip(body.name, 200);
      const email = clip(body.contact_email, 200).toLowerCase();
      if (!name) throw new FaidaError("Please add your organisation's name.");
      if (email && !isEmail(email)) throw new FaidaError("Please add a valid contact email.");
      const profile = {
        ...(ctx.org.profile || {}),
        contact_name: clip(body.contact_name, 200), contact_role: clip(body.contact_role, 200),
        contact_email: email, contact_phone: clip(body.contact_phone, 40).replace(/^\+/, ""),
        area: clip(body.area, 300), wards: clip(body.wards, 500),
        about: clip(body.about, 2000), website: clip(body.website, 300),
        timezone: validTimeZone(body.timezone) || ctx.org.profile?.timezone || "Africa/Nairobi",
      };
      const kind = ORG_KINDS.has(String(body.kind)) ? String(body.kind) : ctx.org.kind;
      await q(sb.from("organisations").update({ name, kind, profile, updated_at: now() }).eq("id", ctx.org.id));
      return { ok: true };
    }

    case "invite_member": {
      requireAdminRole(ctx);
      const name = clip(body.name, 200);
      const email = clip(body.email, 200).toLowerCase();
      const role = String(body.role || "");
      if (!name || !isEmail(email) || !(role in ROLE_LABELS)) throw new FaidaError("Name, a valid email and a role are required.");
      if (await memberByEmail(email)) throw new FaidaError("That email already has an account.");
      const member = await q(sb.from("org_members").insert({
        org_id: ctx.org.id, name, email, role, safeguarding: !!body.safeguarding,
      }).select().single());
      const invite = await scheduleInvite({ orgId: ctx.org.id, memberId: member.id, kind: "team_invite", delaySeconds: 0, meta: { invited_by: ctx.member.name } });
      await sendInvite(invite);
      return { ok: true, email };
    }

    case "resend_member_invite": {
      requireAdminRole(ctx);
      const member = await q(sb.from("org_members").select("*").eq("id", String(body.member_id || "")).maybeSingle());
      if (!member || member.org_id !== ctx.org.id) throw new FaidaError("Member not found.", 404);
      const invite = await scheduleInvite({ orgId: ctx.org.id, memberId: member.id, kind: member.role === "org_admin" && member.id === ctx.member.id ? "org_invite" : "team_invite", delaySeconds: 0, meta: { invited_by: ctx.member.name } });
      await sendInvite(invite);
      return { ok: true, email: member.email };
    }

    default:
      throw new FaidaError("Unknown action.");
  }
});
