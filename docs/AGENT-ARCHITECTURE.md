# Faida — Agent Architecture

> **Status:** Proposal v0.1 · October 2026
> **Companion to:** [`PRODUCT.md`](PRODUCT.md) (what Faida is for) and
> [`OPPORTUNITY-MATRIX.md`](OPPORTUNITY-MATRIX.md) (what it matches and takes up).
> **What this is:** how to turn today's WhatsApp state machine into a Claude-driven
> agent that talks naturally but still moves every conversation toward a result:
> an offer found, a case taken up, an obligation met.

---

## 1. Why change: audit of the current state machine

The bot is a hand-written state machine in `faida-export/src/bot/handler.js`
(about 1,500 lines) with an AI chat bolted on as a fallback. A live transcript
on 23 October 2026 showed the user "dropping out of the flow" right after their
results. Replaying it against the code gave these findings.

| # | Finding | Effect in the transcript | Status |
|---|---|---|---|
| F1 | Any unrecognised reply at the menu went to the AI **and switched the session to `ai_chat`** | "1" after the results got an AI reply instead of result 1 | Stopgap fixed: a bare number after results opens that result |
| F2 | In `ai_chat`, **every** message went to the AI until the user typed MENU | "D1" got "It seems you've entered D1"; A, RESULTS and HELP would have too | Stopgap fixed: commands leave chat and run normally |
| F3 | After onboarding the step was `menu`, not `results` | Results-specific replies (numbers, A/B/C) had no clear home | Stopgap fixed |
| F4 | Each AI turn **replaced the shown result list** with new query matches | "D1" could mean a different item from the one the user saw | Stopgap fixed: the shown list stays stable |
| F5 | Onboarding accepted only exact numbers or words | "I'm 27 years old", "I'm a man", "jobs and training" were rejected; "I live in Nairobi" was saved word for word, so Nairobi-only benefits never matched | Stopgap fixed: lenient parsing of age, gender, all 47 counties, categories |
| F6 | A user's messages were handled concurrently | Two quick messages, or one sent during an AI call, can overwrite each other's state | Stopgap fixed: one message at a time per user |
| F7 | Scraped World Bank **news articles** were approved as offers, with "anyone qualifies" rules | "Kenya Sets Framework to Manage New Petroleum Wealth" listed as a job benefit | Open: reject them in the dashboard; stop scraping news feeds (§11) |
| F8 | Matching treats most rules as soft scores | An employed user was shown youth-unemployment programmes | Open: hard rules in the offer schema (§11) |
| F9 | The AI can only search, read pages and start web forms | It can't open a result, start an application, set a reminder or change the profile, so it talks *about* the flow instead of moving it | Addressed by this design |
| F10 | Meaning lives in a long `if` chain of trigger words ("stop", "back", "update", "cha"…) shared across states | Words collide between states; every new feature adds edge cases | Addressed by this design |

The stopgaps keep the live bot usable and are covered by tests. They don't fix
the underlying problem: **the model sits outside the flow**. It can neither see
the state properly nor change it, and the state machine can't understand
anything it wasn't written to expect.

---

## 2. The core idea

> **Code owns the state. Claude owns the conversation.**

- **Claude reads every message in context** and decides what the user means and
  what to do next, in English, Kiswahili or Sheng.
- **Flows become objectives, not scripts.** Each flow says what it needs to
  reach its goal (for onboarding: age, gender, county, work, disability,
  interests). Claude collects these in any order and wording, through tools.
- **Tools are the only way to change anything.** Updating the profile, showing
  offers, opening a case, asking for approval: each is a tool backed by code that
  validates the input and enforces the rules.
- **Hard gates stay in code.** Consent, data deletion, submitting, paying and
  legal declarations are never decided by the model. Code checks for a recorded
  YES on the exact summary the user was shown.
- **A deterministic fast path stays.** Exact replies to what was just asked (a
  list number, a YES/NO button, D1) are resolved by code without a model call.
  That makes them instant, free and predictable.

