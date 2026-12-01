-- =====================================================================
-- Faida Supabase Migration — 09_pilot.sql
-- Run order: 10 (after 08_reminder_contact.sql)
-- Records for the partner pilot (docs/PILOT.md): organisations and their
-- staff, programmes, the people signed up to them, applications,
-- decisions, sessions and attendance, cases, a per-person timeline and
-- the outbox the bot sends WhatsApp messages from.
--
-- Access model: the same as every other table (02_rls.sql). Anonymous and
-- authenticated keys get nothing; the bot and the dashboard server use the
-- service role. Organisation scoping is enforced in the dashboard's data
-- layer: every query carries the org_id of the signed-in staff member, and
-- every row below carries org_id so that filter is always possible.
--
-- Personal data (names, phone numbers, answers, case messages, free-text
-- feedback) is stored encrypted by the application (AES-256-GCM, the same
-- FAIDA_ENCRYPTION_KEY as the bot). Columns ending in _enc hold ciphertext.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ---------------------------------------------------------------------
-- Organisations and their staff
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organisations (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'ngo',      -- matrix S1–S15, e.g. county, ngo, sacco
  verified_at  TIMESTAMPTZ,
  verified_by  TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS org_members (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id         UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  email          TEXT NOT NULL,
  password_hash  TEXT NOT NULL,                  -- scrypt, see dashboard lib/pilot/orgAuth.ts
  role           TEXT NOT NULL CHECK (role IN ('org_admin', 'programme_manager', 'field_officer', 'me_viewer')),
  safeguarding   BOOLEAN NOT NULL DEFAULT FALSE, -- may see safeguarding cases
  active         BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at  TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS org_members_email_key ON org_members (lower(email));

-- ---------------------------------------------------------------------
-- Programmes
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS programmes (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id          UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  code            TEXT NOT NULL,                 -- short prefix for reference numbers, e.g. YTC
  description     TEXT NOT NULL DEFAULT '',
  description_sw  TEXT NOT NULL DEFAULT '',
  eligibility     JSONB NOT NULL DEFAULT '{}'::jsonb,  -- {minAge, maxAge, gender, wards[]}
  questions       JSONB NOT NULL DEFAULT '[]'::jsonb,  -- [{key, label:{en,sw}, type, options, required, standard}]
  places          INTEGER,
  opens_at        DATE,
  closes_at       DATE,
  status          TEXT NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft', 'open', 'selecting', 'running', 'closed')),
  source          TEXT NOT NULL DEFAULT 'partner_listing',
  verified_at     TIMESTAMPTZ,
  verified_by     TEXT,
  created_by      UUID REFERENCES org_members(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS programmes_org_idx ON programmes (org_id);

-- ---------------------------------------------------------------------
-- People an organisation works with, and their place in a programme
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS people (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id        UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  user_id_hash  TEXT NOT NULL,                   -- same hash the bot uses (privacy.js hashUserId)
  name_enc      TEXT,
  phone_enc     TEXT,
  ward          TEXT,
  language      TEXT NOT NULL DEFAULT 'en',
  attrs_enc     TEXT,                            -- gender, birth year, disability (sensitive)
  created_by    TEXT NOT NULL DEFAULT 'org',     -- 'org' (signed up by staff) | 'self'
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, user_id_hash)
);
CREATE INDEX IF NOT EXISTS people_user_idx ON people (user_id_hash);

CREATE TABLE IF NOT EXISTS participations (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id          UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  programme_id    UUID NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
  person_id       UUID NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  source          TEXT NOT NULL DEFAULT 'org_signup' CHECK (source IN ('org_signup', 'faida_match')),
  status          TEXT NOT NULL DEFAULT 'invited'
                  CHECK (status IN ('invited', 'confirmed', 'applied', 'selected', 'not_selected',
                                    'enrolled', 'completed', 'withdrawn', 'declined')),
  reason          TEXT,                          -- why not selected / withdrawn / declined
  awaiting        TEXT,                          -- what the bot is waiting for from this person
  awaiting_meta   JSONB NOT NULL DEFAULT '{}'::jsonb,
  reference_code  TEXT UNIQUE,                   -- given when the application is submitted
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (programme_id, person_id)
);
CREATE INDEX IF NOT EXISTS participations_person_idx ON participations (person_id);
CREATE INDEX IF NOT EXISTS participations_programme_idx ON participations (programme_id, status);

CREATE TABLE IF NOT EXISTS consents (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id           UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  person_id        UUID NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  programme_id     UUID REFERENCES programmes(id) ON DELETE CASCADE,
  purpose          TEXT NOT NULL,                -- e.g. programme_messages
  channel          TEXT NOT NULL DEFAULT 'whatsapp',
  wording_version  INTEGER NOT NULL DEFAULT 1,
  given_at         TIMESTAMPTZ,
  withdrawn_at     TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- Applications and decisions
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS programme_applications (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id            UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  programme_id      UUID NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
  participation_id  UUID NOT NULL UNIQUE REFERENCES participations(id) ON DELETE CASCADE,
  answers_enc       TEXT,
  documents         JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{key, ref, mimetype, at}]
  checks            JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{rule, label, result}]
  submitted_at      TIMESTAMPTZ,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS decisions (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id            UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  participation_id  UUID NOT NULL REFERENCES participations(id) ON DELETE CASCADE,
  decision          TEXT NOT NULL CHECK (decision IN ('selected', 'not_selected')),
  reason            TEXT NOT NULL DEFAULT '',
  decided_by        UUID REFERENCES org_members(id) ON DELETE SET NULL,
  decided_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------
-- Delivery. "programme_sessions" because "sessions" holds the bot's chat state.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS programme_sessions (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id        UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  programme_id  UUID NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  starts_at     TIMESTAMPTZ NOT NULL,
  place         TEXT NOT NULL DEFAULT '',
  bring         TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'held', 'cancelled')),
  held_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS programme_sessions_idx ON programme_sessions (programme_id, starts_at);

CREATE TABLE IF NOT EXISTS attendance (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id            UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  session_id        UUID NOT NULL REFERENCES programme_sessions(id) ON DELETE CASCADE,
  participation_id  UUID NOT NULL REFERENCES participations(id) ON DELETE CASCADE,
  status            TEXT NOT NULL CHECK (status IN ('present', 'absent', 'excused')),
  marked_by         UUID REFERENCES org_members(id) ON DELETE SET NULL,
  marked_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, participation_id)
);

-- ---------------------------------------------------------------------
-- Cases: missed sessions, concerns, grievances, safeguarding, missing documents
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cases (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id            UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  programme_id      UUID NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
  participation_id  UUID NOT NULL REFERENCES participations(id) ON DELETE CASCADE,
  type              TEXT NOT NULL CHECK (type IN ('missed_session', 'concern', 'grievance', 'safeguarding', 'missing_document')),
  reference         TEXT NOT NULL UNIQUE,         -- e.g. FB-2214
  status            TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  visibility        TEXT NOT NULL DEFAULT 'programme_team' CHECK (visibility IN ('programme_team', 'authorised_only')),
  assignee_id       UUID REFERENCES org_members(id) ON DELETE SET NULL,
  summary           TEXT NOT NULL DEFAULT '',     -- non-personal one-line summary
  outcome           TEXT,
  messages_enc      TEXT,                         -- [{from, text, at}] encrypted
  opened_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at       TIMESTAMPTZ,
  closed_at         TIMESTAMPTZ,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS cases_programme_idx ON cases (programme_id, status);

-- ---------------------------------------------------------------------
-- Timeline: the participant's receipts and the organisation's audit trail
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS participation_events (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id            UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  programme_id      UUID NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
  participation_id  UUID NOT NULL REFERENCES participations(id) ON DELETE CASCADE,
  kind              TEXT NOT NULL,                -- message_sent, reply, status, decision, attendance, case, feedback
  summary           TEXT NOT NULL DEFAULT '',     -- no personal data
  detail_enc        TEXT,                         -- personal detail, encrypted
  actor             TEXT NOT NULL DEFAULT 'faida', -- 'faida' | 'participant' | org_members.id
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS participation_events_idx ON participation_events (participation_id, created_at);

-- ---------------------------------------------------------------------
-- Outbox: messages the dashboard asks the bot to send
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS outbox (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id            UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  person_id         UUID NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  participation_id  UUID REFERENCES participations(id) ON DELETE CASCADE,
  template          TEXT NOT NULL,
  params            JSONB NOT NULL DEFAULT '{}'::jsonb,
  status            TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
  attempts          INTEGER NOT NULL DEFAULT 0,
  error             TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at           TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS outbox_queue_idx ON outbox (status, created_at);

-- ---------------------------------------------------------------------
-- Row Level Security: same philosophy as 02_rls.sql
-- ---------------------------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'organisations', 'org_members', 'programmes', 'people', 'participations',
    'consents', 'programme_applications', 'decisions', 'programme_sessions',
    'attendance', 'cases', 'participation_events', 'outbox'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_service_all', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (auth.role() = ''service_role'') WITH CHECK (auth.role() = ''service_role'')',
      t || '_service_all', t
    );
  END LOOP;
END $$;
