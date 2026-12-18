import { NextResponse } from "next/server";
import { getOrgContext } from "@/lib/pilot/orgAuth";
import { can } from "@/lib/pilot/roles";
import { PilotError } from "@/lib/pilot/service";
import { surveyResults, surveyToCsv } from "@/lib/pilot/engagement";

export const dynamic = "force-dynamic";

/** A survey's answers as CSV. Anonymous surveys: no names, rows shuffled, nothing until enough people answered. */
export async function GET(_req: Request, { params }: { params: { sid: string } }) {
  const ctx = await getOrgContext();
  if (!ctx || !(can(ctx.member.role, "engage") || can(ctx.member.role, "report"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const r = await surveyResults(ctx, params.sid);
    const name = r.survey.title.replace(/[^\w-]+/g, "-").toLowerCase();
    return new NextResponse(surveyToCsv(r), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}-answers.csv"` },
    });
  } catch (e) {
    if (e instanceof PilotError) return NextResponse.json({ error: e.message }, { status: 404 });
    throw e;
  }
}
