import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { getProgramme } from "@/lib/pilot/service";
import { can } from "@/lib/pilot/roles";
import { PROGRAMME_STATUS } from "@/lib/pilot/format";
import { Badge } from "@/components/org/ui";
import { ProgrammeTabs } from "@/components/org/ProgrammeTabs";

export default async function ProgrammeLayout({ children, params }: { children: React.ReactNode; params: { id: string } }) {
  const ctx = await requireOrgContext();
  const programme = await getProgramme(ctx, params.id);
  const role = ctx.member.role;
  const tabs = [
    { href: "", label: "Overview" },
    can(role, "people") && { href: "/people", label: "People" },
    can(role, "decide") && { href: "/applications", label: "Applications" },
    can(role, "attendance") && { href: "/sessions", label: "Sessions" },
    can(role, "cases") && { href: "/cases", label: "Cases" },
    (can(role, "engage") || can(role, "report")) && { href: "/engage", label: "Engage" },
    can(role, "report") && { href: "/report", label: "Report" },
    can(role, "setup") && { href: "/setup", label: "Setup" },
  ].filter(Boolean) as { href: string; label: string }[];
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-slate-900">{programme.name}</h1>
          <Badge tone={programme.status === "closed" ? "slate" : "green"}>{PROGRAMME_STATUS[programme.status]}</Badge>
        </div>
        <ProgrammeTabs base={`/org/programmes/${programme.id}`} tabs={tabs} />
      </div>
      {children}
    </div>
  );
}
