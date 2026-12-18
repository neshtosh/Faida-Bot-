# Faida pilot spec: one programme, end to end

> **Status:** v0.2 · 1 December 2026 · built (see §14), not yet run with a partner
> **Why this exists:** the external product review's main point is that Faida
> now needs proof it works. That means one real programme, followed for one
> person from first message to outcome, in both the WhatsApp experience and an
> organisation's dashboard, on the same records. This spec defines that pilot.
> **Inputs:** [`PRODUCT.md`](PRODUCT.md), [`PRODUCT_UPDATED2.md`](PRODUCT_UPDATED2.md),
> [`OPPORTUNITY-MATRIX.md`](OPPORTUNITY-MATRIX.md), the landing pages and
> [`landing/BRIEF.md`](landing/BRIEF.md) §7 (claims that must be true at launch),
> the plain-language audit, and the code as it is today (`faida-export`,
> `faida-dashboard`, `faida-export/supabase/migrations`).
> **Marked items:** `[DECIDE]` needs a product decision. `[CONFIRM]` needs
> legal, partner or policy sign-off. `[ESTIMATE]` is a sizing guess, not a
> commitment.

---

## 1. The pilot in one paragraph

One partner organisation runs one real programme with a single cohort on Faida.
Its staff set the programme up in the dashboard and sign up the people they
already serve. Each person confirms with one WhatsApp reply, applies in the
chat, and is selected by the partner's own team. Faida then keeps each
participant on track through the sessions. Missed sessions and concerns become
cases that the team resolves. At the end, the partner sees a report built from
the same records each participant saw as receipts. Everything the pilot proves
can be checked by following any one person's timeline.

**Success is a single sentence the partner will sign:** *"We reached the people
we meant to, more of them finished, and we can show it."*

## 2. Which programme to pilot

| Option | Fit | Watch out for |
|---|---|---|
| **A. NGO or foundation skills-training cohort** (recommended) | Covers every stage: sign-up, application, selection, enrolment, attendance, cases, feedback, completion. It matches the site's examples (Otieno, the workbooks concern). There's no money to disburse. One partner decides | It needs a partner with a cohort starting at the right time |
| B. Ward or constituency bursary | It's the site's headline scene and has a high-stakes window. It proves reach | The journey ends at the award, so delivery and cases are thin. It has county governance and procurement, and January timing |
| C. Youth enterprise fund | High demand and a strong story | Disbursements, repayments and fraud risk come too early for a pilot |

**Recommendation:** A. A training cohort exercises the whole platform without
handling money or public procurement. B is the natural second pilot, timed for
the January bursary window, and reuses everything A builds. `[DECIDE]`

**Proposed shape** `[DECIDE with partner]`

| | |
|---|---|
| Participants | 100–300 signed up, one cohort |
| Area | 1–2 wards |
| Length | One programme cycle (about 10–12 weeks for a typical short course), plus 2 weeks of setup and 2 of close-out |
| Partner team | 1 programme manager, 2–4 field officers, 1 M&E person |
| Faida team | 1 product owner, 1–2 engineers, 1 operations person who watches the chats and cases daily |
| Channels | WhatsApp first; SMS for confirmations and reminders to basic phones; field officers for people who are offline |

## 3. The journey, from both sides

The same records drive both columns. Each step lists what has to exist.

| # | The partner sees (dashboard) | The participant sees (WhatsApp / SMS) | Records touched |
|---|---|---|---|
| 1 | **Sets up the programme:** who qualifies, required documents, places, application window, session dates, staff and roles | — | programme, organisation, members |
| 2 | **Signs people up:** uploads a list (name, phone, ward) or field officers add people by phone number at a baraza or office | — | person, participation (status *invited*), consent request |
| 3 | Sees who has confirmed | **First message** names the partner: "Hi Achieng, [Partner] has added you to Faida for its [programme]. Reply YES to continue or STOP to never hear from Faida again." | consent, event |
| 4 | — | **Short questions**: only what the programme needs and Faida doesn't already know | profile (progressive), event |
| 5 | **Applications arrive**, with automatic checks shown apart from human judgement: rules met or not, documents present or missing | **Applies in the chat**: answers, photos of documents, a summary to confirm, then a receipt with a reference number | application, documents, event |
| 6 | **Reviews and decides**: asks for missing information, records selection and reasons, all logged | Told the decision in plain words. If selected: "Reply YES to take your place" | decision, audit entry |
| 7 | **Enrolment list**: who accepted and who didn't | Accepts, then gets dates, place and what to bring | participation (status *enrolled*) |
| 8 | **Sessions**: field officers mark attendance on a phone | Reminder the day before each session | session, attendance |
| 9 | **Case opened automatically** for a missed session. A field officer follows up | "We missed you today. Is anything stopping you from coming?" | case, messages |
| 10 | **Concerns queue**: raised, assigned, resolved, with reference numbers | "How was today's session?" Answers in their own words. A concern gets a reference number and an outcome | feedback, case |
| 11 | **Completion recorded**; closing feedback collected | Told the programme is finished; final question; their history and receipts | participation (status *completed*), feedback |
| 12 | **Report**: totals and reasons at every step, broken down by ward, gender, age and disability, with an export for funders | — | read-only aggregates |