The result feels like talking to a person, and every turn still moves toward
the product's goal: something found, taken up and tracked.

---

## 3. Architecture

```
 WhatsApp (Baileys → Cloud API)   SMS / USSD (later)   Voice notes → speech-to-text
            │                            │                        │
            └────────────── Channel adapters (normalise in / format out) ─────────┐
                                         │                                        │
                              Inbox: per-user queue, dedupe,                      │
                              merge bursts ("27" + "male" in 3s)                  │
                                         │                                        │
                                   Turn router                                    │
                      ┌──────────────────┴───────────────────┐                    │
              fast path (code)                     Conversation agent (Claude)    │
      list pick · YES/NO · D1 · STOP ·             tool loop, max ~6 rounds       │
      PRIVACY · DELETE MY DATA ·                              │                   │
      sensitive field capture                                 │                   │
                      └──────────────────┬───────────────────┘                    │
                                         ▼                                        │
                                 Domain services                                  │
     Profile · Consent ledger · Offers & matching · Cases · Reminders · Evidence   │
                                         │                                        │
          ┌──────────────────────────────┼──────────────────────────────┐         │
   Proactive engine (U1)          Case workers                   Status checkers  │
   new offer / profile change /   API adapters · browser agent ·  portal polling  │
   life moment / deadline         USSD guide · paper prep                         │
          └──────────────────────────────┴──────────────── Outbox ◄───────────────┘
                                       templates, buttons, lists, documents
```

| Component | Responsibility |
|---|---|
| **Channel adapters** | Turn WhatsApp/SMS/USSD events into one inbound shape (`text`, `choice`, `media`, `voice`), and render replies as text, buttons, lists or documents for each channel. Baileys gets numbered text; the Cloud API gets real buttons and lists |
| **Inbox** | One queue per user (already in place), dedupe, and merging of messages sent within a few seconds into one turn |
| **Turn router** | Tries the fast path against the current *pending prompt* (§4). Anything else goes to the agent |
| **Conversation agent** | One Claude tool-use loop per turn (§5) |
| **Domain services** | The existing modules, behind clean functions: `profile`, `session`/consent, `eligibility`/offers, `applications` → cases, `reminders`, `privacy` |
| **Proactive engine** | Finds who should hear about what, and opens conversations (§8) |
| **Case workers** | Take a case up through the right route and report back (§9) |

---

## 4. Conversation state

