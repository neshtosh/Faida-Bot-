import Link from "next/link";
import { logoutAction } from "../actions";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { can, ROLE_LABELS, type OrgRole } from "@/lib/pilot/roles";

export const dynamic = "force-dynamic";
export const metadata = { title: "Faida for organisations" };

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const { member, org } = await requireOrgContext();
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-10 bg-white border-b border-slate-200 shadow-soft">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-4 min-w-0">
            <Link href="/org" className="flex items-center gap-2 font-bold text-brand-700 shrink-0">
              <span aria-hidden>🌿</span>
              <span className="hidden sm:inline">Faida</span>
            </Link>
            <span className="truncate text-sm font-semibold text-slate-800">{org.name}</span>
            <nav className="flex items-center gap-3 text-sm">
              <Link href="/org" className="text-slate-600 hover:text-slate-900">Programmes</Link>
              <Link href="/org/profile" className="text-slate-600 hover:text-slate-900">Profile</Link>
              {can(member.role, "members") ? <Link href="/org/members" className="text-slate-600 hover:text-slate-900">Team</Link> : null}
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden md:inline text-slate-600">
              {member.name} · {ROLE_LABELS[member.role as OrgRole]}
            </span>
            <form action={logoutAction}>
              <button className="btn-secondary px-3 py-1.5 whitespace-nowrap" type="submit">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="max-w-6xl mx-auto px-4 py-6 space-y-6">{children}</main>
    </div>
  );
}
