-- =====================================================================
-- Faida Supabase Migration — 10_programme_enquiries.sql
-- Run order: 11 (after 09_pilot.sql)
-- Enquiries from the "Tell us about your programme" form on the public site
-- (/tell-us). Faida staff review them in the admin dashboard (/enquiries)
-- and can turn one into a partner organisation, its first admin account and
-- a draft programme (docs/PILOT.md).
--
-- Contact details are an organisation's work contacts, not participants'
-- personal data. Access: service role only, like every other table.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS programme_enquiries (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  status             TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'set_up', 'declined')),
  organisation_name  TEXT NOT NULL,
  organisation_kind  TEXT NOT NULL DEFAULT 'other',
  contact_name       TEXT NOT NULL,
  contact_role       TEXT NOT NULL DEFAULT '',
  contact_email      TEXT NOT NULL,
  contact_phone      TEXT NOT NULL DEFAULT '',
  programme_name     TEXT NOT NULL,
  details            JSONB NOT NULL DEFAULT '{}'::jsonb,  -- everything else from the form (see dashboard lib/pilot/enquiries.ts)
  notes              TEXT NOT NULL DEFAULT '',            -- Faida staff notes
  org_id             UUID REFERENCES organisations(id) ON DELETE SET NULL,
  programme_id       UUID REFERENCES programmes(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS programme_enquiries_status_idx ON programme_enquiries (status, created_at DESC);

ALTER TABLE programme_enquiries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS programme_enquiries_service_all ON programme_enquiries;
CREATE POLICY programme_enquiries_service_all
  ON programme_enquiries
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
