import { TellUsForm } from "@/components/TellUsForm";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Tell us about your programme · Faida",
  description: "Tell Faida about your programme. We'll set it up so the people it's for hear about it, apply in a WhatsApp chat and are followed to the outcome.",
};

export default function TellUsPage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-[#ffc629]">
        <div className="mx-auto max-w-3xl px-4 pt-5 pb-8 sm:pb-10">
          <a href="/" className="inline-flex items-center gap-2 text-xl font-extrabold tracking-tight text-slate-900" aria-label="Faida for organisations">
            <svg viewBox="0 0 48 48" className="h-8 w-8" aria-hidden><path d="M9 7h30a4 4 0 014 4v20a4 4 0 01-4 4H23l-9 8v-8H9a4 4 0 01-4-4V11a4 4 0 014-4z" fill="#0e1020" /><path d="M15 21l6.5 6.5L33 16" fill="none" stroke="#ffc629" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
            Faida
          </a>
          <h1 className="mt-6 text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">Tell us about your programme</h1>
          <p className="mt-3 max-w-2xl text-base sm:text-lg text-slate-800">
            It takes about 5 minutes. We use your answers to set up your organisation&apos;s workspace and draft the programme in Faida:
            who qualifies, the documents people need, the places and the dates. Then we email you a link to sign in.
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-6 sm:py-8">
        <TellUsForm startedAt={Date.now()} />
        <p className="mt-8 text-sm text-slate-500">
          Looking for something for yourself? <a href="/people" className="font-semibold text-[#1637e8] underline">See what you qualify for</a>.
        </p>
      </main>
    </div>
  );
}
