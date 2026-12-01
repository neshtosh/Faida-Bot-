/**
 * Organisations signing themselves up (migration 11_org_onboarding.sql).
 *
 * "Tell us about your programme" creates the organisation (pending), an admin
 * account with no password and a draft programme, then queues an invite email
 * to go out 5–10 minutes later. The bot sends it through Resend
 * (faida-export/src/lib/email-outbox.js). The link lets the admin choose a
 * password; the organisation is then active.
 *
 * Faida staff manage it all from the admin dashboard: send an invite now, hold
 * it, send a new one, and suspend, reactivate or delete an organisation.
 * Server only.
 */
import crypto from "crypto";
import { headers } from "next/headers";
import { requirePilotStore, type Row } from "./store";
import { encryptJson } from "./crypto";
import { hashPassword } from "./orgAuth";
import { PilotError } from "./service";

const store = () => requirePilotStore();

export const INVITE_TTL_DAYS = 7;
export const MIN_PASSWORD = 10;

/** Seconds before the invite goes out: random within ORG_INVITE_DELAY_SECONDS (default "300-600", 5–10 minutes). */
export function inviteDelaySeconds(): number {
  const [a, b] = String(process.env.ORG_INVITE_DELAY_SECONDS || "300-600").split("-").map((x) => Math.max(0, Number(x) || 0));
  const lo = Math.min(a, b ?? a), hi = Math.max(a, b ?? a);
  return lo + crypto.randomInt(hi - lo + 1);
}

