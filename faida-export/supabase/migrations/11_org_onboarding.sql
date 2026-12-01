-- =====================================================================
-- Faida Supabase Migration — 11_org_onboarding.sql
-- Run order: 12 (after 10_programme_enquiries.sql)
--
-- Organisations sign themselves up through the "Tell us about your
-- programme" form (/tell-us):
--   1. The form creates the organisation (status 'pending'), an admin account
--      with no password yet, and a draft programme.
--   2. An invite email is queued in email_outbox to go out 5–10 minutes later.
--      The bot sends it through Resend (faida-export/src/lib/email-outbox.js).
--   3. The link in it (org_invites) lets the admin set a password; the
--      organisation becomes 'active'.
-- Faida staff can send an invite now, hold it, resend it, and suspend,
-- reactivate or delete an organisation from the admin dashboard.
--
-- The form's answers become the organisation's profile (organisations.profile).
-- Access: service role only, like every other table.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ── Organisations: status and profile ────────────────────────
ALTER TABLE organisations ADD COLUMN IF NOT EXISTS status       TEXT NOT NULL DEFAULT 'active';
ALTER TABLE organisations ADD COLUMN IF NOT EXISTS profile      JSONB NOT NULL DEFAULT '{}'::jsonb;  -- contact, area, wards, about, and what the form said
ALTER TABLE organisations ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ;
ALTER TABLE organisations ADD COLUMN IF NOT EXISTS updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'organisations_status_check') THEN
    ALTER TABLE organisations ADD CONSTRAINT organisations_status_check CHECK (status IN ('pending', 'active', 'suspended'));
  END IF;
END $$;

-- An invited admin has no password until they open the invite link
ALTER TABLE org_members ALTER COLUMN password_hash DROP NOT NULL;

-- ── Emails waiting to be sent ────────────────────────────────
CREATE TABLE IF NOT EXISTS email_outbox (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id       UUID REFERENCES organisations(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,                     -- e.g. org_invite
  to_email     TEXT NOT NULL,
  subject      TEXT NOT NULL,
  body_enc     TEXT NOT NULL,                     -- AES-256-GCM JSON {html, text}: it holds a sign-in link
  status       TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'held', 'sent', 'failed', 'cancelled')),
  send_after   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts     INTEGER NOT NULL DEFAULT 0,
  error        TEXT,
  provider_id  TEXT,                              -- Resend's email id
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at      TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS email_outbox_due_idx ON email_outbox (status, send_after);
CREATE INDEX IF NOT EXISTS email_outbox_org_idx ON email_outbox (org_id);

-- ── Invite links ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS org_invites (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id       UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  member_id    UUID NOT NULL REFERENCES org_members(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,              -- sha256 of the link's token; the token itself is only in the email
  email_id     UUID REFERENCES email_outbox(id) ON DELETE SET NULL,
  expires_at   TIMESTAMPTZ NOT NULL,
  accepted_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS org_invites_org_idx ON org_invites (org_id);

-- ── Row-level security: service role only ────────────────────
ALTER TABLE email_outbox ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS email_outbox_service_all ON email_outbox;
CREATE POLICY email_outbox_service_all ON email_outbox FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

ALTER TABLE org_invites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS org_invites_service_all ON org_invites;
CREATE POLICY org_invites_service_all ON org_invites FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');
