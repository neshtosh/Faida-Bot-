import { NextResponse } from "next/server";
import { getOrgContext } from "@/lib/pilot/orgAuth";
import { can } from "@/lib/pilot/roles";
import { PilotError, programmeReport, reportToCsv } from "@/lib/pilot/service";

export const dynamic = "force-dynamic";

/** The programme report as CSV for funders: totals only, small counts suppressed. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const ctx = await getOrgContext();
  if (!ctx || !can(ctx.member.role, "report")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const r = await programmeReport(ctx, params.id);
    const name = r.programme.name.replace(/[^\w-]+/g, "-").toLowerCase();
    return new NextResponse(reportToCsv(r), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}-report.csv"` },
    });
  } catch (e) {
    if (e instanceof PilotError) return NextResponse.json({ error: e.message }, { status: 404 });
    throw e;
  }
}
