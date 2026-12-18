import { setPasswordAction } from "../../actions";
import { isOrgAuthConfigured, orgSupabase } from "@/lib/pilot/orgSupabase";

export const dynamic = "force-dynamic";
// Invite and reset links hold a one-time token: keep it out of Referer headers
export const metadata = { title: "Choose your password · Faida for organisations", referrer: "no-referrer" };

const MIN_PASSWORD = 10;

type Params = { type?: string; token_hash?: string; email?: string; err?: string; expired?: string };

export default async function SetPasswordPage({ searchParams }: { searchParams: Params }) {
  const type = searchParams.type === "recovery" ? "recovery" : "invite";
  const tokenHash = String(searchParams.token_hash || "");
  const email = String(searchParams.email || "").slice(0, 200);
  const signedIn = !tokenHash && isOrgAuthConfigured() ? !!(await orgSupabase().auth.getUser()).data.user : false;
  const canSet = !!tokenHash || signedIn;
  const title = type === "invite" ? "Choose your password" : "Choose a new password";

  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="card w-full max-w-sm p-6 space-y-5">
        <div className="flex items-center gap-2 text-brand-700 font-bold text-lg">
          <span aria-hidden>🌿</span> Faida for organisations
        </div>
        {searchParams.expired || !canSet ? (
          <div className="space-y-4">
            <p role="alert" className="rounded-md bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">
              {type === "invite"
                ? "This invite link has expired or has already been used. If you've already chosen a password, sign in. Otherwise, write to onboard@faidahelp.co.ke and we'll send a new one."
                : "This link has expired or has already been used. Ask for a new one."}
            </p>
            <div className="flex flex-wrap gap-2">
              <a className="btn-secondary inline-block" href={`/org/login${email ? `?email=${encodeURIComponent(email)}` : ""}`}>Go to sign in</a>
              {type === "recovery" ? <a className="btn-secondary inline-block" href={`/org/forgot${email ? `?email=${encodeURIComponent(email)}` : ""}`}>Get a new link</a> : null}
            </div>
          </div>
        ) : (
          <>
            <div>
              <h1 className="text-xl font-bold text-slate-900">{title}</h1>
              <p className="mt-1 text-sm text-slate-600">
                {type === "invite"
                  ? "Then you're signed in to your workspace. Next time, sign in with your email and this password."
                  : "Then you're signed in. Use it next time you sign in."}
              </p>
            </div>
            {searchParams.err ? <p role="alert" className="rounded-md bg-red-50 border border-red-200 p-3 text-sm text-red-800">{searchParams.err}</p> : null}
            <form action={setPasswordAction} className="space-y-4">
              <input type="hidden" name="type" value={type} />
              <input type="hidden" name="token_hash" value={tokenHash} />
              <input type="hidden" name="email" value={email} />
              {email ? (
                <label className="block">
                  <span className="label">Email</span>
                  <input className="input bg-slate-100" type="email" autoComplete="username" value={email} readOnly />
                </label>
              ) : null}
              <label className="block">
                <span className="label">New password</span>
                <input className="input" type="password" name="password" autoComplete="new-password" minLength={MIN_PASSWORD} required />
                <span className="mt-1 block text-xs text-slate-500">At least {MIN_PASSWORD} characters.</span>
              </label>
              <label className="block">
                <span className="label">Type it again</span>
                <input className="input" type="password" name="confirm" autoComplete="new-password" minLength={MIN_PASSWORD} required />
              </label>
              <button className="btn-primary w-full" type="submit">{type === "invite" ? "Set password and sign in" : "Save new password"}</button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