/** The site's address, for links in emails: PUBLIC_SITE_URL, or the address this request came in on. */
export function siteOrigin(): string {
  const env = process.env.PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_SITE_URL;
  if (env) return env.replace(/\/+$/, "");
  const h = headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "localhost:3000";
  const proto = h.get("x-forwarded-proto") || (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

function fmtDay(d: Date) {
  return new Intl.DateTimeFormat("en-KE", { timeZone: "Africa/Nairobi", weekday: "long", day: "numeric", month: "long" }).format(d);
}

/** The invite email. Plain words; it says the workspace is ready, nothing more. */
export function renderInviteEmail(p: { firstName: string; orgName: string; programmeName?: string; link: string; expires: Date }) {
  const subject = `Your Faida workspace for ${p.orgName} is ready`;
  const draft = p.programmeName ? `, with a draft of ${p.programmeName}` : "";
  const text = [
    `Hi ${p.firstName},`,
    "",
    `Your Faida workspace for ${p.orgName} is ready. We've set it up from the details you sent us${draft}.`,
    "",
    "Set your password and sign in:",
    p.link,
    "",
    `The link works once and stops working on ${fmtDay(p.expires)}.`,
    "",
    "In your workspace you can:",
    "- check your organisation's profile",
    "- check the draft programme and open it for applications",
    "- sign people up. They only need to reply on WhatsApp.",
    "",
    "If you didn't fill in the form on Faida, you can ignore this email.",
    "",
    "Faida",
    "onboard@faidahelp.co.ke",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:560px;margin:0 auto;padding:24px">
<div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px">
<p style="margin:0 0 16px;font-weight:bold;color:#15803d">Faida for organisations</p>
<p style="margin:0 0 12px">Hi ${esc(p.firstName)},</p>
<p style="margin:0 0 12px;line-height:1.5">Your Faida workspace for <strong>${esc(p.orgName)}</strong> is ready. We've set it up from the details you sent us${esc(draft)}.</p>
<p style="margin:24px 0"><a href="${esc(p.link)}" style="background:#1637e8;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold;display:inline-block">Set your password and sign in</a></p>
<p style="margin:0 0 12px;line-height:1.5;color:#475569;font-size:14px">The link works once and stops working on ${esc(fmtDay(p.expires))}. If the button doesn't work, copy this into your browser:<br><span style="word-break:break-all">${esc(p.link)}</span></p>
<p style="margin:16px 0 6px;line-height:1.5">In your workspace you can:</p>
<ul style="margin:0 0 16px;padding-left:20px;line-height:1.6">
<li>check your organisation's profile</li>
<li>check the draft programme and open it for applications</li>
<li>sign people up. They only need to reply on WhatsApp.</li>
</ul>
<p style="margin:0;color:#64748b;font-size:13px">If you didn't fill in the form on Faida, you can ignore this email.</p>
</div>
<p style="margin:12px 0 0;color:#94a3b8;font-size:12px;text-align:center">Faida · onboard@faidahelp.co.ke</p>
</div></body></html>`;
  return { subject, text, html };
}

/** Queues an invite for an admin who has no password yet. Any earlier unsent invite is cancelled. */
export async function queueInvite(org: Row, member: Row, opts: { delaySeconds: number; origin: string; programmeName?: string }) {
  await cancelPendingInvites(org.id);
  const token = crypto.randomBytes(32).toString("base64url");
  const sendAfter = new Date(Date.now() + opts.delaySeconds * 1000);
  const expires = new Date(sendAfter.getTime() + INVITE_TTL_DAYS * 24 * 3600 * 1000);
  const link = `${opts.origin}/org/invite/${token}`;
  const mail = renderInviteEmail({ firstName: String(member.name).split(/\s+/)[0], orgName: org.name, programmeName: opts.programmeName, link, expires });
  const email = await store().insert("email_outbox", {
    org_id: org.id, kind: "org_invite", to_email: member.email, subject: mail.subject,
    body_enc: encryptJson({ html: mail.html, text: mail.text }), send_after: sendAfter.toISOString(),
  });
  await store().insert("org_invites", {
    org_id: org.id, member_id: member.id, token_hash: hashToken(token), email_id: email.id, expires_at: expires.toISOString(),
  });
  return { sendAfter, expires };
}

async function cancelPendingInvites(orgId: string) {
  for (const e of await store().list("email_outbox", { org_id: orgId, kind: "org_invite", status: ["queued", "held"] })) {
    await store().update("email_outbox", e.id, { status: "cancelled" });
  }
}

/** The organisation's profile, from the enquiry form's answers. */
export function profileFromEnquiry(e: Row): Record<string, unknown> {
  const d = (e.details || {}) as Row;
  return {
    contact_name: e.contact_name, contact_role: e.contact_role || "", contact_email: e.contact_email, contact_phone: e.contact_phone || "",
    area: d.area || "", wards: d.wards || "", about: "",
    apply_today: d.apply_today || [], has_list: d.has_list || "", list_size: d.list_size ?? null,
    has_sessions: d.has_sessions || "", wants: d.wants || [], anything_else: d.anything_else || "",
    enquiry_id: e.id,
  };
}

/** Creates a pending organisation and its admin (no password yet) from an enquiry. */
export async function createPendingOrganisation(e: Row) {
  const org = await store().insert("organisations", {
    name: e.organisation_name, kind: e.organisation_kind || "other", status: "pending", profile: profileFromEnquiry(e),
  });
  const member = await store().insert("org_members", {
    org_id: org.id, name: e.contact_name, email: String(e.contact_email).toLowerCase(), password_hash: null, role: "org_admin",
  });
  return { org, member };
}

// ── Opening an invite ────────────────────────────────────────

export type InviteCheck =
  | { ok: true; invite: Row; member: Row; org: Row }
  | { ok: false; reason: string; email?: string };

export async function checkInvite(token: string): Promise<InviteCheck> {
  if (!token || token.length < 20) return { ok: false, reason: "This link isn't complete. Copy the whole link from the email." };
  const [invite] = await store().list("org_invites", { token_hash: hashToken(token) }, { limit: 1 });
  if (!invite) return { ok: false, reason: "This link isn't valid any more. A newer invite may have replaced it." };
  const member = await store().get("org_members", invite.member_id);
  const org = await store().get("organisations", invite.org_id);
  if (!member || !org) return { ok: false, reason: "This workspace no longer exists." };
  if (invite.accepted_at) return { ok: false, reason: "This link has already been used. Sign in with your email and password.", email: member.email };
  if (new Date(invite.expires_at) < new Date()) return { ok: false, reason: "This link has expired. Write to onboard@faidahelp.co.ke for a new one.", email: member.email };
  if (org.status === "suspended") return { ok: false, reason: "This organisation's account is paused. Write to onboard@faidahelp.co.ke.", email: member.email };
  const email = invite.email_id ? await store().get("email_outbox", invite.email_id) : null;
  if (email && email.status === "cancelled") return { ok: false, reason: "This link isn't valid any more. A newer invite may have replaced it.", email: member.email };
  return { ok: true, invite, member, org };
}

/** Sets the admin's password from an invite and activates the organisation. Returns the member. */
export async function acceptInvite(token: string, password: string, confirm: string) {
  const check = await checkInvite(token);
  if (!check.ok) throw new PilotError(check.reason);
  if (password.length < MIN_PASSWORD) throw new PilotError(`Choose a password of at least ${MIN_PASSWORD} characters.`);
  if (password !== confirm) throw new PilotError("The two passwords don't match.");
  const now = new Date().toISOString();
  const member = await store().update("org_members", check.member.id, { password_hash: hashPassword(password), active: true, last_login_at: now });
  await store().update("org_invites", check.invite.id, { accepted_at: now });
  if (check.org.status === "pending") {
    await store().update("organisations", check.org.id, { status: "active", verified_at: now, verified_by: "invite_accepted" });
  }
  return member;
}

// ── Faida staff: managing organisations ──────────────────────

export async function getOrganisationOverview(orgId: string) {
  const org = await store().get("organisations", orgId);
  if (!org) return null;
  const [members, programmes, emails, invites, enquiries] = await Promise.all([
    store().list("org_members", { org_id: orgId }, { orderBy: "created_at" }),
    store().list("programmes", { org_id: orgId }, { orderBy: "created_at" }),
    store().list("email_outbox", { org_id: orgId }, { orderBy: "created_at", desc: true }),
    store().list("org_invites", { org_id: orgId }, { orderBy: "created_at", desc: true }),
    store().list("programme_enquiries", { org_id: orgId }, { orderBy: "created_at", desc: true }),
  ]);
  const invite = invites[0] || null;
  const inviteEmail = invite?.email_id ? emails.find((e) => e.id === invite.email_id) || null : null;
  return { org, members, programmes, emails, invite, inviteEmail, enquiry: enquiries[0] || null };
}

async function latestInviteEmail(orgId: string) {
  const [e] = await store().list("email_outbox", { org_id: orgId, kind: "org_invite" }, { orderBy: "created_at", desc: true, limit: 1 });
  return e || null;
}

export async function sendInviteNow(orgId: string) {
  const e = await latestInviteEmail(orgId);
  if (!e || !["queued", "held"].includes(e.status)) throw new PilotError("There's no invite waiting to go out. Send a new one instead.");
  await store().update("email_outbox", e.id, { status: "queued", send_after: new Date().toISOString() });
}

export async function holdInvite(orgId: string) {
  const e = await latestInviteEmail(orgId);
  if (!e || e.status !== "queued") throw new PilotError("There's no invite waiting to go out.");
  await store().update("email_outbox", e.id, { status: "held" });
}

export async function releaseInvite(orgId: string) {
  const e = await latestInviteEmail(orgId);
  if (!e || e.status !== "held") throw new PilotError("There's no held invite.");
  await store().update("email_outbox", e.id, { status: "queued" });
}

/** A fresh invite to the organisation's first admin, sent at once. Earlier links stop working. */
export async function resendInvite(orgId: string, origin: string) {
  const org = await store().get("organisations", orgId);
  if (!org) throw new PilotError("Organisation not found.");
  const admins = await store().list("org_members", { org_id: orgId, role: "org_admin" }, { orderBy: "created_at" });
  const member = admins.find((m) => !m.password_hash) || admins[0];
  if (!member) throw new PilotError("This organisation has no admin to invite.");
  if (member.password_hash) throw new PilotError(`${member.email} has already set a password. They can sign in at /org/login.`);
  for (const inv of await store().list("org_invites", { org_id: orgId, accepted_at: null })) {
    await store().update("org_invites", inv.id, { expires_at: new Date().toISOString() });
  }
  const [programme] = await store().list("programmes", { org_id: orgId }, { orderBy: "created_at", limit: 1 });
  return queueInvite(org, member, { delaySeconds: 0, origin, programmeName: programme?.name });
}

/** Pauses an organisation: its staff can't sign in, and its emails and WhatsApp messages wait. */
export async function suspendOrganisation(orgId: string) {
  const org = await store().get("organisations", orgId);
  if (!org) throw new PilotError("Organisation not found.");
  await store().update("organisations", orgId, { status: "suspended", suspended_at: new Date().toISOString() });
}

export async function reactivateOrganisation(orgId: string) {
  const org = await store().get("organisations", orgId);
  if (!org) throw new PilotError("Organisation not found.");
  const members = await store().list("org_members", { org_id: orgId });
  const anyPassword = members.some((m) => !!m.password_hash);
  await store().update("organisations", orgId, { status: anyPassword ? "active" : "pending", suspended_at: null });
}

/** Deletes an organisation and everything in it. The enquiry stays, marked declined, for the record. */
export async function deleteOrganisation(orgId: string, typedName: string) {
  const org = await store().get("organisations", orgId);
  if (!org) throw new PilotError("Organisation not found.");
  if (typedName.trim().toLowerCase() !== String(org.name).trim().toLowerCase()) {
    throw new PilotError(`Type the organisation's name, ${org.name}, to delete it.`);
  }
  const enquiries = await store().list("programme_enquiries", { org_id: orgId });
  await store().remove("organisations", orgId);
  for (const e of enquiries) {
    await store().update("programme_enquiries", e.id, {
      status: "declined", notes: `${e.notes ? `${e.notes}\n` : ""}Workspace deleted ${new Date().toISOString().slice(0, 10)}.`,
    });
  }
  return org.name as string;
}

// ── The organisation's own profile ───────────────────────────

export async function updateProfile(orgId: string, input: Record<string, string>) {
  const org = await store().get("organisations", orgId);
  if (!org) throw new PilotError("Organisation not found.");
  const name = (input.name || "").trim();
  const email = (input.contact_email || "").trim().toLowerCase();
  if (!name) throw new PilotError("Please add your organisation's name.");
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new PilotError("Please add a valid contact email.");
  const profile = {
    ...(org.profile || {}),
    contact_name: (input.contact_name || "").trim().slice(0, 200),
    contact_role: (input.contact_role || "").trim().slice(0, 200),
    contact_email: email.slice(0, 200),
    contact_phone: (input.contact_phone || "").trim().slice(0, 40),
    area: (input.area || "").trim().slice(0, 300),
    wards: (input.wards || "").trim().slice(0, 500),
    about: (input.about || "").trim().slice(0, 2000),
    website: (input.website || "").trim().slice(0, 300),
  };
  await store().update("organisations", orgId, { name: name.slice(0, 200), kind: input.kind || org.kind, profile });
}
