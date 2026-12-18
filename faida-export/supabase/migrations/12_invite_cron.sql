-- =====================================================================
-- Faida Supabase Migration — 12_invite_cron.sql
-- Run order: 13 (after 11_org_onboarding.sql)
--
-- Every minute, if an invite is due, calls the Edge Function
-- send-due-invites. That's how an organisation's invite goes out 5–10
-- minutes after the form, with nobody having to act.
--
-- BEFORE running this, store two secrets in Supabase Vault (SQL editor):
--
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1', 'faida_functions_url');
--   select vault.create_secret('<the same value as FAIDA_FUNCTIONS_SECRET>', 'faida_functions_secret');
--
-- FAIDA_FUNCTIONS_SECRET is the Edge Functions' secret for internal calls
-- (supabase secrets set FAIDA_FUNCTIONS_SECRET=...). See docs/PILOT.md §14.1.
-- Safe to run again: the job is replaced, not duplicated.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'faida-send-due-invites') THEN
    PERFORM cron.unschedule('faida-send-due-invites');
  END IF;
END $$;

SELECT cron.schedule(
  'faida-send-due-invites',
  '* * * * *',
  $job$
    SELECT net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'faida_functions_url') || '/send-due-invites',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-faida-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'faida_functions_secret')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 20000
    )
    WHERE EXISTS (
      SELECT 1 FROM public.org_invites i JOIN public.organisations o ON o.id = i.org_id
      WHERE i.status = 'scheduled' AND i.send_after <= NOW() AND o.status <> 'suspended'
    );
  $job$
);
