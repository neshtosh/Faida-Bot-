"use server";

/**
 * Server actions for the organisation workspace. Each checks the member's
 * role (requireOrgContext) and the service checks the organisation owns the
 * record. Expected problems (PilotError) come back as a message on the page.
 */
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { memberForUser, requireOrgContext } from "@/lib/pilot/orgAuth";
import { createClient } from "@supabase/supabase-js";
import { isOrgAuthConfigured, orgSupabase, supabaseAuthEnv } from "@/lib/pilot/orgSupabase";
import { callFunction } from "@/lib/pilot/functions";
import { noStoreFetch } from "@/lib/supabase";
import { getPilotStore } from "@/lib/pilot/store";
import * as svc from "@/lib/pilot/service";
import * as eng from "@/lib/pilot/engagement";
import type { Permission } from "@/lib/pilot/roles";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "");

/** Runs fn; on success goes to `to` with ?msg=, on an expected problem back to `back` with ?err=. */
async function run(permission: Permission, back: string, fn: (ctx: Awaited<ReturnType<typeof requireOrgContext>>) => Promise<string | { to: string; msg: string }>) {
  const ctx = await requireOrgContext(permission);
  let target: string;
  try {
    const r = await fn(ctx);
    const { to, msg } = typeof r === "string" ? { to: back, msg: r } : r;
    revalidatePath("/org", "layout");
    target = `${to}${to.includes("?") ? "&" : "?"}msg=${encodeURIComponent(msg)}`;
  } catch (e) {
    if (!(e instanceof svc.PilotError)) throw e;
    target = `${back}${back.includes("?") ? "&" : "?"}err=${encodeURIComponent(e.message)}`;
  }
  redirect(target);
}

// ── Sign in and out (Supabase Auth) ──────────────────────────

const PAUSED = "Your organisation's account is paused. Write to onboard@faidahelp.co.ke.";
const MIN_PASSWORD = 10;

/** True if this email belongs to someone who was invited and hasn't set a password yet. */
async function waitingForInvite(email: string): Promise<boolean> {
  const store = getPilotStore();
  if (!store) return false;
  const [member] = await store.list("org_members", { email }, { limit: 1 });
  if (!member || !member.active || member.password_hash) return false;
  const invites = await store.list("org_invites", { member_id: member.id });
  return invites.some((i) => ["scheduled", "held", "sent"].includes(i.status)) && !invites.some((i) => i.status === "accepted");
}

export async function loginAction(fd: FormData) {
  const email = str(fd, "email").trim().toLowerCase();
  const password = str(fd, "password");
  const back = (msg: string) => `/org/login?email=${encodeURIComponent(email)}&err=${encodeURIComponent(msg)}`;
  if (!getPilotStore() || !isOrgAuthConfigured()) redirect(back("Sign-in isn't set up on this server yet."));
  const sb = orgSupabase();
  let { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error && /banned/i.test(error.message)) redirect(back(PAUSED));
  if (error) {
    // An account made before Supabase Auth moves over the first time it signs in
    const r = await callFunction<{ migrated: boolean }>("org-workspace", { action: "legacy_sign_in", email, password }).catch(() => ({ migrated: false }));
    if (r.migrated) ({ data, error } = await sb.auth.signInWithPassword({ email, password }));
  }
  if (error || !data.session || !data.user) {
    if (await waitingForInvite(email)) redirect(back("You haven't set a password yet. Open the link in the invite email we sent you."));
    redirect(back("That email and password don't match an active account."));
  }
  const found = await memberForUser(data.user.id);
  if ("problem" in found) {
    await sb.auth.signOut();
    redirect(back(found.problem === "suspended" ? PAUSED : "That email and password don't match an active account."));
  }
  await callFunction("org-workspace", { action: "signed_in" }, { accessToken: data.session.access_token }).catch(() => undefined);
  redirect("/org");
}

/**
 * From an invite or password-reset email (?token_hash=…&type=invite|recovery),
 * or for a signed-in member: sets their password. The link's token is used only
 * here, when the form is sent, so email scanners that open links don't use it up.
 */
