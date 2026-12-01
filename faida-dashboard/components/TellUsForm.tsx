"use client";

import { useEffect, useRef } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { submitEnquiryAction, type TellUsState } from "@/app/tell-us/actions";
import { APPLY_CHANNELS, ORG_KINDS, PROGRAMME_TYPES, WANTS } from "@/lib/pilot/kinds";

const field = "block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1637e8] focus:border-[#1637e8]";
const lab = "block text-sm font-semibold text-slate-800 mb-1";
const hint = "block text-xs text-slate-500 mt-1";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="w-full sm:w-auto rounded-xl bg-[#1637e8] px-6 py-3.5 text-base font-bold text-white shadow hover:bg-[#0f27b0] disabled:opacity-60">
      {pending ? "Sending…" : "Send to Faida"}
    </button>
  );
}

function Group({ n, title, intro, children }: { n: number; title: string; intro?: string; children: React.ReactNode }) {
  return (
    <fieldset className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm space-y-4">
      <legend className="sr-only">{title}</legend>
      <div>
        <div className="flex items-center gap-3">
          <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full bg-[#ffc629] text-sm font-bold text-slate-900">{n}</span>
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
        </div>
        {intro ? <p className="mt-1 text-sm text-slate-600">{intro}</p> : null}
      </div>
      {children}
    </fieldset>
  );
}

export function TellUsForm({ startedAt }: { startedAt: number }) {
  const [state, action] = useFormState<TellUsState, FormData>(submitEnquiryAction, { attempt: 0 });
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.error) errorRef.current?.focus();
    if (state.ok) window.scrollTo({ top: 0 });
  }, [state]);

  if (state.ok) {
    return (
      <div role="status" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-3">
        <h2 className="text-2xl font-bold text-slate-900">Thank you{state.name ? `, ${state.name}` : ""}.</h2>
        <p className="text-slate-700">We&apos;ve got the details of your programme. Someone from Faida will contact you by email or phone to talk it through and set up your workspace.</p>
        <p className="text-slate-700">Once it&apos;s set up, you&apos;ll sign in, check the programme we&apos;ve drafted from your answers, and start signing people up.</p>
        <a href="/" className="inline-block font-semibold text-[#1637e8] underline">Back to Faida for organisations</a>
      </div>
    );
  }

  const v = state.values || {};
  const val = (k: string) => (Array.isArray(v[k]) ? (v[k] as string[])[0] : (v[k] as string)) || "";
  const has = (k: string, x: string) => (Array.isArray(v[k]) ? (v[k] as string[]) : v[k] ? [v[k] as string] : []).includes(x);

  return (
    // key: after an error the form remounts with what was typed
    <form key={state.attempt} action={action} className="space-y-5" noValidate>
      <input type="hidden" name="started_at" value={startedAt} />
      <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden">
        <label>Website <input tabIndex={-1} autoComplete="off" name="website" defaultValue="" /></label>
      </div>

      {state.error ? (
        <p ref={errorRef} tabIndex={-1} role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-800">{state.error}</p>
      ) : null}

      <Group n={1} title="Your organisation">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="sm:col-span-2"><span className={lab}>Organisation name</span><input className={field} name="organisation_name" required defaultValue={val("organisation_name")} autoComplete="organization" /></label>
          <label className="sm:col-span-2">
            <span className={lab}>What kind of organisation is it?</span>
            <select className={field} name="organisation_kind" defaultValue={val("organisation_kind") || "ngo"}>
              {ORG_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label><span className={lab}>Your name</span><input className={field} name="contact_name" required defaultValue={val("contact_name")} autoComplete="name" /></label>
          <label><span className={lab}>Your role (optional)</span><input className={field} name="contact_role" defaultValue={val("contact_role")} placeholder="Programme manager" autoComplete="organization-title" /></label>
          <label><span className={lab}>Email</span><input className={field} type="email" name="contact_email" required defaultValue={val("contact_email")} autoComplete="email" /><span className={hint}>We&apos;ll set up your sign-in with this email.</span></label>
          <label><span className={lab}>Phone (optional)</span><input className={field} type="tel" name="contact_phone" defaultValue={val("contact_phone")} placeholder="0712 345 678" autoComplete="tel" /></label>
        </div>
      </Group>

      <Group n={2} title="The programme">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="sm:col-span-2"><span className={lab}>Programme name</span><input className={field} name="programme_name" required defaultValue={val("programme_name")} placeholder="Youth Tailoring Course" /></label>
          <label className="sm:col-span-2">
            <span className={lab}>What does it offer?</span>
            <select className={field} name="programme_type" defaultValue={val("programme_type") || "training"}>
              {PROGRAMME_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label className="sm:col-span-2"><span className={lab}>Describe it in a few sentences</span><textarea className={field} name="description" rows={3} required defaultValue={val("description")} placeholder="A 10-week tailoring course for young people in Kolwa, with a starter kit at the end." /><span className={hint}>Write it the way you&apos;d explain it to someone it&apos;s for. Faida uses it in messages.</span></label>
          <label><span className={lab}>How many places? (optional)</span><input className={field} type="number" min={1} name="places" defaultValue={val("places")} /></label>
          <label>
            <span className={lab}>Where is it running?</span>
            <select className={field} name="stage" defaultValue={val("stage") || "planned"}>
              <option value="running">It&apos;s running already</option>
              <option value="planned">It&apos;s planned, with dates</option>
              <option value="idea">It&apos;s still being designed</option>
            </select>
          </label>
          <label><span className={lab}>Applications open (optional)</span><input className={field} type="date" name="opens_at" defaultValue={val("opens_at")} /></label>
          <label><span className={lab}>Applications close (optional)</span><input className={field} type="date" name="closes_at" defaultValue={val("closes_at")} /></label>
        </div>
      </Group>

      <Group n={3} title="Who it's for" intro="Faida checks every application against these rules. Your team still makes every decision.">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="sm:col-span-2"><span className={lab}>County or area</span><input className={field} name="area" defaultValue={val("area")} placeholder="Kisumu County" /></label>
          <label className="sm:col-span-2"><span className={lab}>Wards (optional, separate with commas)</span><input className={field} name="wards" defaultValue={val("wards")} placeholder="Kolwa East, Kolwa Central" /><span className={hint}>Leave empty if anyone in the area can apply.</span></label>
          <div className="grid grid-cols-2 gap-3">
            <label><span className={lab}>Minimum age</span><input className={field} type="number" min={0} name="min_age" defaultValue={val("min_age")} /></label>
            <label><span className={lab}>Maximum age</span><input className={field} type="number" min={0} name="max_age" defaultValue={val("max_age")} /></label>
          </div>
          <label>
            <span className={lab}>Gender</span>
            <select className={field} name="gender" defaultValue={val("gender") || "any"}>
              <option value="any">Anyone</option>
              <option value="female">Women only</option>
              <option value="male">Men only</option>
            </select>
          </label>
          <label className="sm:col-span-2"><span className={lab}>Anything else people must meet? (optional)</span><textarea className={field} name="other_conditions" rows={2} defaultValue={val("other_conditions")} placeholder="Must not be in school. Must have a business." /></label>
          <label className="sm:col-span-2"><span className={lab}>Documents people must show (optional, one per line)</span><textarea className={field} name="documents" rows={3} defaultValue={val("documents")} placeholder={"A photo of your ID\nA letter from your chief"} /><span className={hint}>Faida asks for a photo of each one in the chat.</span></label>
        </div>
      </Group>

      <Group n={4} title="How people take part today">
        <fieldset>
          <legend className={lab}>How do people apply now? Tick all that apply.</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {APPLY_CHANNELS.map(([k, l]) => (
              <label key={k} className="flex items-center gap-2 text-base text-slate-800"><input type="checkbox" name="apply_today" value={k} defaultChecked={has("apply_today", k)} className="h-5 w-5" /> {l}</label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset>
            <legend className={lab}>Do you already have a list of the people it&apos;s for?</legend>
            <div className="flex gap-4">
              {["yes", "no"].map((x) => <label key={x} className="flex items-center gap-2 text-base"><input type="radio" name="has_list" value={x} defaultChecked={val("has_list") === x} className="h-5 w-5" /> {x === "yes" ? "Yes" : "No"}</label>)}
            </div>
            <span className={hint}>Members, beneficiaries or residents you can sign up. Faida asks each person to confirm first.</span>
          </fieldset>
          <label><span className={lab}>Roughly how many people? (optional)</span><input className={field} type="number" min={1} name="list_size" defaultValue={val("list_size")} /></label>
          <fieldset className="sm:col-span-2">
            <legend className={lab}>Does the programme have sessions people must attend?</legend>
            <div className="flex gap-4">
              {["yes", "no"].map((x) => <label key={x} className="flex items-center gap-2 text-base"><input type="radio" name="has_sessions" value={x} defaultChecked={val("has_sessions") === x} className="h-5 w-5" /> {x === "yes" ? "Yes" : "No"}</label>)}
            </div>
          </fieldset>
        </div>
      </Group>

      <Group n={5} title="What would you like Faida to do?">
        <div className="grid gap-2">
          {WANTS.map(([k, l]) => (
            <label key={k} className="flex items-center gap-2 text-base text-slate-800"><input type="checkbox" name="wants" value={k} defaultChecked={state.values ? has("wants", k) : true} className="h-5 w-5" /> {l}</label>
          ))}
        </div>
        <label className="block"><span className={lab}>Anything else we should know? (optional)</span><textarea className={field} name="anything_else" rows={3} defaultValue={val("anything_else")} /></label>
      </Group>

      <div className="space-y-4">
        <label className="flex items-start gap-3 text-sm text-slate-700">
          <input type="checkbox" name="consent" value="yes" defaultChecked={val("consent") === "yes"} className="mt-0.5 h-5 w-5" required />
          <span>Faida may contact me about this programme. Faida uses these details only to set up and run the programme with you.</span>
        </label>
        <Submit />
      </div>
    </form>
  );
}