The pilot's report is the real version of the illustrative "Programme report" on
the organisations page.

## 4. What exists today and what's missing

| Area | Today (in the repo) | Gap for the pilot |
|---|---|---|
| WhatsApp channel | Baileys (unofficial library), linked by QR | **WhatsApp Cloud API with a verified business number and approved message templates.** Messages Faida starts (step 3, reminders, check-ins) need templates outside the 24-hour window. Baileys risks a ban. This is already Phase 0 in `PRODUCT.md` §11 |
| People | `users` keyed by a salted hash of the phone; phone kept only while reminders are on (`reminder_jid_enc`) | A **person record an organisation can work with**: name and phone, encrypted, visible only to that programme's authorised staff |
| Profile | 6 questions, stored in `sessions.profile` | Progressive questions driven by what the programme needs |
| Catalogue | `benefits` (about 30, editable), `scraped_opportunities` | A **programme** owned by an organisation, with a lifecycle, places, sessions and a verification record |
| Applications | Guided in-chat forms (templates), PDF export; `applications` stores a PII-free summary; finished answers aren't kept | **Programme applications** with answers and documents kept, encrypted, for the partner's review; checks and decisions recorded |
| Dashboard | Faida's internal admin: benefits, opportunities, applications, users, settings; **one shared password** | **Organisation accounts and roles** (Supabase Auth), each organisation seeing only its own data (row-level security by organisation) |
| Cases and feedback | `feedback` command (rating); no cases | **Cases** with type, owner, status history, reference number and visibility |
| Sessions and attendance | — | Sessions, attendance marking, reminders, missed-session check-ins |
| Events and receipts | `analytics_events` (append-only, no PII), `audit_log` (dashboard changes) | One **event timeline per participation**: what was sent, answered, decided and by whom. It's the participant's receipts and the partner's audit trail |
| Opt-out | STOP / SITISHA (reminders), "delete my data" | STOP must also end programme messages, and deletion must respect what the partner must legally keep `[CONFIRM]` |
| Voice notes | Bot replies that it reads text only | Pilot runs on **text** unless transcription is added (a contained change). `[DECIDE]` |

## 5. Shared records

One set of records serves both the bot and the dashboard. Proposed new tables
(Postgres, Supabase), alongside the existing ones:

