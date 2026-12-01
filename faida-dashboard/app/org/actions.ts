"use server";

/**
 * Server actions for the organisation workspace. Each checks the member's
 * role (requireOrgContext) and the service checks the organisation owns the
 * record. Expected problems (PilotError) come back as a message on the page.
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOrgContext, verifyPassword } from "@/lib/pilot/orgAuth";
import { ORG_COOKIE, ORG_SESSION_TTL_SECONDS, createOrgSessionToken, isOrgAuthConfigured } from "@/lib/pilot/orgSession";
import { getPilotStore } from "@/lib/pilot/store";
import * as svc from "@/lib/pilot/service";
import * as onboarding from "@/lib/pilot/onboarding";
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

// ── Sign in and out ──────────────────────────────────────────

export async function loginAction(fd: FormData) {
  const email = str(fd, "email").trim().toLowerCase();
  const password = str(fd, "password");
  const store = getPilotStore();
  if (!store || !isOrgAuthConfigured()) redirect(`/org/login?err=${encodeURIComponent("Sign-in isn't set up on this server yet.")}`);
  const back = (msg: string) => `/org/login?email=${encodeURIComponent(email)}&err=${encodeURIComponent(msg)}`;
  const [member] = await store.list("org_members", { email }, { limit: 1 });
  if (member && member.active && !member.password_hash) {
    redirect(back("You haven't set a password yet. Open the link in the invite email we sent you."));
  }
  if (!member || !member.active || !verifyPassword(password, member.password_hash)) {
    redirect(back("That email and password don't match an active account."));
  }
  const org = await store.get("organisations", member.org_id);
  if (!org || org.status === "suspended") {
    redirect(back("Your organisation's account is paused. Write to onboard@faidahelp.co.ke."));
  }
  await store.update("org_members", member.id, { last_login_at: new Date().toISOString() });
  cookies().set(ORG_COOKIE, await createOrgSessionToken(member.id, member.org_id, member.role), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: ORG_SESSION_TTL_SECONDS,
  });
  redirect("/org");
}

/** From the invite email: choose a password, then go straight in. */
export async function acceptInviteAction(fd: FormData) {
  const token = str(fd, "token");
  let member;
  try {
    member = await onboarding.acceptInvite(token, str(fd, "password"), str(fd, "confirm"));
  } catch (e) {
    if (!(e instanceof svc.PilotError)) throw e;
    redirect(`/org/invite/${encodeURIComponent(token)}?err=${encodeURIComponent(e.message)}`);
  }
  cookies().set(ORG_COOKIE, await createOrgSessionToken(member.id, member.org_id, member.role), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: ORG_SESSION_TTL_SECONDS,
  });
  redirect("/org/profile?welcome=1");
}

export async function updateProfileAction(fd: FormData) {
  await run("profile", "/org/profile", async (ctx) => {
    const input: Record<string, string> = {};
    for (const k of ["name", "kind", "about", "website", "contact_name", "contact_role", "contact_email", "contact_phone", "area", "wards"]) input[k] = str(fd, k);
    await onboarding.updateProfile(ctx.org.id, input);
    return "Profile saved.";
  });
}

export async function logoutAction() {
  cookies().delete(ORG_COOKIE);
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

export type MemberFormState = { error?: string; email?: string; tempPassword?: string };

export async function addMemberAction(_prev: MemberFormState, fd: FormData): Promise<MemberFormState> {
  const ctx = await requireOrgContext("members");
  try {
    const r = await svc.addMember(ctx, { name: str(fd, "name"), email: str(fd, "email"), role: str(fd, "role"), safeguarding: fd.get("safeguarding") === "on" });
    revalidatePath("/org/members");
    return r;
  } catch (e) {
    if (e instanceof svc.PilotError) return { error: e.message };
    throw e;
  }
}

export async function updateMemberAction(fd: FormData) {
  await run("members", "/org/members", async (ctx) => {
    const v = str(fd, "value") === "true";
    const field = str(fd, "field");
    await svc.updateMember(ctx, str(fd, "memberId"), field === "active" ? { active: v } : field === "safeguarding" ? { safeguarding: v } : { role: str(fd, "value") });
    return "Updated.";
  });
}
