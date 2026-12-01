import { NextRequest, NextResponse } from "next/server";
import { getOrgContext } from "@/lib/pilot/orgAuth";
import { can } from "@/lib/pilot/roles";
import { getPilotStore } from "@/lib/pilot/store";

export const dynamic = "force-dynamic";

/** Serves a document photo only if it belongs to an application in the member's organisation. */
export async function GET(req: NextRequest) {
  const ctx = await getOrgContext();
  const store = getPilotStore();
  if (!ctx || !store || !can(ctx.member.role, "people")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const participationId = req.nextUrl.searchParams.get("participation") || "";
  const ref = req.nextUrl.searchParams.get("ref") || "";
  const p = await store.get("participations", participationId);
  if (!p || p.org_id !== ctx.org.id) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [app] = await store.list("programme_applications", { participation_id: p.id }, { limit: 1 });
  if (!app || !(app.documents || []).some((d: { ref: string }) => d.ref === ref)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const doc = await store.readDocument(ref);
  if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new NextResponse(new Uint8Array(doc.buffer), {
    headers: { "Content-Type": doc.mimetype, "Cache-Control": "private, no-store", "Content-Disposition": "inline" },
  });
}
