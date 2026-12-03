-- 019_notifications.sql
-- Email notification for new chat messages.
--
-- Messages are written by the browser straight to the database, so the app
-- server never sees them. A trigger tells the app (a signed webhook call via
-- pg_net, which Supabase provides) that a message arrived, and the app sends
-- the email. Everything is a no-op until the two settings below are set, so
-- this migration is safe to apply before email is configured.

-- Outbound HTTP from the database (Supabase provides pg_net). Skipped on a plain
-- local Postgres where the extension does not exist; the trigger then does nothing.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_net') THEN
    CREATE EXTENSION IF NOT EXISTS pg_net;
  END IF;
END $$;

-- Per-user preferences (separate table: profiles are readable by other members).
CREATE TABLE IF NOT EXISTS notification_settings (
  user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email_messages boolean NOT NULL DEFAULT true,
  updated_at     timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE notification_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notification_settings_own" ON notification_settings;
CREATE POLICY "notification_settings_own" ON notification_settings
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

REVOKE ALL ON notification_settings FROM anon;
GRANT SELECT, INSERT, UPDATE ON notification_settings TO authenticated;

-- Deployment settings, readable only by the trigger (schema `private` has no grants).
CREATE TABLE IF NOT EXISTS private.app_settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);

-- After deploying, run once (see docs/DEPLOYMENT.md):
--   insert into private.app_settings values
--     ('app_url', 'https://your-domain'),
--     ('webhook_secret', '<same value as WEBHOOK_SECRET>')
--   on conflict (key) do update set value = excluded.value;

CREATE OR REPLACE FUNCTION public.notify_new_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  base_url text;
  secret text;
BEGIN
  -- Never let a notification problem block a message.
  BEGIN
    IF to_regnamespace('net') IS NULL THEN
      RETURN NEW; -- pg_net not available (e.g. a plain local Postgres)
    END IF;

    SELECT value INTO base_url FROM private.app_settings WHERE key = 'app_url';
    SELECT value INTO secret   FROM private.app_settings WHERE key = 'webhook_secret';
    IF base_url IS NULL OR secret IS NULL THEN
      RETURN NEW; -- not configured yet
    END IF;

    PERFORM net.http_post(
      url     := base_url || '/api/webhooks/message',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-webhook-secret', secret),
      body    := jsonb_build_object('message_id', NEW.id),
      timeout_milliseconds := 3000
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_new_message() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS notify_new_message ON messages;
CREATE TRIGGER notify_new_message
  AFTER INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION public.notify_new_message();
