import { redirect } from "next/navigation";
import { loginAction } from "../../actions";
import { getOrgContext } from "@/lib/pilot/orgAuth";
import { isOrgAuthConfigured } from "@/lib/pilot/orgSupabase";
import { getPilotStore } from "@/lib/pilot/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in · Faida for organisations" };

type Params = { err?: string; email?: string; invited?: string; existing?: string };

export default async function OrgLoginPage({ searchParams }: { searchParams: Params }) {
  if (await getOrgContext()) redirect("/org");
  const ready = isOrgAuthConfigured() && !!getPilotStore();
  const email = String(searchParams.email || "").slice(0, 200);
  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="card w-full max-w-sm p-6 space-y-5">
        <div>
          <div className="flex items-center gap-2 text-brand-700 font-bold text-lg">
            <span aria-hidden>🌿</span> Faida for organisations
          </div>
          <p className="mt-1 text-sm text-slate-600">Sign in to run your programme.</p>
        </div>
        {!ready ? (
          <p role="alert" className="rounded-md bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900">
            Sign-in isn&apos;t set up on this server yet. It needs Supabase: SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.
          </p>
        ) : null}
        {searchParams.invited && email ? (
          <div role="status" className="rounded-md border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 space-y-2">
            <p className="font-semibold">Thank you. We&apos;re setting up your organisation&apos;s workspace.</p>
            <p>We&apos;ll email an invite to <strong className="break-all">{email}</strong> within about 10 minutes. Open the link in it to choose your password and sign in.</p>
            <p className="text-brand-800">Can&apos;t find it? Check your spam folder, or write to <a className="underline" href="mailto:onboard@faidahelp.co.ke">onboard@faidahelp.co.ke</a>.</p>
          </div>
        ) : null}
        {searchParams.existing && email ? (
          <div role="status" className="rounded-md border border-brand-200 bg-brand-50 p-4 text-sm text-brand-900 space-y-2">
            <p className="font-semibold">Thank you. You already have a Faida account.</p>
            <p>Sign in to add this programme to your workspace. We&apos;ve kept your answers, and someone from Faida will be in touch.</p>
          </div>
        ) : null}
        {searchParams.err ? <p role="alert" className="rounded-md bg-red-50 border border-red-200 p-3 text-sm text-red-800">{searchParams.err}</p> : null}
        <form action={loginAction} className="space-y-4">
          <label className="block">
            <span className="label">Email</span>
            <input className="input" type="email" name="email" autoComplete="username" defaultValue={email} required />
          </label>
          <label className="block">
            <span className="label">Password</span>
            <input className="input" type="password" name="password" autoComplete="current-password" required />
          </label>
          <button className="btn-primary w-full" type="submit">Sign in</button>
        </form>
        <p className="text-sm"><a className="text-brand-700 hover:underline" href={`/org/forgot${email ? `?email=${encodeURIComponent(email)}` : ""}`}>Forgot your password?</a></p>
        <p className="text-xs text-slate-500">
          New organisation? <a className="underline" href="/tell-us">Tell us about your programme</a> and we&apos;ll email you an invite.
          Staff accounts are added by your organisation&apos;s admin.
        </p>
      </div>
    </main>
  );
}
