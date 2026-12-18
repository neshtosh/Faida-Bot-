-- =====================================================================
-- 13_engagement.sql: participants reply to their organisation in their own words
-- ---------------------------------------------------------------------
-- 1. session_rsvps: a participant tells the team whether they will come to
--    a session ("Ntakuja"). Staff still mark attendance on the day; an
--    RSVP is what the person said beforehand.
-- 2. cases.type gains 'question': a participant's question for the team
--    that Faida could not answer from the programme's information. Staff
--    reply through the case, like any other case.
-- 3. org_info: information an organisation publishes for its people
--    (member benefits, meeting details, contacts, FAQs). Faida answers
--    questions from it, and can send an entry as an announcement.
-- 4. surveys and survey_responses: polls, surveys and consultations sent to
--    a programme's people, answered one question at a time in the chat.
-- Safe to run more than once.
-- =====================================================================

CREATE TABLE IF NOT EXISTS session_rsvps (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id            UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  session_id        UUID NOT NULL REFERENCES programme_sessions(id) ON DELETE CASCADE,
  participation_id  UUID NOT NULL REFERENCES participations(id) ON DELETE CASCADE,
  response          TEXT NOT NULL CHECK (response IN ('yes', 'no')),
  note_enc          TEXT,                          -- what they said, e.g. why they can't come (encrypted)
  responded_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, participation_id)
);

CREATE INDEX IF NOT EXISTS idx_session_rsvps_session ON session_rsvps (session_id);
CREATE INDEX IF NOT EXISTS idx_session_rsvps_participation ON session_rsvps (participation_id);

ALTER TABLE session_rsvps ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS session_rsvps_service_all ON session_rsvps;
CREATE POLICY session_rsvps_service_all ON session_rsvps FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

ALTER TABLE cases DROP CONSTRAINT IF EXISTS cases_type_check;
ALTER TABLE cases ADD CONSTRAINT cases_type_check
  CHECK (type IN ('missed_session', 'concern', 'grievance', 'safeguarding', 'missing_document', 'question'));

-- ---------------------------------------------------------------------
-- Information for members and participants
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS org_info (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id        UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  programme_id  UUID REFERENCES programmes(id) ON DELETE CASCADE,  -- NULL: for everyone in all the organisation's programmes
  title         TEXT NOT NULL,
  body          TEXT NOT NULL DEFAULT '',
  body_sw       TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published')),
  announced_at  TIMESTAMPTZ,                     -- when it was last sent to people as a message
  created_by    UUID REFERENCES org_members(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_org_info_org ON org_info (org_id);

-- ---------------------------------------------------------------------
-- Polls, surveys and consultations
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS surveys (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id        UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  programme_id  UUID NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL DEFAULT 'survey' CHECK (kind IN ('poll', 'survey', 'consultation')),
  title         TEXT NOT NULL,
  intro         TEXT NOT NULL DEFAULT '',        -- shown before the first question (a consultation's background)
  intro_sw      TEXT NOT NULL DEFAULT '',
  questions     JSONB NOT NULL DEFAULT '[]'::jsonb,  -- [{key, label:{en,sw}, type: text|number|choice|yesno, options, required}]
  audience      TEXT NOT NULL DEFAULT 'taking_part' CHECK (audience IN ('taking_part', 'everyone')),
  anonymous     BOOLEAN NOT NULL DEFAULT FALSE,  -- staff never see who gave which answers
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed')),
  closes_at     DATE,
  sent_at       TIMESTAMPTZ,
  created_by    UUID REFERENCES org_members(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_surveys_programme ON surveys (programme_id);

-- One response per person per survey. participation_id is kept even for
-- anonymous surveys, so nobody answers twice; the dashboard never shows it then.
CREATE TABLE IF NOT EXISTS survey_responses (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id            UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  survey_id         UUID NOT NULL REFERENCES surveys(id) ON DELETE CASCADE,
  participation_id  UUID NOT NULL REFERENCES participations(id) ON DELETE CASCADE,
  answers_enc       TEXT,
  status            TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'completed', 'declined')),
  started_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at      TIMESTAMPTZ,
  UNIQUE (survey_id, participation_id)
);
CREATE INDEX IF NOT EXISTS idx_survey_responses_survey ON survey_responses (survey_id);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['org_info', 'surveys', 'survey_responses'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_service_all', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (auth.role() = ''service_role'') WITH CHECK (auth.role() = ''service_role'')',
      t || '_service_all', t
    );
  END LOOP;
END $$;