export async function setPasswordAction(fd: FormData) {
  const type = str(fd, "type") === "recovery" ? "recovery" : "invite";
  const tokenHash = str(fd, "token_hash");
  const email = str(fd, "email");
  const password = str(fd, "password");
  const here = (extra: string) =>
    `/org/set-password?type=${type}${tokenHash ? `&token_hash=${encodeURIComponent(tokenHash)}` : ""}&email=${encodeURIComponent(email)}&${extra}`;
  if (password.length < MIN_PASSWORD) redirect(here(`err=${encodeURIComponent(`Choose a password of at least ${MIN_PASSWORD} characters.`)}`));
  if (password !== str(fd, "confirm")) redirect(here(`err=${encodeURIComponent("The two passwords don't match.")}`));

  const sb = orgSupabase();
  let session: { access_token: string; refresh_token: string } | null = null;
  if (tokenHash) {
    const { data, error } = await sb.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error || !data.session) redirect(`/org/set-password?type=${type}&email=${encodeURIComponent(email)}&expired=1`);
    session = data.session;
  } else {
    if (!(await sb.auth.getUser()).data.user) redirect("/org/login");
    session = (await sb.auth.getSession()).data.session;
    if (!session) redirect("/org/login");
  }

  // Change it as the user, in this session. (Changing it with the admin API would sign them out everywhere.)
  const { url, key } = supabaseAuthEnv();
  const asUser = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: noStoreFetch } });
  await asUser.auth.setSession(session);
  const { error: pwError } = await asUser.auth.updateUser({ password });
  // The link has been used; they're signed in, so a second try needs no token
  if (pwError) redirect(`/org/set-password?type=${type}&email=${encodeURIComponent(email)}&err=${encodeURIComponent(`That password can't be used: ${pwError.message}`)}`);
  const accessToken = session.access_token;

  let target = "/org";
  try {
    if (type === "invite") {
      await callFunction("org-workspace", { action: "accept_invite" }, { accessToken });
      target = "/org/profile?welcome=1";
    } else {
      await callFunction("org-workspace", { action: "signed_in" }, { accessToken });
      target = `/org?msg=${encodeURIComponent("Your new password is set.")}`;
    }
  } catch (e) {
    if (!(e instanceof svc.PilotError)) throw e;
    await sb.auth.signOut();
    redirect(`/org/login?err=${encodeURIComponent(e.message)}`);
  }
  redirect(target);
}

/** Emails a password-reset link (Supabase Auth). Says the same whether or not the email has an account. */
export async function forgotPasswordAction(fd: FormData) {
  const email = str(fd, "email").trim().toLowerCase();
  if (isOrgAuthConfigured() && /^\S+@\S+\.\S+$/.test(email)) {
    await orgSupabase().auth.resetPasswordForEmail(email);
  }
  redirect(`/org/forgot?sent=1&email=${encodeURIComponent(email)}`);
}

export async function updateProfileAction(fd: FormData) {
  await run("profile", "/org/profile", async (ctx) => {
    const input: Record<string, string> = { action: "save_profile" };
    for (const k of ["name", "kind", "about", "website", "contact_name", "contact_role", "contact_email", "contact_phone", "area", "wards", "timezone"]) input[k] = str(fd, k);
    await callFunction("org-workspace", input, { accessToken: ctx.accessToken });
    return "Profile saved.";
  });
}

export async function logoutAction() {
  if (isOrgAuthConfigured()) await orgSupabase().auth.signOut();
  redirect("/org/login");
}

// ── Programmes ───────────────────────────────────────────────

function programmeInput(fd: FormData): svc.ProgrammeInput {
  return {
    name: str(fd, "name"), code: str(fd, "code"), description: str(fd, "description"), description_sw: str(fd, "description_sw"),
    places: str(fd, "places"), opens_at: str(fd, "opens_at"), closes_at: str(fd, "closes_at"),
    minAge: str(fd, "minAge"), maxAge: str(fd, "maxAge"), gender: str(fd, "gender"), wards: str(fd, "wards"),
    standard: fd.getAll("standard").map(String), extra: str(fd, "extra"), documents: str(fd, "documents"),
  };
}

