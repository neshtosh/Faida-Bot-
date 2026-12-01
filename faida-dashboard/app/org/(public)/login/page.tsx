import { redirect } from "next/navigation";
import { loginAction } from "../../actions";
import { getOrgContext } from "@/lib/pilot/orgAuth";
import { isOrgAuthConfigured } from "@/lib/pilot/orgSession";
import { getPilotStore } from "@/lib/pilot/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in · Faida for organisations" };

export default async function OrgLoginPage({ searchParams }: { searchParams: { err?: string } }) {
  if (await getOrgContext()) redirect("/org");
  const ready = isOrgAuthConfigured() && !!getPilotStore();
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
            Sign-in isn&apos;t set up on this server yet. It needs ADMIN_SESSION_SECRET (or ORG_SESSION_SECRET) and the pilot database.
          </p>
        ) : null}
        {searchParams.err ? <p role="alert" className="rounded-md bg-red-50 border border-red-200 p-3 text-sm text-red-800">{searchParams.err}</p> : null}
        <form action={loginAction} className="space-y-4">
          <label className="block">
            <span className="label">Email</span>
            <input className="input" type="email" name="email" autoComplete="username" required />
          </label>
          <label className="block">
            <span className="label">Password</span>
            <input className="input" type="password" name="password" autoComplete="current-password" required />
          </label>
          <button className="btn-primary w-full" type="submit">Sign in</button>
        </form>
        <p className="text-xs text-slate-500">Accounts are created by your organisation&apos;s admin. Faida staff create the first one.</p>
      </div>
    </main>
  );
}