| Table | Purpose | Key fields |
|---|---|---|
| `organisations` | Partners | id, name, type (matrix S1–S15), verified_at, verified_by |
| `org_members` | Staff and roles | org_id, auth user id, role (`org_admin`, `programme_manager`, `field_officer`, `me_viewer`), active |
| `programmes` | What a partner runs | id, org_id, name, description (EN/SW), eligibility (same JSON shape as `benefits.eligibility`), required_documents, places, opens_at, closes_at, status (`draft` → `open` → `selecting` → `running` → `closed`), source and verification fields (matrix §6.9) |
| `people` | A person the programme works with | id, user_id_hash (links to the existing `users`), name_enc, phone_enc, ward, created_by (`self` or `org`) |
| `participations` | A person in a programme | id, programme_id, person_id, source (`org_signup`, `faida_match`), status (`invited` → `confirmed` → `applied` → `selected` / `not_selected` → `enrolled` → `completed` / `withdrawn`), reason codes |
| `consents` | What someone agreed to | person_id, org_id, programme_id, purpose, channel, given_at, withdrawn_at, wording version |
| `programme_applications` | One application per participation | participation_id, answers_enc, documents (storage refs), checks (rule by rule: pass, fail, missing), submitted_at, reference_code |
| `decisions` | Human decisions | participation_id, decision, reason, decided_by, decided_at |
| `programme_sessions` and `attendance` | Delivery (named `programme_sessions` because `sessions` already holds the bot's chat state) | session date and place; per participant: present, absent, excused, marked_by |
| `cases` | Anything that needs follow-up | id, participation_id, type (`missed_session`, `concern`, `grievance`, `safeguarding`, `missing_document`), reference (e.g. FB-2214), status (`open` → `in_progress` → `resolved` / `closed`), assignee, visibility (`programme_team` or `authorised_only` for safeguarding), outcome |
| `participation_events` | The timeline | participation_id, kind (message sent or received, status change, decision, attendance, case update), summary, actor, created_at |

**Rules the records follow:**
1. **Each organisation sees only its own programmes and participants.** This is
   enforced in the database with row-level security keyed on `org_id`, not just
   in the screens.
2. **Faida's wider profile stays with Faida.** An organisation sees only what a
   person submitted to its programme. This matches the site's promise: "An
   organisation sees your details only when you apply to it."
3. **Reports are totals.** Counts under 5 in any breakdown are hidden, so
   nobody can be identified from a small group `[CONFIRM threshold]`. This
   matches "Reports show totals, never names."
4. **Safeguarding cases** are visible only to staff the partner names.
5. **Every change is an event.** Nothing is edited without leaving a trace.
6. **Names, phones and answers are encrypted at rest**, using the same approach
   as today's `encryptJson` and the encrypted reminder contact.

How these relate to what's there: `benefits` stays the open catalogue for
discovery. A programme can later publish an entry there, so people outside the
partner's list can find it (step 2's second route). `users` and `sessions` stay
as the bot's identity and conversation state; `people.user_id_hash` links them.

## 6. The organisation workspace (dashboard)

The pilot version, built in the existing Next.js dashboard, organised around
the work, not around charts:

| Screen | Main users | What it answers |
|---|---|---|
| **Sign-in** (email link, Supabase Auth) | Everyone | Replaces the shared password for partner staff. Faida's internal admin stays separate |
| **Programme overview** | Programme manager | How many at each step, and what needs attention today: missing documents, open cases, upcoming sessions |
| **Programme setup** | Org admin, programme manager | Rules, documents, places, dates, sessions; preview of who it would reach before it opens |
| **People** | Programme manager, field officer | Sign-up by list upload (CSV) or one at a time by phone; status of each person; filters |
| **Person timeline** | Programme manager, field officer | The whole journey for one person, from sign-up to outcome |
| **Applications** | Programme manager | Automatic checks shown apart from human decisions; request information; decide with a reason |
| **Sessions and attendance** | Field officer (phone-first) | Today's list; mark present or absent; see who has an open case |
| **Cases** | Programme manager, assigned staff | Queue by type and age; assign; reply; resolve with an outcome; safeguarding kept apart |
| **Report** | M&E, leadership | Funnel with reasons, attendance, cases, breakdowns with small counts hidden, CSV export |

Each role sees only its screens. Field officers get a simple phone layout.
Finance and disbursements are out of scope for this pilot.

## 7. WhatsApp and SMS flows

Every message is in English and Kiswahili, short, and names the partner. Messages
Faida starts need **approved templates** `[CONFIRM wording with Meta and the partner]`:

| Template | When | Example |
|---|---|---|
| `org_signup_confirm` | Step 3 | "Hi {name}, {partner} has added you to Faida for {programme}. Reply YES to continue, or STOP and you won't hear from Faida again." |
| `application_reminder` | Window closing, application not finished | "Your application for {programme} closes on {date}. Reply to carry on where you stopped." |
| `decision_selected` | Step 6 | "Good news: {partner} has selected you for {programme}. Reply YES to take your place." |
| `decision_not_selected` | Step 6 | "{partner} could not offer you a place in {programme} this time. Reply WHY to see the reason." |
| `session_reminder` | Day before each session | "Reminder: {programme} tomorrow, {time}, at {place}. Bring {items}." |
| `missed_session_checkin` | After an absence | "We missed you at today's session. Is anything stopping you from coming? You can reply in your own words." |
| `case_update` | A case changes | "Update on {reference}: {outcome}. Has this fixed it? Reply YES or NOT YET." |
| `programme_closing` | Step 11 | "{programme} has finished. Thank you. One last question: what difference has it made for you?" |