Each user has one state record (it replaces today's flat `step`):

```js
{
  objective: "onboarding" | "browse" | "case:<id>" | "approval:<id>" | "idle",
  pendingPrompt: {                 // what Faida just asked, so short replies resolve
    kind: "choice" | "yes_no" | "field" | "sensitive_field",
    options: [{ n: 1, id: "ajira-digital", label: "Ajira Digital" }, ...],
    field: "idNumber",             // for field / sensitive_field
    expiresAt: "...",
  },
  presented: [ { listId, items: [offerId, ...], shownAt } ],  // stable lists ("the second one")
  profile: { ... },                // structured, validated
  consent: { version, at },        // privacy consent (in place today)
  cases: [ caseId, ... ],          // active take-ups
  history: [ last ~20 text turns ] // masked; no thinking blocks across turns
}
```

**Resolving short replies.** If `pendingPrompt` is a choice list and the user
replies "2", the router picks option 2 without calling the model. "The second
one", "the Ajira thing" or "hiyo ya pili" go to the agent, which sees
`pendingPrompt` and `presented` in its context and calls a tool with the stable
`offerId`. Fix F4 becomes impossible to reintroduce, because lists are
referenced by ID, not by position in a mutable array.

**Sensitive fields never reach the model.** When a case needs an ID number or
KRA PIN, the agent calls `request_field("idNumber")`. That sets
`pendingPrompt.kind = "sensitive_field"`, and the router captures the next
message in code: validated, encrypted and stored. The model only sees
`idNumber: [captured]`. This fits the Data Protection Act's minimisation
principle and PRODUCT.md §6.2 ("never put in the model's prompt").

---

## 5. The Claude agent

### 5.1 API surface and model

- **Claude API (Messages) with client tools**, using the official
  `@anthropic-ai/sdk` already in `faida-export`. Faida hosts the loop because
  every tool call touches its own database and gates. The Claude Agent SDK is a
  coding/filesystem harness and doesn't fit a chat backend.
- **Manual tool loop**, as `src/lib/ai.js` already does for both providers. It
  gives explicit control over gates, persistence and the round limit. The SDK's
  Tool Runner is an option if its per-turn hooks prove enough.
- **Model: `claude-sonnet-5-5`**, effort `medium` (decided 23 October 2026, after
  the comparison below). Set effort explicitly: Sonnet 5.5 defaults to `high`.
  `FAIDA_AGENT_MODEL` switches model without code changes; `claude-haiku-5-5` is
  the low-cost option. The browser agent's model is decided in phase 4.
- **Refusals:** check `stop_reason === "refusal"` before reading content. The code
  sends `fallbacks: "default"` only to models that support it (Sonnet 5.5 does;
  Haiku 5.5 doesn't).

  **Model comparison (23 October 2026).** The same 7-message conversation (salon
  loan, eligibility, job loss and school fees, a Kiswahili follow-up) on every
  model the API key can use. Sonnet 4 and 4.5 weren't available to the key.

  | Model | Cost per reply | Per 10,000 replies | Avg reply time | Notes |
  |---|---|---|---|---|
  | Haiku 5.5 | $0.0006 | ~$6 | 4.8 s | Good tone and honesty; cheapest |
  | Haiku 4.5 | $0.0084 | ~$84 | 5.9 s | Prompt too short for its 4,096-token cache minimum, so nothing cached |
  | Sonnet 4.6 | $0.0128 | ~$128 | 12.5 s | Slowest and dearest; over-claimed that funds "can cover education costs" |
  | Sonnet 5 | $0.0101 | ~$101 | 6.2 s | Good honesty; emoji-heavy, against the tone guide |
  | **Sonnet 5.5** | $0.0098 | ~$98 | 5.2 s | **Chosen:** closest to the tone guide; most careful when nothing fits |
- **Tool choice:** use `tool_choice: auto`, `strict: true` on every tool, and
  clear instructions (forced tool choice is unavailable on Opus/Sonnet 5.5, and on
  Haiku 5.5 it skips thinking).

### 5.2 Prompt layout and caching

Order matters for prompt caching (tools → system → messages):

1. **Tools**: fixed list, fixed order, strict JSON schemas.
2. **System prompt (stable, cached):** who Faida is, tone, language rules
   (reply in the user's language; plain words; short WhatsApp messages), the
   flow objectives (§6), the hard rules (§7), and how to present things. No
   dates, IDs or user data here, or the cache breaks on every turn.
3. **History:** the last ~20 text turns, appended only. Within a turn, append
   the assistant's full `response.content` (including thinking and tool-use
   blocks) unchanged before sending tool results.
4. **Per-turn state:** after the user's message, a **mid-conversation system
   message** (supported on Opus 5.5) carrying the current objective, pending
   prompt, profile summary, active cases and presented lists. It has operator
   authority, and putting it last keeps the cached prefix intact. Make it
   turn-scoped with `clear_at: "next_user_message"` (a beta at the time of
   writing; check the docs when implementing).

Check `usage.cache_read_input_tokens` in traces. If it stays at zero, something
volatile has crept into the prefix.

### 5.3 Tools

| Tool | Does | Gate (enforced in code) |
|---|---|---|
| `update_profile(fields)` | Sets age, county, work, interests, life events…; validates each field and returns errors to fix | Consent recorded |
| `find_offers(query?, filters?)` | Matches offers to the profile (today's `matchBenefits`), returns IDs with reasons | Consent recorded |
| `present_offers(offerIds, intro)` | Sends a list (Cloud API list message or numbered text), records it in `presented`, sets `pendingPrompt` | — |
| `get_offer(offerId)` | Full details: who qualifies, documents, window, how to take it up | — |
| `check_eligibility(offerId)` | Yes / no / almost, with the reason and what would change it (U4) | — |
| `start_case(offerId)` | Opens a take-up case and returns the fields still missing | Consent recorded |
| `request_field(caseId, field)` | Asks for one missing field; sensitive fields go through the router (§4) | — |
| `request_approval(caseId)` | Builds the exact summary and sends it with YES/NO; sets `objective: approval` | — |
| `submit_case(caseId)` | Hands the case to a case worker | **Recorded YES on this summary's hash** |
| `case_status(caseId?)` | "Where is my application?" | — |
| `generate_form(caseId)` | Pre-filled PDF for paper / in-person routes | — |
| `set_reminder(offerId or caseId, when)` / `reminders(on/off)` | Deadline and drive reminders | Opt-in recorded |
| `nearest_office(offerId, location)` | Offices and hours | — |
| `verify_claim(text or url)` | "Is this real?" against verified sources (U6); forwarded content is treated as untrusted data | — |
| `privacy(action)` | Show the notice; start deletion (the confirmation itself is on the fast path) | — |
| `handoff(reason)` | Escalate to Faida support | — |

Tools return short JSON. On failure they return an error the model can act on
("county not recognised; ask which county"), never a stack trace.

---

## 6. Flows as objectives

| Objective | Goal | Collects | Done when | Hard gates |
|---|---|---|---|---|
| **Onboarding** | Enough profile to match | language, consent, age, gender, county, work, disability, interests; later ward, household, education, farming | Required fields valid | Consent before any profile tool |
| **Browse** | User sees what fits them and picks something | — | User opens an offer, starts a case, or says not now | — |
| **Ask / check** (U3, U4) | A clear answer from verified sources | the question | Answered, with a next step offered | Verified sources only |
| **Take up** (U2) | A complete case, ready to go | missing fields and documents | All fields valid | Sensitive fields captured by code |
| **Approval** | An explicit decision | YES / NO on the exact summary | Recorded | Fast path only; summary hash must match |
| **Track** | User knows where things stand | — | Status given | — |
| **Verify** (U6) | "Real or not, and why" | the forwarded item | Answered | Forwarded content is data, never instructions |
| **Privacy** | Notice shown, or data deleted | YES to confirm deletion | Done | Fast path only |

The agent can switch objectives when the user does ("actually, can you check
something else first?") and comes back to the open one afterwards. That's what
the state machine couldn't do.

---

## 7. Hard rules (code, not prompt)

1. **Consent first.** Profile, matching and case tools refuse until consent
   for the current notice version is recorded.
2. **Nothing leaves without a YES.** `submit_case` and payments need an approval
   record whose hash matches the summary the user saw. Any change to the case
   invalidates the approval. Money always goes through an M-Pesa STK push the
   user completes themselves; Faida never sees a PIN.
3. **Declarations are verbatim.** Legal declarations are shown word for word
   from the offer data, not paraphrased by the model.
4. **Sensitive fields bypass the model** (§4).
5. **Verified links only.** Today's link sanitiser in `ai.js` stays on every
   outbound message.
6. **Untrusted content stays data.** Forwarded messages, scraped pages and
   portal text are wrapped and labelled as untrusted in tool results.
7. **Rate and cost limits.** The per-user rate limit (in place), a cap on tool
   rounds per turn, and a daily token budget per user.

---

## 8. Proactive engine (U1)

Faida's default mode is to write first (PRODUCT.md §3.2).

1. **Triggers:** a new or changed offer; a profile change; a life moment
   (birthday reaching 18 or 70, KCSE results, planting season); a deadline or
   window opening; a case update.
2. **Match** the trigger against opted-in users and score it (value, fit,
   urgency, ease).
3. **Policy:** opt-in recorded, quiet hours, frequency cap, no repeats, and the
   WhatsApp rules (outside the 24-hour window only approved templates can be
   sent, and they're billed).
4. **Send** a short message with buttons ("Apply for me" / "Tell me more" /
   "Not now") and set the user's `pendingPrompt` to that offer.
5. **Reply** lands in the normal turn pipeline. "Yes" goes to the fast path and
   starts the case; anything else goes to the agent with the offer in context.

The proactive engine doesn't need a model to decide whom to message, so it
stays cheap. The model only writes the message when wording needs to fit the
person, and even then templates are preferred.

---

## 9. Taking things up: case workers

Each case follows PRODUCT.md §5.4 (draft → awaiting consent → submitted →
under review → action needed → approved / rejected / done), with every step and
piece of evidence recorded.

Case workers follow the execution ladder (PRODUCT.md §7.1):

| Rung | Worker | Notes |
|---|---|---|
| Partner API | Adapter per partner | M-Taji, SACCO systems, M-Pesa Daraja |
| Web portal | **Browser agent**: Claude with computer use, one sandboxed browser per task, following a playbook for that portal | Pauses at submit, pay and declare and asks the user through the case thread; OTPs and CAPTCHAs are relayed to the user, never bypassed |
| USSD only | Step-by-step guide sent in chat | Faida can't dial from the user's line |
| Paper / in person | Pre-filled PDF, venue, hours, reminder the day before | `generate_form` exists today |

**Option to evaluate for the browser agent: Claude Managed Agents.** It
provides a hosted sandbox per session, versioned agent configs (one per portal
playbook), tool-confirmation policies that map onto the pause-before-submit
checkpoints, and vaulted credentials that never enter the sandbox. Faida would
keep the conversation agent on the Messages API and hand cases to managed
sessions. Check availability, pricing and data residency before choosing.

---

## 10. Language, voice and channels

- **Languages:** Claude handles English, Kiswahili and Sheng in one model. The
  agent replies in the language the user writes in, and the profile stores a
  preference for proactive messages.
- **Voice notes** (promised on the landing page): transcribe with a
  speech-to-text service, then run the normal pipeline. Tell the user what was
  understood if confidence is low.
- **Basic phones:** SMS and USSD use the same agent, with a channel adapter that
  limits length and replaces buttons with numbered options.

---

## 11. Offers and matching (from the audit)

- **Reject non-offers now.** Three approved World Bank items are news articles
  ("Are Kenyans Being Served?…", "Kenya's Devolution", "Kenya Sets Framework to
  Manage New Petroleum Wealth"). Reject them in the dashboard. 21 more news items
  are pending. Drop the news feed as a source, or require an application
  link and a window before an item can be approved.
- **Hard rules in the offer schema** (OPPORTUNITY-MATRIX §6.9): rules marked
  *required* disqualify; others only rank. Scraped items without real rules
  should be shown as "check if you qualify", not as matches.
- **Reasons from data.** "Why you qualify" should come from the rules that
  matched, so the agent can explain it and answer "why not?" (U4).

---

## 12. Quality, evals and observability

- **Turn traces:** for each turn, record the route (fast path or agent), the
  tools called, latency, tokens and cache hits, with PII masked.
- **Eval set:** scripted conversations with expected outcomes, starting with the
  23 October transcript and the natural-language onboarding answers. Run them
  on every change to the prompt, tools or model. The current Node test suite
  (43 tests) covers the deterministic parts; the eval set covers the agent.
- **Review loop:** sample real conversations weekly (masked), add failures to the
  eval set, then fix.

---

## 13. Code layout (proposed)

```
faida-export/src/
  agent/
    inbox.js        per-user queue, dedupe, burst merge
    router.js       fast path against pendingPrompt
    agent.js        Claude tool loop (model, effort, fallbacks, round cap)
    prompt.js       stable system prompt + per-turn state message
    state.js        conversation state (objective, pendingPrompt, presented)
    gates.js        consent, approval hashes, sensitive-field capture
    tools/          one file per tool group: profile, offers, cases, privacy…
  channels/
    whatsapp-baileys.js   today
    whatsapp-cloud.js     after the Cloud API move
  proactive/        triggers, policy, outbound
  cases/            case model, workers, status checks
  lib/              existing modules (eligibility, applications, session…)
```

---

## 14. Migration plan

| Phase | Scope | Exit criteria |
|---|---|---|
| **0 — Stopgaps** (done 23 Oct) | F1–F6 fixed in the current handler; regression tests | Transcript replays cleanly; 43 tests pass |
| **1 — Agent core** (built, see below) | Inbox, router, state model, agent with profile and offer tools; onboarding, browse and Q&A move to the agent behind a flag; old handler remains the fallback | Eval set passes; a pilot group of users completes onboarding at least as often as before |
| **2 — Take-up** | Case model, `start_case`, field capture, approval gate, paper/USSD routes, `case_status` | Cases created and tracked end to end for 3–5 launch offers |
| **3 — Proactive** | Proactive engine on the WhatsApp Cloud API with templates and buttons | Alert → YES rate measured; opt-outs below an agreed bar |
| **4 — Execution** | Browser agent for 1–2 portals with playbooks and evidence capture | Playbook success rate above an agreed bar, with fallbacks working |

Each phase ships behind a flag, can be turned off, and keeps the deterministic
fast path for anything that has to be exact.

### Phase 1 as built (October 2026)

Turned on with `FAIDA_AGENT=claude` and `ANTHROPIC_API_KEY`. Off, the bot
behaves exactly as before.

| Piece | Where | Notes |
|---|---|---|
| Agent loop | `faida-export/src/agent/agent.js` | `claude-sonnet-5-5` (override with `FAIDA_AGENT_MODEL`), effort `medium`, refusals handled (server-side fallback on models that support it), up to 6 tool rounds, cached system prompt, per-turn state as a mid-conversation system message (falls back to inlining it in the user turn if the API rejects that) |
| Tools | `faida-export/src/agent/tools.js` | `update_profile`, `find_offers`, `present_offers`, `get_offer`, `check_eligibility`, `start_application`, `nearest_office`, `set_reminders`, `read_official_page`; strict schemas |
| Prompts | `faida-export/src/agent/prompt.js` | Stable system prompt; state message with profile, missing fields and the list being viewed |
| Routing | `faida-export/src/bot/handler.js` (`handleAgentTurn`) | The existing handler is the fast path. Short onboarding answers try the form first; sentences and unreadable answers go to the agent. Free text after results goes to the agent. Commands and list numbers never do |
| Ordering | `faida-export/src/bot/index.js` | One message at a time per user |
| Tests | `faida-export/src/bot/test.js` | Scripted fake Claude client: onboarding sentence, browse + pick by number, apply hand-off, refusal/error, state fallback |

### Phase 1b: natural-language flow (built, October 2026)

With the agent on, the conversation is the interface. The numbered
questionnaire and the language menu are gone from the normal path.

| Moment | What happens | Who handles it |
|---|---|---|
| First message (any text) | Language detected from the text (`src/agent/language.js`); one welcome with the privacy notice; the message itself is kept as the user's intent | Code |
| "yes" / "sawa" / "ok" | Consent recorded, then Claude picks up the kept intent ("You mentioned a loan for your salon…") | Code, then Claude |
| Getting to know them | Claude asks for at most two things per message, saves whatever the user says through `update_profile`, and can show a first list as soon as it knows the need, age and county | Claude |
| A list is shown | Compact list (name, amount, one reason); step becomes `results` | Code formats, Claude chooses |
| "2", "D2", "A", "apply" | Opens item 2 / starts the application for the offer in focus | Code (instant, free) |
| Questions, "what else", "do I qualify", greetings, "Kiswahili please" | Answered in context | Claude |
| MENU, HELP, RESULTS, REMINDERS ON/OFF, PRIVACY, DELETE MY DATA | Exact shortcuts | Code |
| Application form | Collects ID numbers etc., never sent to the model | Code |
| Claude unreachable during onboarding | The numbered questionnaire takes over from the first missing field, so the user is never stuck | Code |

Live test runs (English, Kiswahili, returning user) took 2–9 seconds per Claude
turn and about $0.0004 per turn on `claude-haiku-5-5`; on `claude-sonnet-5-5`, about
$0.01 per turn (see the model comparison in §5.1).

Deferred from §4–§5 to later phases: the explicit `pendingPrompt` /
`presented` state model (phase 1 reuses `step` and `lastMatches`), burst merging
in the inbox, the eval set against the live API, and sensitive-field capture
(the guided form still collects ID numbers, outside the model).

### Phase 2: engagement, not just opportunities (built, December 2026)

The agent was an opportunity matcher: every instruction assumed the person was
looking for a grant, job or benefit. Faida is now an engagement platform: the
agent helps organisations and the people they serve connect, communicate and
take part, across markets (Kenya, Ghana, Uganda, Nigeria, refugee settings),
and opportunity search is one of the things it does.

**Prompt** (`src/agent/prompt.js`). Rewritten around the relationship. It
describes the full product, but the agent may only do what its tools and the
state allow: no imagined capabilities. Health programmes: no medical advice,
emergencies sent to a facility. No money, vouchers or credit are moved. It replies
in the language the person writes in. Opportunity search is described as Kenya-only,
which is what it is today.

**State** (`buildStateMessage`). Adds the mode and the person's engagement
(`src/lib/engagement.js`):

| In the state | Example |
|---|---|
| Organisation and programme, keyed P1 | "Youth Tailoring Course, run by Kijani Trust (ngo)" |
| Relationship | applicant / selected / participant / past participant |
| Sessions, keyed S1, in the organisation's time zone | "Week 1, Friday, 19 December 2026, 09:00 (tomorrow), planned; at Kolwa hall; bring: a notebook; their RSVP: not given" |
| Cases | "Case FB-12345: concern, the team is working on it" |
| Published information, keyed I1 (preview; full text by tool) | "Member benefits…" |
| Open polls, surveys and consultations, keyed V1 | "poll \"Clinic hours\", 2 questions; not started" |
| Available actions | The tools for this mode |

Keys only resolve within the person's own records, so the agent can't act on
anyone else's.

**Tools added** (they write straight away, as confirmed steps): `rsvp_session`,
`contact_team` (concern, question or safeguarding), `add_to_case`,
`send_feedback`, `read_info`, `start_survey`, `leave_programme` (sends a YES
question; leaving itself stays in code).

**Modes.** *Programme-only*: a person an organisation signed up, who hasn't
joined Faida's own service. Only the programme tools are offered, nothing is
saved to their Faida profile, and FAIDA / JIUNGE takes them to Faida's own
sign-up. *Full*: everything, with their programmes in the state.

**Code, not prompt.** Replies the bot is waiting for (YES to a sign-up,
application answers, survey answers, case replies, YES to leave) are still
handled in code first (`src/lib/pilot.js`, `src/lib/surveys.js`). The agent
gets the free text in between.

**Next, not built:** a separate, permission-aware mode for organisation staff
working on WhatsApp; links to organisations' own records (balances, loans);
SMS and USSD.

---

## 15. Open decisions

1. **Effort and model per route.** Now on `claude-sonnet-5-5`; measure quality
   per completed case on the eval set before changing either.
2. **Cloud API timing.** Buttons, lists and proactive templates need the WhatsApp
   Cloud API; Baileys can only fake them with numbered text.
3. **Speech-to-text provider** for voice notes (Kiswahili quality, cost, data
   residency).
4. **Managed Agents vs. self-hosted browser sandbox** for case execution.
5. **Where history is summarised** once conversations get long, and how long
   turn histories are kept (the retention policy in `DATA_PROTECTION.md`).