export async function createProgrammeAction(fd: FormData) {
  await run("setup", "/org/programmes/new", async (ctx) => {
    const p = await svc.createProgramme(ctx, programmeInput(fd));
    return { to: `/org/programmes/${p.id}`, msg: "Programme created. Open it when you're ready to sign people up." };
  });
}

export async function updateProgrammeAction(fd: FormData) {
  const id = str(fd, "id");
  await run("setup", `/org/programmes/${id}/setup`, async (ctx) => {
    await svc.updateProgramme(ctx, id, programmeInput(fd));
    return "Saved.";
  });
}

export async function setProgrammeStatusAction(fd: FormData) {
  const id = str(fd, "id");
  await run("setup", `/org/programmes/${id}`, async (ctx) => {
    await svc.setProgrammeStatus(ctx, id, str(fd, "status"));
    return "Status updated.";
  });
}

export async function closeProgrammeAction(fd: FormData) {
  const id = str(fd, "id");
  await run("setup", `/org/programmes/${id}/setup`, async (ctx) => {
    const r = await svc.closeProgramme(ctx, id, fd.getAll("completed").map(String));
    return { to: `/org/programmes/${id}/report`, msg: `Programme closed: ${r.completed} completed, ${r.notCompleted} did not. Closing messages are on their way.` };
  });
}

// ── People ───────────────────────────────────────────────────

export async function signUpAction(fd: FormData) {
  const id = str(fd, "programmeId");
  await run("signUp", `/org/programmes/${id}/people`, async (ctx) => {
    const r = await svc.signUpPerson(ctx, id, { name: str(fd, "name"), phone: str(fd, "phone"), ward: str(fd, "ward"), language: str(fd, "language") });
    return r.status === "added" ? "Signed up. Faida will send them a message naming your organisation and asking them to reply YES." : "That person is already in this programme.";
  });
}

export async function importAction(fd: FormData) {
  const id = str(fd, "programmeId");
  await run("signUp", `/org/programmes/${id}/people`, async (ctx) => {
    const file = fd.get("file");
    const text = file && typeof file !== "string" && file.size ? await file.text() : str(fd, "csv");
    const r = await svc.importPeople(ctx, id, text);
    const skipped = r.skipped.slice(0, 5).map((s) => `line ${s.line}: ${s.reason}`).join("; ");
    return `${r.added} signed up, ${r.already} already in the programme, ${r.skipped.length} skipped${skipped ? ` (${skipped}${r.skipped.length > 5 ? "; …" : ""})` : ""}.`;
  });
}

export async function decideAction(fd: FormData) {
  const pid = str(fd, "participationId"), id = str(fd, "programmeId");
  await run("decide", `/org/programmes/${id}/people/${pid}`, async (ctx) => {
    const decision = str(fd, "decision") === "selected" ? "selected" : "not_selected";
    await svc.decide(ctx, pid, decision, str(fd, "reason"));
    return decision === "selected" ? "Selected. They'll be asked to take their place." : "Recorded. They'll be told, and can ask for the reason.";
  });
}

export async function requestInfoAction(fd: FormData) {
  const pid = str(fd, "participationId"), id = str(fd, "programmeId");
  await run("decide", `/org/programmes/${id}/people/${pid}`, async (ctx) => {
    await svc.requestInfo(ctx, pid, str(fd, "request"));
    return "Request sent. Their reply will appear in the case.";
  });
}

// ── Sessions ─────────────────────────────────────────────────

export async function createSessionAction(fd: FormData) {
  const id = str(fd, "programmeId");
  await run("setup", `/org/programmes/${id}/sessions`, async (ctx) => {
    await svc.createSession(ctx, id, { title: str(fd, "title"), date: str(fd, "date"), time: str(fd, "time"), place: str(fd, "place"), bring: str(fd, "bring") });
    return "Session added. Faida reminds everyone who has taken their place the day before.";
  });
}

