import Link from "next/link";
import { requireOrgContext } from "@/lib/pilot/orgAuth";
import { getInfo } from "@/lib/pilot/engagement";
import { fmtDateTime } from "@/lib/pilot/format";
import { orgTimeZone } from "@/lib/pilot/time";
import { announceInfoAction, deleteInfoAction, saveInfoAction } from "../../../../../../actions";
import { Flash, Section } from "@/components/org/ui";

export default async function InfoPage({ params, searchParams }: { params: { id: string; iid: string }; searchParams: { msg?: string; err?: string } }) {
  const ctx = await requireOrgContext("engage");
  const row = await getInfo(ctx, params.iid);
  const tz = orgTimeZone(ctx.org);
  return (
    <div className="max-w-2xl space-y-4">
      <Link href={`/org/programmes/${params.id}/engage`} className="text-sm text-slate-500 hover:underline">← Engage</Link>
      <Flash searchParams={searchParams} />
      <Section title="Edit information">
        <form action={saveInfoAction} className="space-y-3">
          <input type="hidden" name="programmeId" value={params.id} />
          <input type="hidden" name="infoId" value={row.id} />
          <label className="block"><span className="label">Title</span><input className="input" name="title" required defaultValue={row.title} /></label>
          <label className="block"><span className="label">The information</span><textarea className="input min-h-32" name="body" required defaultValue={row.body} /></label>
          <label className="block"><span className="label">In Kiswahili (optional)</span><textarea className="input min-h-20" name="body_sw" defaultValue={row.body_sw} /></label>
          <fieldset className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" name="scope" value="programme" defaultChecked={!!row.programme_id} /> For this programme</label>
            <label className="flex items-center gap-2"><input type="radio" name="scope" value="everyone" defaultChecked={!row.programme_id} /> For everyone in your organisation</label>
          </fieldset>
          <fieldset className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input type="radio" name="status" value="published" defaultChecked={row.status === "published"} /> Published: Faida answers from it</label>
            <label className="flex items-center gap-2"><input type="radio" name="status" value="draft" defaultChecked={row.status === "draft"} /> Draft</label>
          </fieldset>
          <button className="btn-primary" type="submit">Save changes</button>
        </form>
      </Section>
      <Section title="Send as an announcement">
        <p className="text-sm text-slate-600">
          Everyone it&apos;s for who has said YES gets it on WhatsApp, and can reply with questions. Long text is shortened in the message; Faida still answers from the full text.
          {row.announced_at ? ` Last sent ${fmtDateTime(row.announced_at, tz)}.` : ""}
        </p>
        <form action={announceInfoAction}>
          <input type="hidden" name="programmeId" value={params.id} />
          <input type="hidden" name="infoId" value={row.id} />
          <button className="btn-secondary" type="submit" disabled={row.status !== "published"}>Send it now</button>
        </form>
      </Section>
      <form action={deleteInfoAction}>
        <input type="hidden" name="programmeId" value={params.id} />
        <input type="hidden" name="infoId" value={row.id} />
        <button className="btn-danger" type="submit">Delete</button>
      </form>
    </div>
  );
}
