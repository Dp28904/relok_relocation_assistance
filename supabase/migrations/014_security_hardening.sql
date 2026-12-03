-- 014_security_hardening.sql
-- Defence in depth for every endpoint. The Supabase anon key is public, so
-- anyone can call PostgREST and Supabase Auth directly and skip the app's
-- server actions. Everything here holds even for those direct calls.

-- =====================================================================
-- 1. RATE LIMITER (used by auth actions via the service role, and by SQL)
-- =====================================================================
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;

CREATE TABLE IF NOT EXISTS private.rate_limits (
  key          text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  hits         integer NOT NULL
);

-- Fixed-window counter. p_increment = false only peeks (used to check a
-- failed-login counter before attempting a login).
-- Returns allowed + seconds until the window resets.
CREATE OR REPLACE FUNCTION private.rate_limit_hit(
  p_key text, p_max integer, p_window_seconds integer, p_increment boolean DEFAULT true
)
RETURNS TABLE (allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, pg_temp
AS $$
DECLARE
  now_ts timestamptz := clock_timestamp();
  win interval := make_interval(secs => p_window_seconds);
  r private.rate_limits;
BEGIN
  IF p_increment THEN
    INSERT INTO private.rate_limits AS rl (key, window_start, hits)
    VALUES (p_key, now_ts, 1)
    ON CONFLICT (key) DO UPDATE SET
      hits         = CASE WHEN rl.window_start < now_ts - win THEN 1 ELSE rl.hits + 1 END,
      window_start = CASE WHEN rl.window_start < now_ts - win THEN now_ts ELSE rl.window_start END
    RETURNING * INTO r;

    -- Occasional cleanup of expired keys (about 1 call in 200).
    IF random() < 0.005 THEN
      DELETE FROM private.rate_limits WHERE window_start < now_ts - interval '1 day';
    END IF;

    RETURN QUERY SELECT r.hits <= p_max,
      CASE WHEN r.hits <= p_max THEN 0
           ELSE ceil(extract(epoch FROM (r.window_start + win - now_ts)))::int END;
  ELSE
    SELECT * INTO r FROM private.rate_limits WHERE key = p_key;
    IF NOT FOUND OR r.window_start < now_ts - win THEN
      RETURN QUERY SELECT true, 0;
    ELSE
      RETURN QUERY SELECT r.hits < p_max,
        CASE WHEN r.hits < p_max THEN 0
             ELSE ceil(extract(epoch FROM (r.window_start + win - now_ts)))::int END;
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.rate_limit_clear(p_key text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = private, pg_temp
AS $$ DELETE FROM private.rate_limits WHERE key = p_key $$;

-- Public wrappers for the app's server (service role only). If anon or
-- authenticated could call these, an attacker could burn a victim's login
-- counter and lock them out.
CREATE OR REPLACE FUNCTION public.rate_limit_hit(
  p_key text, p_max integer, p_window_seconds integer, p_increment boolean DEFAULT true
)
RETURNS TABLE (allowed boolean, retry_after_seconds integer)
LANGUAGE sql SECURITY DEFINER SET search_path = private, pg_temp
AS $$ SELECT * FROM private.rate_limit_hit(p_key, p_max, p_window_seconds, p_increment) $$;

CREATE OR REPLACE FUNCTION public.rate_limit_clear(p_key text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = private, pg_temp
AS $$ SELECT private.rate_limit_clear(p_key) $$;

REVOKE ALL ON FUNCTION private.rate_limit_hit(text, integer, integer, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.rate_limit_clear(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rate_limit_hit(text, integer, integer, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rate_limit_clear(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rate_limit_hit(text, integer, integer, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.rate_limit_clear(text) TO service_role;

-- =====================================================================
-- 2. ROLE + SUSPENSION IN THE ACCESS TOKEN (Custom Access Token Hook)
-- =====================================================================
-- Adds user_role and user_active claims from public.users (never from
-- user_metadata, which users can edit themselves). The app then checks admin
-- access and suspension from the verified JWT with no database query.
-- Enable it in Dashboard → Authentication → Hooks → Custom Access Token.
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  claims jsonb := event->'claims';
  u_role text;
  u_active boolean;
BEGIN
  SELECT role::text, is_active INTO u_role, u_active
  FROM public.users WHERE id = (event->>'user_id')::uuid;

  claims := jsonb_set(claims, '{user_role}', to_jsonb(COALESCE(u_role, 'tenant')));
  claims := jsonb_set(claims, '{user_active}', to_jsonb(COALESCE(u_active, true)));
  RETURN jsonb_set(event, '{claims}', claims);
END;
$$;

REVOKE ALL ON FUNCTION public.custom_access_token_hook(jsonb) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    GRANT USAGE ON SCHEMA public TO supabase_auth_admin;
    GRANT EXECUTE ON FUNCTION public.custom_access_token_hook(jsonb) TO supabase_auth_admin;
    GRANT SELECT (id, role, is_active) ON public.users TO supabase_auth_admin;
    DROP POLICY IF EXISTS "auth_admin_reads_roles" ON public.users;
    CREATE POLICY "auth_admin_reads_roles" ON public.users
      FOR SELECT TO supabase_auth_admin USING (true);
  END IF;
END $$;

-- =====================================================================
-- 3. ANONYMOUS ACCESS: deny by default
-- =====================================================================
-- Every page except the landing page requires sign-in, but the anon key
-- could read all profiles (phone, date of birth) and every listing's exact
-- address and coordinates straight from the API.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;
GRANT SELECT ON amenities TO anon;  -- harmless lookup list
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;

ALTER POLICY "profiles_select_public" ON profiles TO authenticated;
ALTER POLICY "properties_select_public_or_owner" ON properties TO authenticated;
ALTER POLICY "property_images_select_public_or_owner" ON property_images TO authenticated;
ALTER POLICY "property_amenities_select_public_or_owner" ON property_amenities TO authenticated;

-- =====================================================================
-- 4. COLUMN-LEVEL PRIVILEGES: users can only write the fields they own
-- =====================================================================
-- RLS decides WHICH rows; these grants decide WHICH columns.

-- users: rows come from the signup trigger; role/is_active change only via
-- the dashboard or service role.
REVOKE INSERT, UPDATE, DELETE ON users FROM authenticated;

-- profiles: phone is private, so other users can't select it. Rows come
-- from the signup trigger.
REVOKE SELECT, INSERT, UPDATE ON profiles FROM authenticated;
GRANT SELECT (id, user_id, full_name, bio, avatar_url, date_of_birth, gender, occupation,
              city, locality, created_at, updated_at, onboarded_at) ON profiles TO authenticated;
GRANT UPDATE (full_name, bio, avatar_url, phone, date_of_birth, gender, occupation,
              city, locality, onboarded_at) ON profiles TO authenticated;

-- properties: owners can't rewrite owner_id, id, created_at or updated_at.
REVOKE UPDATE ON properties FROM authenticated;
GRANT UPDATE (title, description, monthly_rent, security_deposit, maintenance_fee, property_type,
              address, locality, city, latitude, longitude, bedrooms, bathrooms, balcony, parking,
              furnished, size_sqft, available_from, gender_preference, smoking_allowed, pets_allowed,
              food_preference, status, deleted_at) ON properties TO authenticated;

-- messages: a participant could edit the CONTENT of the other person's
-- messages through messages_update_read_status. Only read_at is writable now.
REVOKE UPDATE ON messages FROM authenticated;
GRANT UPDATE (read_at) ON messages TO authenticated;
REVOKE DELETE ON messages FROM authenticated;

-- conversations / participants: created only by start_conversation(); the
-- last_message_at trigger is SECURITY DEFINER.
REVOKE INSERT, UPDATE, DELETE ON conversations FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON conversation_participants FROM authenticated;

-- reports: a reporter could insert a report that was already "resolved"
-- with fake moderator notes.
REVOKE INSERT, UPDATE ON reports FROM authenticated;
GRANT INSERT (reporter_id, target_type, target_id, reason, description) ON reports TO authenticated;
GRANT UPDATE (status, moderator_id, moderator_notes, resolved_at) ON reports TO authenticated; -- RLS: admins only

-- =====================================================================
-- 5. SIZE + FORMAT LIMITS IN THE DATABASE (not only in Zod)
-- =====================================================================
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_field_lengths;
ALTER TABLE profiles ADD CONSTRAINT profiles_field_lengths CHECK (
  char_length(full_name) BETWEEN 1 AND 100
  AND (bio IS NULL OR char_length(bio) <= 500)
  AND (occupation IS NULL OR char_length(occupation) <= 100)
  AND char_length(city) <= 100
  AND (locality IS NULL OR char_length(locality) <= 100)
  AND (phone IS NULL OR phone ~ '^\+?[0-9 ()-]{6,20}$')
  AND (avatar_url IS NULL OR (char_length(avatar_url) <= 500 AND avatar_url ~ '^https://'))
) NOT VALID;

ALTER TABLE properties DROP CONSTRAINT IF EXISTS properties_field_limits;
ALTER TABLE properties ADD CONSTRAINT properties_field_limits CHECK (
  char_length(title) BETWEEN 5 AND 150
  AND char_length(description) BETWEEN 20 AND 2000
  AND char_length(address) BETWEEN 5 AND 300
  AND monthly_rent <= 10000000
  AND security_deposit BETWEEN 0 AND 100000000
  AND (latitude IS NULL OR latitude BETWEEN -90 AND 90)
  AND (longitude IS NULL OR longitude BETWEEN -180 AND 180)
) NOT VALID;

-- Photos must live in this listing's folder of our own bucket.
ALTER TABLE property_images DROP CONSTRAINT IF EXISTS property_images_own_bucket;
ALTER TABLE property_images ADD CONSTRAINT property_images_own_bucket CHECK (
  url LIKE 'https://%/storage/v1/object/public/property-images/' || property_id::text || '/%'
) NOT VALID;

ALTER TABLE house_rules DROP CONSTRAINT IF EXISTS house_rules_field_lengths;
ALTER TABLE house_rules ADD CONSTRAINT house_rules_field_lengths CHECK (
  (chores IS NULL OR char_length(chores) <= 300)
  AND (additional_rules IS NULL OR pg_column_size(additional_rules) <= 4096)
) NOT VALID;

ALTER TABLE user_preferences DROP CONSTRAINT IF EXISTS user_preferences_ranges;
ALTER TABLE user_preferences ADD CONSTRAINT user_preferences_ranges CHECK (
  (budget_min IS NULL OR budget_min BETWEEN 0 AND 10000000)
  AND (budget_max IS NULL OR budget_max BETWEEN 0 AND 10000000)
  AND (guest_policy IS NULL OR char_length(guest_policy) <= 200)
) NOT VALID;

-- The signup trigger copies user-controlled metadata. Truncate it, so a
-- 10 KB "full_name" can't make signup fail against the limits above.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  avatar text := NEW.raw_user_meta_data->>'avatar_url';
BEGIN
  INSERT INTO public.users (id, email, role)
  VALUES (NEW.id, COALESCE(NEW.email, NEW.id::text || '@users.noemail'), 'tenant')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.profiles (user_id, full_name, avatar_url, city, locality)
  VALUES (
    NEW.id,
    left(COALESCE(
      NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''),
      NULLIF(btrim(NEW.raw_user_meta_data->>'name'), ''),
      'New User'), 100),
    CASE WHEN avatar ~ '^https://' AND char_length(avatar) <= 500 THEN avatar END,
    left(COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'city'), ''), 'Bengaluru'), 100),
    left(NULLIF(btrim(NEW.raw_user_meta_data->>'locality'), ''), 100)
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

-- =====================================================================
-- 6. ABUSE LIMITS FOR WRITES THAT BYPASS THE APP SERVER
-- =====================================================================
CREATE INDEX IF NOT EXISTS idx_messages_sender_created ON messages (sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_reporter_created ON reports (reporter_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_participants_user_created ON conversation_participants (user_id, created_at DESC);

-- Messages: 30 per minute per sender (browser inserts directly).
CREATE OR REPLACE FUNCTION public.enforce_message_rate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM messages
      WHERE sender_id = NEW.sender_id AND created_at > now() - interval '1 minute') >= 30 THEN
    RAISE EXCEPTION 'You''re sending messages too quickly. Please wait a moment.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS enforce_message_rate ON messages;
CREATE TRIGGER enforce_message_rate BEFORE INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION public.enforce_message_rate();

-- Reports: 20 per day per reporter (keeps the moderation queue usable).
CREATE OR REPLACE FUNCTION public.enforce_report_rate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM reports
      WHERE reporter_id = NEW.reporter_id AND created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'You''ve sent a lot of reports today. Please try again tomorrow.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS enforce_report_rate ON reports;
CREATE TRIGGER enforce_report_rate BEFORE INSERT ON reports
  FOR EACH ROW EXECUTE FUNCTION public.enforce_report_rate();

-- New conversations: 30 per hour per user (stops mass cold-messaging).
-- Reopening an existing conversation doesn't count.
CREATE OR REPLACE FUNCTION public.enforce_conversation_rate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.user_id = auth.uid() AND (
    SELECT count(*) FROM conversation_participants
    WHERE user_id = NEW.user_id AND created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'You''ve started a lot of new chats. Please try again later.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS enforce_conversation_rate ON conversation_participants;
CREATE TRIGGER enforce_conversation_rate BEFORE INSERT ON conversation_participants
  FOR EACH ROW EXECUTE FUNCTION public.enforce_conversation_rate();

-- Listings: 10 new listings per day per owner (direct inserts included).
CREATE INDEX IF NOT EXISTS idx_properties_owner_created ON properties (owner_id, created_at DESC);
CREATE OR REPLACE FUNCTION public.enforce_listing_rate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM properties
      WHERE owner_id = NEW.owner_id AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'You can post up to 10 listings per day.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS enforce_listing_rate ON properties;
CREATE TRIGGER enforce_listing_rate BEFORE INSERT ON properties
  FOR EACH ROW EXECUTE FUNCTION public.enforce_listing_rate();
REVOKE EXECUTE ON FUNCTION public.enforce_listing_rate() FROM PUBLIC, anon, authenticated;

-- Trigger functions are not meant to be called directly.
REVOKE EXECUTE ON FUNCTION public.enforce_message_rate() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_report_rate() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_conversation_rate() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;