export async function markAttendanceAction(fd: FormData) {
  const sid = str(fd, "sessionId"), id = str(fd, "programmeId");
  await run("attendance", `/org/programmes/${id}/sessions/${sid}`, async (ctx) => {
    const status = str(fd, "status") as "present" | "absent" | "excused";
    await svc.markAttendance(ctx, sid, str(fd, "participationId"), status);
    return status === "absent" ? "Marked absent. A case is open and Faida is checking in with them." : "Marked.";
  });
}

export async function markHeldAction(fd: FormData) {
  const sid = str(fd, "sessionId"), id = str(fd, "programmeId");
  await run("attendance", `/org/programmes/${id}/sessions/${sid}`, async (ctx) => {
    const n = await svc.markSessionHeld(ctx, sid, fd.get("askFeedback") === "on");
    return n ? `Session marked as held. ${n} participant${n === 1 ? "" : "s"} will be asked how it went.` : "Session marked as held.";
  });
}

// ── Engagement: information, announcements, polls and surveys ──

const infoInput = (fd: FormData): eng.InfoInput => ({
  title: str(fd, "title"), body: str(fd, "body"), body_sw: str(fd, "body_sw"), scope: str(fd, "scope"), status: str(fd, "status"),
});

export async function saveInfoAction(fd: FormData) {
  const id = str(fd, "programmeId"), iid = str(fd, "infoId");
  const back = iid ? `/org/programmes/${id}/engage/info/${iid}` : `/org/programmes/${id}/engage`;
  await run("engage", back, async (ctx) => {
    const row = iid ? await eng.updateInfo(ctx, iid, id, infoInput(fd)) : await eng.createInfo(ctx, id, infoInput(fd));
    const sendNow = fd.get("announce") === "on" && str(fd, "status") !== "draft";
    if (sendNow && !iid) {
      const n = await eng.announceInfo(ctx, row.id);
      return { to: `/org/programmes/${id}/engage`, msg: `Saved, and sent to ${n} ${n === 1 ? "person" : "people"}. Faida answers their questions from it.` };
    }
    return { to: `/org/programmes/${id}/engage`, msg: "Saved. Faida answers people's questions from it." };
  });
}

export async function announceInfoAction(fd: FormData) {
  const id = str(fd, "programmeId"), iid = str(fd, "infoId");
  await run("engage", `/org/programmes/${id}/engage/info/${iid}`, async (ctx) => {
    const n = await eng.announceInfo(ctx, iid);
    return `Sent to ${n} ${n === 1 ? "person" : "people"}. They can reply with questions.`;
  });
}

export async function deleteInfoAction(fd: FormData) {
  const id = str(fd, "programmeId"), iid = str(fd, "infoId");
  await run("engage", `/org/programmes/${id}/engage/info/${iid}`, async (ctx) => {
    await eng.deleteInfo(ctx, iid);
    return { to: `/org/programmes/${id}/engage`, msg: "Deleted. Faida no longer answers from it." };
  });
}

const surveyInput = (fd: FormData): eng.SurveyInput => ({
  kind: str(fd, "kind"), title: str(fd, "title"), intro: str(fd, "intro"), intro_sw: str(fd, "intro_sw"),
  questions: str(fd, "questions"), audience: str(fd, "audience"), anonymous: fd.get("anonymous") === "on", closes_at: str(fd, "closes_at"),
});

export async function saveSurveyAction(fd: FormData) {
  const id = str(fd, "programmeId"), sid = str(fd, "surveyId");
  await run("engage", sid ? `/org/programmes/${id}/engage/surveys/${sid}` : `/org/programmes/${id}/engage`, async (ctx) => {
    if (sid) {
      await eng.updateSurvey(ctx, sid, surveyInput(fd));
      return { to: `/org/programmes/${id}/engage/surveys/${sid}`, msg: "Saved." };
    }
    const s = await eng.createSurvey(ctx, id, surveyInput(fd));
    return { to: `/org/programmes/${id}/engage/surveys/${s.id}`, msg: "Draft saved. Check it, then send it." };
  });
}