**Replies the bot must understand** (extending today's handler):
- **YES / NDIYO:** confirm sign-up, take a place, confirm a fix. The meaning
  depends on context: the last template sent.
- **STOP / SITISHA:** already ends reminders. It must also end programme
  messages, after asking once whether the person wants to leave the programme.
- **NOT NOW / SIO SASA:** already acknowledged.
- **"Where is my application?"**: the current status in plain words.
- **WHY:** the recorded decision reason.

**Free text** after a check-in or feedback question becomes a feedback record.
Faida confirms with a reference number when it opens a concern.

**SMS fallback:** step 3, decisions and reminders go by SMS to numbers that
don't answer on WhatsApp within a set time `[DECIDE time and provider]`.

## 8. Consent, data protection and safeguards `[CONFIRM legal]`

1. **The partner's list.** The partner needs a lawful basis to share its
   members' or beneficiaries' names and phones with Faida. It also needs a
   data-sharing agreement saying who is controller and who is processor for
   programme data.
2. **First contact.** Faida's first message names the partner and asks for YES.
   No programme messages go out before that.
3. **Purpose limitation.** Programme data is used for that programme only.
   Using a participant's profile for other offers needs that person's own,
   separate consent.
4. **Retention.**
   - What the partner must keep, and for how long, after the programme closes.
   - What Faida deletes, and when.
   - How "delete my data" works for someone in a live programme.
5. **DPIA and ODPC registration** before real data, as `PRODUCT.md` §6.3 already
   requires.
6. **Feedback and safeguarding.** The partner agreement says feedback never
   affects anyone's place (the site already says this). It also names who
   receives safeguarding reports and how fast they must act.
7. **Staff access.** Partner staff see only their programme. Faida staff
   access is logged and limited to support.

## 9. Measures

Baselines come from the partner's last comparable cohort. Targets are agreed
before launch, not invented here. `[DECIDE with partner]`

| Step | Measure |
|---|---|
| Reach | Share of people signed up who confirm |
| Application | Share of applications complete at first submission; time from first message to submitted |
| Selection | Time from submission to decision; share of decisions with a recorded reason |
| Enrolment | Share of selected people who take their place |
| Delivery | Attendance per session; share of missed sessions followed up within 2 days |
| Cases | Concerns raised, median time to resolve, share resolved |
| Completion | Share of enrolled people who complete, compared with the partner's last cohort |
| Effort | Partner staff hours on outreach and follow-up, compared with last time |
| Trust | STOP rate; complaints about Faida itself; data incidents (target 0) |

## 10. Build order

The order matters more than the dates. Sizes are relative `[ESTIMATE]`.

| Stage | What | Size | Done when |
|---|---|---|---|
| **0. Prerequisites** | Partner and programme chosen; data-sharing agreement; Cloud API number and templates submitted; DPIA started | — (mostly non-engineering, and the longest lead time) | Templates approved; agreement signed |
| **1. Records and access** | New tables and migrations; row-level security by organisation; Supabase Auth for partner staff; event timeline | M | A test partner can sign in and see only its own empty programme |
| **2. Set up and sign up** | Programme setup screen; list upload and one-by-one sign-up; `org_signup_confirm` flow in the bot; YES / STOP handling | M | 20 test numbers signed up, confirmed and visible with correct statuses |
| **3. Apply and decide** | In-chat application for the programme with documents; checks; applications screen; decisions and decision messages; acceptance | L | A test cohort goes from sign-up to enrolled with every step on the timeline |
| **4. Deliver** | Sessions and attendance (phone layout); reminders; missed-session check-ins; cases and feedback; case updates | L | A dry run with partner staff: one simulated week of sessions, absences and concerns |
| **5. Report and readiness** | Report with breakdowns, small counts hidden, export; support routine for the Faida operations person; go-live checklist | M | Partner signs off the dry-run report |
| **Pilot run** | One cohort | Programme length | — |
| **Review** | Measures against baseline; what to change before pilot B | S | Written review shared with the partner |

**Not in the pilot** (on purpose):
- applying to government portals through browser agents
- payments
- USSD
- standing mandates
- family accounts
- matching people across many organisations at scale
- a finance role

These stay in the roadmap. The pilot proves the core journey first.

**Difference from the current roadmap:** `PRODUCT.md` §11 puts the partner
portal in Phase 4. This pilot brings a narrow version of it forward, because
organisations are now the main target market (decision of 7 November) and the
review's main recommendation is a two-sided pilot. Phase 0's foundations come
first either way: Cloud API, consent flow, case model and real dashboard roles.

## 11. Risks

| Risk | Effect | Mitigation |
|---|---|---|
| Templates or Cloud API approval are slow | Nothing proactive can go out | Start in stage 0; SMS fallback; keep the cohort start date flexible |
| The partner's list has wrong or shared phone numbers | People miss messages or get someone else's | Field officers confirm numbers at sign-up; first message uses the person's name; a reply of NO flags it |
| People ignore a message from an unknown number | Low confirmation | The partner tells participants to expect Faida (an announcement at a session, a poster, an SMS from the partner's own number) |
| Low literacy or no smartphone | Exclusion | SMS; field officers complete steps with the person present; short messages; voice notes if transcription is added |
| Staff don't use the dashboard | Cases go stale | Phone layout for field officers; a daily "needs attention" list; the Faida operations person checks every day |
| Too much scope | Pilot slips | Hold the "not in the pilot" list; one programme, one cohort |
| A data incident | Loss of trust, legal exposure | Encryption, row-level security, access logs, DPIA, incident plan before go-live |

## 12. What the pilot makes true on the website

These `BRIEF.md` §7 claims become true for the pilot partner:
- signing people up, with a first message that names the organisation and asks
  for YES
- applications that arrive complete and checked, with the partner making the
  final decision
- reminders, missed-session follow-up and cases with reference numbers
- feedback that never affects anyone's place (in the partner agreement)
- reports as totals, never names
- STOP that works

Still not true after the pilot: filing and paying on people's behalf, USSD,
family accounts, "all 47 counties", and reach across a large Faida user base.

## 13. Decisions needed

1. Pilot programme type: A (training cohort), B (bursary) or C (youth fund). `[DECIDE]`
2. Partner, cohort size, wards and start date. `[DECIDE with partner]`
3. Whether the pilot also invites matching Faida users in the same wards, or
   only the partner's own list. `[DECIDE]`
4. Voice notes: add transcription or run on text only. `[DECIDE]`
5. SMS provider and the no-answer wait before falling back to SMS. `[DECIDE]`
6. Controller and processor roles, retention, small-count threshold and the
   safeguarding contact. `[CONFIRM legal and partner]`
7. Who on the Faida side owns daily operations during the pilot. `[DECIDE]`

---

## 14. What's built (1 December 2026)

Everything in §3 is built and tested end to end, except SMS, which was skipped
for now at the product owner's request.

| Part | Where | Notes |
|---|---|---|
| Records | `faida-export/supabase/migrations/09_pilot.sql` | The tables in §5. Checked on Postgres 16 with all migrations in order; safe to re-run |
| Data store | `faida-export/src/lib/pilot-store.js`, `faida-dashboard/lib/pilot/store.ts` | Supabase in production. A local JSON file in development, shared by the bot and the dashboard so the whole journey runs without a database |
| Participant side | `faida-export/src/lib/pilot.js`, `pilot-templates.js` | The steps below, with the bot waiting for one reply at a time |
| WhatsApp channel | `faida-export/src/lib/channel.js`, `whatsapp-cloud.js` | Baileys as before, or the Cloud API when `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` are set. Webhook at `/webhook`, with a signature check |
| Organisation workspace | `faida-dashboard/app/org/`, `lib/pilot/` | Staff sign-in, roles and every screen in §6 |
| Faida admin | `faida-dashboard/app/(admin)/organisations` | Creates a partner and its first admin account |

**Participant side (bot):** it handles each step of the journey:
- **Sign-up:** YES or STOP to the sign-up message.
- **Applying:** the application in the chat, covering number, choice, yes/no,
  text and photo questions. Optional questions can be skipped, and answers can
  be redone from scratch.
- **Places:** taking a place.
- **During the programme:** missed-session check-ins, session feedback that
  can become a concern with a reference, and replies and updates on cases.
- **Anytime:** "where is my application?" and WHY.
- **Closing:** the final question at the end.

The bot won't send programme messages to anyone who hasn't said YES, or to
anyone who has left. Session reminders and closing-date reminders are queued
once each.

**Organisation workspace (dashboard, `/org`):**
- **Overview:** programme setup, and an overview of what needs attention.
- **People:** sign people up one by one or by CSV, then follow each person's
  timeline.
- **Applications:** automatic checks shown apart from human decisions; select,
  don't select (with a reason) or ask for more information. The number of
  places is enforced.
- **Sessions:** sessions and attendance, with a phone layout for field officers.
- **Cases:** reply, resolve, assign, reclassify, and safeguarding restricted to
  named staff.
- **Report:** a report with counts under 5 hidden, and a CSV export.
- **Closing and team:** closing a programme, and the team page.

**Roles:**
- **Organisation admin:** everything.
- **Programme manager:** everything but the team.
- **Field officer:** sign-up, attendance and cases.
- **M&E:** reports only.

**Tested:**
- **Bot tests:** 61 of 61 pass (`npm test` in `faida-export`), including 17 for
  the pilot and the Cloud API.
- **End-to-end:** a browser-driven run of the whole journey, with Faida admin,
  partner admin, field officer and a second organisation in the browser, and
  the participant through the bot's real message handler, all on one store. It
  also confirms that:
  - field officers can't reach reports
  - another organisation can't open the programme or the ID photo
  - the CSV has totals and no names
- **Builds and phones:** the dashboard type-checks and builds. The workspace
  pages have no horizontal overflow at 360 and 390 px.

**Decisions taken while building:**
1. **Staff sign-in is the dashboard's own.**
   - Passwords are hashed with scrypt, and sessions use signed cookies, the
     same pattern as the existing admin login.
   - This replaces Supabase Auth, so it works the same with the local store.
     Moving to Supabase Auth later is possible.
2. **Organisation scoping is enforced in the dashboard's data layer**, not by
   database row-level security.
   - Every service call checks that the record's `org_id` matches the signed-in
     member's.
   - The database itself only allows the service role, like every other table
     (02_rls.sql).
3. **The dashboard never sends WhatsApp messages itself.** It writes to
   `outbox`, and the bot sends from there every 15 seconds.
4. **Voice notes:** the pilot runs on text and photos. Voice notes get the
   existing "type your reply" answer.

**Before a real pilot (not engineering):**
- **Database:** run migration 09 on Supabase, and create the private
  `pilot-documents` storage bucket.
- **Settings:** set `FAIDA_ENCRYPTION_KEY` and `FAIDA_HASH_SALT` to the same
  values in the bot and the dashboard.
- **WhatsApp:** get a verified WhatsApp Business number, and submit the
  templates in `pilot-templates.js` (English and Kiswahili) to Meta. Until they
  are approved, `PILOT_TEMPLATE_MODE=text` sends them as text, which only works
  inside the 24-hour window.
- **Legal and data protection** (§8): the data-sharing agreement, a DPIA, ODPC
  registration, and a retention rule. Today "delete my data" removes the bot's
  own records, but not a partner's programme records.
- **Real devices:** try it on real phones with partner staff. Only headless
  browsers have been tested so far.

**Run it locally:**
1. **Dashboard:**
   ```
   cd faida-dashboard
   ADMIN_PASSWORD=… FAIDA_ENCRYPTION_KEY=… FAIDA_HASH_SALT=… PILOT_STORE=file npm run dev
   ```
2. **Create a partner:** at `/organisations`, create a partner. Sign in as its
   admin at `/org/login`.
3. **Bot:** run it with the same three values. It reads and writes the same
   file (`faida-export/data/pilot-store.json`).

### 14.1 How a partner gets started (updated 1 December 2026)

Organisations sign themselves up. Nobody at Faida has to act, but Faida
staff can step in at any point. This all runs on Supabase:
- **Auth** for staff accounts and their emails
- **Edge Functions** in `faida-export/supabase/functions`
- **pg_cron** for the timed invite
- **the database**

1. **They fill in the form.** "Tell us about your programme" on the
   organisations page opens a form at `/tell-us`. It asks for:
   - **the organisation and a contact**
   - **the programme:** what it offers, places, dates and stage
   - **who it's for:** area, wards, ages, gender, other conditions and the
     documents people must show
   - **how people take part today:** how they apply now, whether the partner
     already has a list of people, and whether there are sessions
   - **what they want Faida to do**
2. **The Edge Function `submit-enquiry` creates the workspace at once:**
   - the enquiry, marked set up
   - the organisation, with status **pending**. Its **profile** holds the
     form's answers: contact, area, wards, and what they told us.
   - an admin account (`org_members`), not yet linked to a Supabase user
   - a draft programme with places, dates, ages, gender, wards and documents
     filled in. Each document becomes a photo question in the bot.
   - an invite in `org_invites`, due **5–10 minutes later** (random)
3. **They land on the sign-in page** with their email filled in, and a note
   that an invite will arrive within about 10 minutes.
4. **pg_cron sends the invite** (migration `12_invite_cron.sql`):
   - Every minute, if an invite is due, it calls the Edge Function
     `send-due-invites`.
   - That function sends a **Supabase Auth invite email**
     (`auth.admin.inviteUserByEmail`) through the project's SMTP, using the
     **Invite user** template (`faida-export/supabase/templates/invite.html`).
   - The subject is "Your Faida workspace for {organisation} is ready". The
     email says the workspace is ready; it doesn't say anyone checked it.
5. **They open the link** (`/org/set-password?type=invite&token_hash=…`):
   - The token is only used when they send the form, so email scanners that
     open links don't use it up.
   - The link works once, for 24 hours.
   - They choose a password of at least 10 characters and land on their
     **Profile** page. The organisation becomes **active**.
6. **They check the profile and the draft programme**, open the programme
   and start signing people up.

If the email already has a Faida account, no second workspace is made. They
are told to sign in, and the enquiry waits for Faida staff.

**Other emails, also from Supabase Auth:**
- **Team members.** An organisation admin adds a member under **Team**, and
  Supabase emails them an invite: "You've been added to {organisation} on
  Faida".
- **Password reset.** **Forgot your password?** on the sign-in page sends the
  **Reset password** template (`templates/recovery.html`). That link works for
  1 hour.

**Older accounts** (made with a temporary password before Supabase Auth) move
over by themselves. The first time someone signs in with their old password,
their Supabase user is created with it.

**What Faida staff can do** (admin dashboard, **Partner organisations**, open
an organisation; Edge Function `faida-admin`):

| Action | What it does |
|---|---|
| Send now | The waiting invite goes out at once. |
| Hold / Release | Stops the invite going out until released. |
| Send a new invite | A fresh link goes out at once. Earlier links stop working. |
| Suspend | Their staff's Supabase users are banned, so they're signed out and can't sign in. Their invites and WhatsApp messages wait. |
| Reactivate | Lifts the ban. Waiting messages go out. |
| Delete | Removes the organisation, everything in it and its staff's Supabase users. Staff must type its name to confirm. The enquiry is kept, marked declined. |

### 14.2 Setting up Supabase for this (once)

Run these from `faida-export/`, with the Supabase CLI (`npx supabase`) logged
in (`npx supabase login`) and linked to the project
(`npx supabase link --project-ref <ref>`).

1. **Migrations 11 and 12.** In the SQL editor, run `11_org_onboarding.sql`.
   Then store the two Vault secrets, replacing the placeholders, and run
   `12_invite_cron.sql`:
   ```sql
   select vault.create_secret('https://<ref>.supabase.co/functions/v1', 'faida_functions_url');
   select vault.create_secret('<a long random string>', 'faida_functions_secret');
   ```
2. **The Edge Functions and their secrets:**
   ```bash
   npx supabase secrets set FAIDA_FUNCTIONS_SECRET='<the same long random string>'
   npx supabase functions deploy submit-enquiry send-due-invites faida-admin org-workspace --no-verify-jwt
   ```
   The functions check their callers themselves: the secret, or the staff
   member's session. `FAIDA_INVITE_DELAY_SECONDS` can change the delay
   (default `300-600`).
3. **Auth settings** (Dashboard, Authentication):
   - **URL Configuration, Site URL:** the dashboard's address, for example
     `https://faida.example.com`. Invite and reset links go to
     `<Site URL>/org/set-password`.
   - **Sign In / Providers:** keep **Email** on. Turn **Allow new users to
     sign up** off, so accounts only come from invites.
   - **Emails, SMTP Settings:** sender `onboard@faidahelp.co.ke`, name
     `Faida`, and your SMTP provider's details.
   - **Emails, Templates:**
     - **Invite user:** paste `supabase/templates/invite.html` as the body,
       and use this subject:
       `{{ if eq .Data.kind "team_invite" }}You've been added to {{ .Data.org_name }} on Faida{{ else }}Your Faida workspace for {{ .Data.org_name }} is ready{{ end }}`
     - **Reset password:** paste `templates/recovery.html`, with the subject
       `Reset your Faida password`.
   - **Sign In / Providers, Email, Email OTP Expiration:** 86400 seconds (24
     hours), so invite links last a day.
   - **Rate limits:** raise the emails-per-hour limit to what you expect.
4. **Dashboard (Vercel) environment:**
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (already set)
   - `SUPABASE_ANON_KEY`
   - `FAIDA_FUNCTIONS_SECRET`, the same long random string

The WhatsApp bot stays on Railway and needs no changes for this.

**Not built yet:** moving the rest of the organisation workspace
(programmes, sign-ups, applications, sessions, cases and reports) to Edge
Functions. That's Phase 2.

### 14.3 Engagement: beyond applications (December 2026)

Faida is the way an organisation and its people stay in touch through the
whole relationship, not only at application time. The same WhatsApp chat now
also carries:

| What | Organisation (dashboard) | Person (WhatsApp) |
|---|---|---|
| **Questions about the programme** | Nothing to do: Faida answers from the programme's description, sessions and published information | Asks in their own words ("Will the training still happen tomorrow?") |
| **Session RSVPs** | Session page shows who said they're coming or can't, with what they added; staff still mark attendance | "Ntakuja", "I can't make it tomorrow" |
| **Questions for the team** | A case of type *Question for the team*, answered like any case | Faida opens it when it can't answer from what's published, and gives a reference |
| **Information for members and participants** | *Engage* tab: entries for one programme or the whole organisation (member benefits, meeting details, contacts, FAQs), in English and optionally Kiswahili | Faida answers from them |
| **Announcements** | Send an entry as a message, to everyone it's for who has said YES | Gets it; can reply with questions |
| **Polls, surveys and consultations** | *Engage* tab: questions one per line (choices, optional questions, Kiswahili), audience, closing date, anonymous or not; send; results with counts, written answers and a CSV | Invitation; replies START (or YES, or tells Faida); answers one question at a time; LATER pauses |
| **Concerns, safeguarding reports, feedback, leaving** | Cases and the person's timeline | In their own words; leaving still needs YES |

**Who the agent helps, and how** (`docs/AGENT-ARCHITECTURE.md` §14, Phase 2):
someone an organisation signed up, who hasn't joined Faida's own service, is
helped with their programmes only (*programme-only mode*), under the consent
they gave that programme. They aren't asked profile questions or shown offers.
FAIDA (or JIUNGE) takes them to Faida's own sign-up and privacy notice. Someone
who has joined Faida gets both: their programmes and opportunity search.

**Anonymous surveys.** Staff never see who gave which answer. Written answers
and the CSV appear only once 3 people have answered. The response is linked to
the person in the database only so they can't answer twice.

**Time zones.** Each organisation sets its time zone on its profile page
(`organisations.profile.timezone`, default Africa/Nairobi). Session times are
entered and shown in it, reminders go out between 4pm and 8pm local time, and
Faida tells people times in it.

**Not built:** a person's own account records (a SACCO member's balance, loans
or dividends). That needs a link to the organisation's own system; until then
Faida passes those questions to the team.

**To switch it on:**
1. Run `faida-export/supabase/migrations/13_engagement.sql` in the SQL editor.
2. Redeploy the `org-workspace` Edge Function (it now saves the time zone):
   `npx supabase functions deploy org-workspace --no-verify-jwt`
3. Deploy the bot (Railway) and the dashboard (Vercel) from this branch.
4. On the WhatsApp Cloud API, submit the two new templates in
   `src/lib/pilot-templates.js` (`announcement`, `survey_invite`) for approval;
   until then `PILOT_TEMPLATE_MODE=text` sends them as plain text.
