import { forgotPasswordAction } from "../../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Forgot your password · Faida for organisations" };

export default function ForgotPage({ searchParams }: { searchParams: { email?: string; sent?: string } }) {
  const email = String(searchParams.email || "").slice(0, 200);
  return (
    <main className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="card w-full max-w-sm p-6 space-y-5">
        <div className="flex items-center gap-2 text-brand-700 font-bold text-lg">
          <span aria-hidden>🌿</span> Faida for organisations
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Forgot your password?</h1>
          <p className="mt-1 text-sm text-slate-600">We&apos;ll email you a link to choose a new one.</p>
        </div>
        {searchParams.sent ? (
          <p role="status" className="rounded-md border border-brand-200 bg-brand-50 p-3 text-sm text-brand-900">
            If <strong className="break-all">{email}</strong> has a Faida account, a link is on its way. It works for 1 hour. Check your spam folder if you can&apos;t find it.
          </p>
        ) : null}
        <form action={forgotPasswordAction} className="space-y-4">
          <label className="block">
            <span className="label">Email</span>
            <input className="input" type="email" name="email" autoComplete="username" defaultValue={email} required />
          </label>
          <button className="btn-primary w-full" type="submit">Email me a link</button>
        </form>
        <p className="text-sm"><a className="text-brand-700 hover:underline" href={`/org/login${email ? `?email=${encodeURIComponent(email)}` : ""}`}>Back to sign in</a></p>
      </div>
    </main>
  );
}
