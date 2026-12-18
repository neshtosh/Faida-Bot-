-- =====================================================================
-- Faida Supabase Migration — 11_org_onboarding.sql
-- Run order: 12 (after 10_programme_enquiries.sql)
--
-- Organisations sign themselves up, and their staff sign in with Supabase
-- Auth (docs/PILOT.md §14.1):
--   1. "Tell us about your programme" (/tell-us) calls the Edge Function
--      submit-enquiry. It creates the organisation (status 'pending'), its
--      admin (org_members, not yet linked to a Supabase user), a draft
--      programme, and an invite in org_invites due 5–10 minutes later.
--   2. pg_cron (migration 12) calls the Edge Function send-due-invites every
--      minute. It sends each due invite with Supabase Auth's invite email
--      (auth.admin.inviteUserByEmail, through the project's SMTP) and links
--      the new Supabase user to the staff member.
--   3. The link lets them choose a password; the organisation becomes 'active'.
-- Faida staff can send an invite now, hold it, send a new one, and suspend,
-- reactivate or delete an organisation (Edge Function faida-admin).
--
-- The form's answers become the organisation's profile (organisations.profile).
-- Access: service role only, like every other table; Edge Functions use it.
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

-- ── Staff: Supabase Auth users ───────────────────────────────
-- password_hash is only kept for accounts made before Supabase Auth; they move
-- over the first time they sign in (Edge Function org-workspace, legacy_sign_in).
ALTER TABLE org_members ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE org_members ADD COLUMN IF NOT EXISTS auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS org_members_auth_user_idx ON org_members (auth_user_id) WHERE auth_user_id IS NOT NULL;

-- ── Invites ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS org_invites (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id           UUID NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  member_id        UUID NOT NULL REFERENCES org_members(id) ON DELETE CASCADE,
  kind             TEXT NOT NULL DEFAULT 'org_invite' CHECK (kind IN ('org_invite', 'team_invite')),
  status           TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'held', 'sent', 'accepted', 'failed', 'cancelled')),
  send_after       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  meta             JSONB NOT NULL DEFAULT '{}'::jsonb,   -- extra words for the email, e.g. who added a team member
  attempts         INTEGER NOT NULL DEFAULT 0,
  error            TEXT,
  sent_at          TIMESTAMPTZ,
  accepted_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS org_invites_due_idx ON org_invites (status, send_after);
CREATE INDEX IF NOT EXISTS org_invites_org_idx ON org_invites (org_id);

ALTER TABLE org_invites ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS org_invites_service_all ON org_invites;
CREATE POLICY org_invites_service_all ON org_invites FOR ALL
  USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');