export async function sendSurveyAction(fd: FormData) {
  const id = str(fd, "programmeId"), sid = str(fd, "surveyId");
  await run("engage", `/org/programmes/${id}/engage/surveys/${sid}`, async (ctx) => {
    const n = await eng.sendSurvey(ctx, sid);
    return `Sent to ${n} ${n === 1 ? "person" : "people"}. Answers appear here as they come in.`;
  });
}

export async function closeSurveyAction(fd: FormData) {
  const id = str(fd, "programmeId"), sid = str(fd, "surveyId");
  await run("engage", `/org/programmes/${id}/engage/surveys/${sid}`, async (ctx) => {
    await eng.closeSurvey(ctx, sid);
    return "Closed. Nobody new can answer.";
  });
}

export async function deleteSurveyAction(fd: FormData) {
  const id = str(fd, "programmeId"), sid = str(fd, "surveyId");
  await run("engage", `/org/programmes/${id}/engage/surveys/${sid}`, async (ctx) => {
    await eng.deleteSurvey(ctx, sid);
    return { to: `/org/programmes/${id}/engage`, msg: "Draft deleted." };
  });
}

// ── Cases ────────────────────────────────────────────────────

export async function caseReplyAction(fd: FormData) {
  const cid = str(fd, "caseId"), id = str(fd, "programmeId");
  await run("cases", `/org/programmes/${id}/cases/${cid}`, async (ctx) => {
    await svc.replyToCase(ctx, cid, str(fd, "text"));
    return "Reply sent on WhatsApp.";
  });
}

export async function caseResolveAction(fd: FormData) {
  const cid = str(fd, "caseId"), id = str(fd, "programmeId");
  await run("cases", `/org/programmes/${id}/cases/${cid}`, async (ctx) => {
    await svc.resolveCase(ctx, cid, str(fd, "outcome"));
    return "Marked resolved. They'll be asked whether it fixed the problem.";
  });
}

export async function caseUpdateAction(fd: FormData) {
  const cid = str(fd, "caseId"), id = str(fd, "programmeId");
  await run("cases", `/org/programmes/${id}/cases/${cid}`, async (ctx) => {
    await svc.updateCase(ctx, cid, {
      assignee_id: fd.has("assignee_id") ? str(fd, "assignee_id") || null : undefined,
      type: str(fd, "type") || undefined,
      status: str(fd, "status") || undefined,
    });
    return str(fd, "type") === "safeguarding" ? "Marked as safeguarding. Only staff allowed to handle safeguarding can see it now." : "Case updated.";
  });
}

// ── Members ──────────────────────────────────────────────────

export type MemberFormState = { error?: string; email?: string };

export async function addMemberAction(_prev: MemberFormState, fd: FormData): Promise<MemberFormState> {
  const ctx = await requireOrgContext("members");
  try {
    const r = await callFunction<{ email: string }>("org-workspace", {
      action: "invite_member", name: str(fd, "name"), email: str(fd, "email"), role: str(fd, "role"), safeguarding: fd.get("safeguarding") === "on",
    }, { accessToken: ctx.accessToken });
    revalidatePath("/org/members");
    return { email: r.email };
  } catch (e) {
    if (e instanceof svc.PilotError) return { error: e.message };
    throw e;
  }
}

export async function resendMemberInviteAction(fd: FormData) {
  await run("members", "/org/members", async (ctx) => {
    const r = await callFunction<{ email: string }>("org-workspace", { action: "resend_member_invite", member_id: str(fd, "memberId") }, { accessToken: ctx.accessToken });
    return `A new invite is on its way to ${r.email}.`;
  });
}

export async function updateMemberAction(fd: FormData) {
  await run("members", "/org/members", async (ctx) => {
    const v = str(fd, "value") === "true";
    const field = str(fd, "field");
    await svc.updateMember(ctx, str(fd, "memberId"), field === "active" ? { active: v } : field === "safeguarding" ? { safeguarding: v } : { role: str(fd, "value") });
    return "Updated.";
  });
}
