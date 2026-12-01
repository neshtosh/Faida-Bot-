import { acceptInviteAction } from "../../../actions";
import { checkInvite, MIN_PASSWORD } from "@/lib/pilot/onboarding";
import { getPilotStore } from "@/lib/pilot/store";
import { labelOf, ORG_KINDS } from "@/lib/pilot/kinds";

export const dynamic = "force-dynamic";
// The link holds a one-time token: keep it out of Referer headers
export const metadata = { title: "Set your password · Faida for organisations", referrer: "no-referrer" };

export default async function InvitePage({ params, searchParams }: { params: { token: string }; searchParams: { err?: string } }) {
  const token = decodeURIComponent(params.token || "");
  const check = getPilotStore() ? await checkInvite(token) : ({ ok: false, reason: "Sign-in isn't set up on this server yet." } as const);
  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="card w-full max-w-sm p-6 space-y-5">
        <div>
          <div className="flex items-center gap-2 text-brand-700 font-bold text-lg">
            <span aria-hidden>🌿</span> Faida for organisations
          </div>
          {check.ok ? (
            <p className="mt-1 text-sm text-slate-600">
              <strong className="text-slate-900">{check.org.name}</strong> · {labelOf(ORG_KINDS, check.org.kind)}
            </p>
          ) : null}
        </div>
        {check.ok ? (
          <>
            <div>
              <h1 className="text-xl font-bold text-slate-900">Choose your password</h1>
              <p className="mt-1 text-sm text-slate-600">Then you&apos;re signed in to your workspace. Next time, sign in with your email and this password.</p>
            </div>
            {searchParams.err ? <p role="alert" className="rounded-md bg-red-50 border border-red-200 p-3 text-sm text-red-800">{searchParams.err}</p> : null}
            <form action={acceptInviteAction} className="space-y-4">
              <input type="hidden" name="token" value={token} />
              <label className="block">
                <span className="label">Email</span>
                <input className="input bg-slate-100" type="email" name="email" autoComplete="username" value={check.member.email} readOnly />
              </label>
              <label className="block">
                <span className="label">New password</span>
                <input className="input" type="password" name="password" autoComplete="new-password" minLength={MIN_PASSWORD} required />
                <span className="mt-1 block text-xs text-slate-500">At least {MIN_PASSWORD} characters.</span>
              </label>
              <label className="block">
                <span className="label">Type it again</span>
                <input className="input" type="password" name="confirm" autoComplete="new-password" minLength={MIN_PASSWORD} required />
              </label>
              <button className="btn-primary w-full" type="submit">Set password and sign in</button>
            </form>
          </>
        ) : (
          <div className="space-y-4">
            <p role="alert" className="rounded-md bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">{check.reason}</p>
            <a className="btn-secondary inline-block" href={`/org/login${"email" in check && check.email ? `?email=${encodeURIComponent(check.email)}` : ""}`}>Go to sign in</a>
          </div>
        )}
      </div>
    </main>
  );
}
