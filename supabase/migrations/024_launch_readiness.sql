-- 024_launch_readiness.sql
-- What a real first month needs, on top of the core product:
--
--   1. Listing freshness   listings expire after 30 days unless the owner confirms them, with a
--                          reminder first; "Mark as rented"; a daily job function.
--   2. Notifications       one switch for the emails about requests, reminders and report outcomes.
--   3. Appeals             a suspended person can ask for a review without being able to sign in.
--   4. Feedback            members can tell us what is broken or missing.
--   5. Staff               a moderator role (handles reports, listings and appeals, but sees no
--                          analytics, cannot export data and cannot manage staff), and two-step
--                          verification (TOTP) required for every admin and moderator.
--   6. Edge-case fix       a suspended member could keep sending chat messages until their token expired.
--
-- Two-step verification is enforced HERE, in the database, not only in the app: the anon key is
-- public, so an attacker holding a stolen admin password could otherwise call the admin functions
-- straight through the API with a one-factor session. is_admin() and is_staff() now also require the
-- session to be "aal2" (a TOTP code was entered). To switch it off on a development project:
--   insert into private.app_settings values ('require_staff_mfa','off')
--     on conflict (key) do update set value = excluded.value;

-- ---------------------------------------------------------------------------
-- 1. Listing freshness
-- ---------------------------------------------------------------------------
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS last_confirmed_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS renew_reminded_at timestamptz,
  ADD COLUMN IF NOT EXISTS auto_paused_at    timestamptz,
  ADD COLUMN IF NOT EXISTS filled_at         timestamptz;

COMMENT ON COLUMN public.properties.last_confirmed_at IS 'When the owner last said the place is still available. Listings not confirmed for 30 days are paused.';
COMMENT ON COLUMN public.properties.filled_at         IS 'Set when the owner marks the place as rented (the listing is then paused).';

-- Making a listing live again counts as confirming it, and a live listing is not "rented".
CREATE OR REPLACE FUNCTION public.reset_listing_freshness()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status = 'active' AND OLD.status IS DISTINCT FROM 'active' THEN
    NEW.last_confirmed_at := now();
    NEW.renew_reminded_at := NULL;
    NEW.auto_paused_at    := NULL;
    NEW.filled_at         := NULL;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reset_listing_freshness() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS reset_listing_freshness ON public.properties;
CREATE TRIGGER reset_listing_freshness BEFORE UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.reset_listing_freshness();

-- The owner's two buttons. Column grants stop owners writing these columns directly,
-- and this function checks that the listing is theirs and not deleted.
CREATE OR REPLACE FUNCTION public.set_listing_lifecycle(p_id uuid, p_action text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
  row_status property_status;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  IF p_action NOT IN ('renew', 'rented') THEN RAISE EXCEPTION 'Unknown action'; END IF;

  SELECT status INTO row_status FROM properties WHERE id = p_id AND owner_id = uid AND deleted_at IS NULL;
  IF NOT FOUND OR row_status = 'deleted' THEN RAISE EXCEPTION 'Listing not found' USING ERRCODE = 'PGRST'; END IF;

  IF p_action = 'renew' THEN
    UPDATE properties
       SET status = 'active', last_confirmed_at = now(), renew_reminded_at = NULL, auto_paused_at = NULL, filled_at = NULL
     WHERE id = p_id;
  ELSE
    UPDATE properties SET status = 'paused', filled_at = now(), auto_paused_at = NULL WHERE id = p_id;
  END IF;
  RETURN jsonb_build_object('id', p_id, 'action', p_action);
END;
$$;
REVOKE ALL ON FUNCTION public.set_listing_lifecycle(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_listing_lifecycle(uuid, text) TO authenticated;

-- The daily job (called by the app's cron route with the service key). Pauses listings that were
-- not confirmed for p_expire_days, and reminds owners p_remind_days before that. Returns who to
-- email, so the app does not need a second query. Safe to run twice: each listing is handled once.
CREATE OR REPLACE FUNCTION public.run_listing_freshness(p_expire_days integer DEFAULT 30, p_remind_days integer DEFAULT 7)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  expired  jsonb;
  reminded jsonb;
BEGIN
  IF p_expire_days < 2 OR p_remind_days < 1 OR p_remind_days >= p_expire_days THEN
    RAISE EXCEPTION 'Invalid periods';
  END IF;

  WITH paused AS (
    UPDATE properties
       SET status = 'paused', auto_paused_at = now()
     WHERE status = 'active' AND deleted_at IS NULL
       AND last_confirmed_at < now() - make_interval(days => p_expire_days)
    RETURNING id, owner_id, title
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'title', p.title, 'email', u.email,
           'send', (u.is_active AND coalesce(ns.email_updates, true) AND u.email NOT LIKE '%@users.noemail'))), '[]'::jsonb)
    INTO expired
  FROM paused p JOIN users u ON u.id = p.owner_id LEFT JOIN notification_settings ns ON ns.user_id = p.owner_id;

  WITH due AS (
    UPDATE properties
       SET renew_reminded_at = now()
     WHERE status = 'active' AND deleted_at IS NULL AND renew_reminded_at IS NULL
       AND last_confirmed_at < now() - make_interval(days => p_expire_days - p_remind_days)
    RETURNING id, owner_id, title
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', d.id, 'title', d.title, 'email', u.email,
           'send', (u.is_active AND coalesce(ns.email_updates, true) AND u.email NOT LIKE '%@users.noemail'))), '[]'::jsonb)
    INTO reminded
  FROM due d JOIN users u ON u.id = d.owner_id LEFT JOIN notification_settings ns ON ns.user_id = d.owner_id;

  RETURN jsonb_build_object('expired', expired, 'reminded', reminded);
END;
$$;
REVOKE ALL ON FUNCTION public.run_listing_freshness(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_listing_freshness(integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Notification switch for non-chat emails
-- ---------------------------------------------------------------------------
ALTER TABLE public.notification_settings ADD COLUMN IF NOT EXISTS email_updates boolean NOT NULL DEFAULT true;

-- ---------------------------------------------------------------------------
-- 3. Staff: moderator flag and two-step verification
-- ---------------------------------------------------------------------------
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_moderator boolean NOT NULL DEFAULT false;

-- Only admins (or the service key) may change who is a moderator, like role and is_active.
CREATE OR REPLACE FUNCTION public.protect_user_privileged_columns()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       AND NOT (current_setting('relok.account_switch', true) = 'on'
                AND OLD.role IN ('tenant', 'owner') AND NEW.role IN ('tenant', 'owner')) THEN
      RAISE EXCEPTION 'Only admins can change a user role';
    END IF;
    IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      RAISE EXCEPTION 'Only admins can change account status';
    END IF;
    IF NEW.is_moderator IS DISTINCT FROM OLD.is_moderator THEN
      RAISE EXCEPTION 'Only admins can change moderators';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- True when staff two-step verification is switched off (development) or this session passed it.
-- The setting is missing on purpose in production: the default is ON.
CREATE OR REPLACE FUNCTION public.mfa_satisfied()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, private AS $$
  SELECT coalesce((SELECT value FROM private.app_settings WHERE key = 'require_staff_mfa'), 'on') = 'off'
      OR coalesce(auth.jwt() ->> 'aal', '') = 'aal2';
$$;
REVOKE ALL ON FUNCTION public.mfa_satisfied() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mfa_satisfied() TO authenticated;

-- plpgsql so the settings lookup only runs for people who are admins at all.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public STABLE AS $$
DECLARE r boolean;
BEGIN
  SELECT (role = 'admin') INTO r FROM users WHERE id = auth.uid();
  IF NOT coalesce(r, false) THEN RETURN false; END IF;
  RETURN public.mfa_satisfied();
END;
$$;

-- Admins and moderators: the people who may work the moderation queue.
CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public STABLE AS $$
DECLARE r boolean;
BEGIN
  SELECT (role = 'admin' OR is_moderator) INTO r FROM users WHERE id = auth.uid();
  IF NOT coalesce(r, false) THEN RETURN false; END IF;
  RETURN public.mfa_satisfied();
END;
$$;
REVOKE ALL ON FUNCTION public.is_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated;

-- The sign-in token carries the moderator flag too (when the access-token hook is on).
CREATE OR REPLACE FUNCTION public.custom_access_token_hook(event jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $$
DECLARE
  claims jsonb := event->'claims';
  u_role text;
  u_active boolean;
  u_mod boolean;
BEGIN
  SELECT role::text, is_active, is_moderator INTO u_role, u_active, u_mod
  FROM public.users WHERE id = (event->>'user_id')::uuid;

  claims := jsonb_set(claims, '{user_role}', to_jsonb(COALESCE(u_role, 'tenant')));
  claims := jsonb_set(claims, '{user_active}', to_jsonb(COALESCE(u_active, true)));
  claims := jsonb_set(claims, '{user_mod}', to_jsonb(COALESCE(u_mod, false)));
  RETURN jsonb_set(event, '{claims}', claims);
END;
$$;
REVOKE ALL ON FUNCTION public.custom_access_token_hook(jsonb) FROM PUBLIC, anon, authenticated;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    GRANT EXECUTE ON FUNCTION public.custom_access_token_hook(jsonb) TO supabase_auth_admin;
    GRANT SELECT (id, role, is_active, is_moderator) ON public.users TO supabase_auth_admin;
  END IF;
END $$;

-- Reports: moderators can read and update them too.
DROP POLICY IF EXISTS "reports_select_own_or_admin" ON public.reports;
DROP POLICY IF EXISTS "reports_select_own_or_staff" ON public.reports;
CREATE POLICY "reports_select_own_or_staff" ON public.reports
  FOR SELECT TO authenticated USING (reporter_id = auth.uid() OR public.is_staff());
DROP POLICY IF EXISTS "reports_update_admin_only" ON public.reports;
DROP POLICY IF EXISTS "reports_update_staff" ON public.reports;
CREATE POLICY "reports_update_staff" ON public.reports
  FOR UPDATE TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());

ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS reporter_notified_at timestamptz;
-- Bug fix: the table has had an "updated_at" trigger since migration 005 but never the column,
-- so every attempt to resolve, dismiss or reopen a report failed with: record "new" has no field "updated_at".
ALTER TABLE public.reports ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Audit log: moderators write to it as well; only admins read it.
ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_action_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK (action IN (
  'suspend_user', 'restore_user', 'hide_listing', 'show_listing', 'report_status',
  'make_moderator', 'remove_moderator', 'export_data', 'appeal_granted', 'appeal_declined'));
ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_target_type_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_target_type_check CHECK (target_type IN ('user', 'listing', 'report', 'appeal'));
DROP POLICY IF EXISTS "admin_audit_insert_admin" ON public.admin_audit;
DROP POLICY IF EXISTS "admin_audit_insert_staff" ON public.admin_audit;
CREATE POLICY "admin_audit_insert_staff" ON public.admin_audit
  FOR INSERT TO authenticated WITH CHECK (public.is_staff() AND admin_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 4. Appeals (from people who cannot sign in) and feedback (from members)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.appeals (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  message       text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 1500),
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'granted', 'declined')),
  decision_note text CHECK (decision_note IS NULL OR char_length(decision_note) <= 500),
  decided_by    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  decided_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
-- One open appeal per person: sending again while one is waiting changes nothing.
CREATE UNIQUE INDEX IF NOT EXISTS idx_appeals_one_open ON public.appeals (user_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_appeals_status_created ON public.appeals (status, created_at DESC);

ALTER TABLE public.appeals ENABLE ROW LEVEL SECURITY;
-- Appeals are written by the app with the service key (the person is signed out), never by a member.
DROP POLICY IF EXISTS "appeals_select_staff" ON public.appeals;
CREATE POLICY "appeals_select_staff" ON public.appeals FOR SELECT TO authenticated USING (public.is_staff());
DROP POLICY IF EXISTS "appeals_update_staff" ON public.appeals;
CREATE POLICY "appeals_update_staff" ON public.appeals FOR UPDATE TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());
REVOKE ALL ON public.appeals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.appeals TO authenticated;
GRANT UPDATE (status, decision_note, decided_by, decided_at) ON public.appeals TO authenticated;

CREATE TABLE IF NOT EXISTS public.feedback (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  category   text NOT NULL CHECK (category IN ('problem', 'idea', 'other')),
  message    text NOT NULL CHECK (char_length(message) BETWEEN 5 AND 2000),
  page       text CHECK (page IS NULL OR char_length(page) <= 200),
  status     text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'done')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_feedback_status_created ON public.feedback (status, created_at DESC);

ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "feedback_insert_own" ON public.feedback;
CREATE POLICY "feedback_insert_own" ON public.feedback FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND public.is_user_active(auth.uid()));
DROP POLICY IF EXISTS "feedback_select_staff" ON public.feedback;
CREATE POLICY "feedback_select_staff" ON public.feedback FOR SELECT TO authenticated USING (public.is_staff());
DROP POLICY IF EXISTS "feedback_update_staff" ON public.feedback;
CREATE POLICY "feedback_update_staff" ON public.feedback FOR UPDATE TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());
REVOKE ALL ON public.feedback FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.feedback TO authenticated;
GRANT INSERT (user_id, category, message, page) ON public.feedback TO authenticated;
GRANT UPDATE (status) ON public.feedback TO authenticated;

-- 20 pieces of feedback a day per person (direct API calls included).
CREATE OR REPLACE FUNCTION public.enforce_feedback_rate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (SELECT count(*) FROM feedback WHERE user_id = NEW.user_id AND created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'You''ve sent a lot of feedback today. Thank you, please try again tomorrow.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.enforce_feedback_rate() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS enforce_feedback_rate ON public.feedback;
CREATE TRIGGER enforce_feedback_rate BEFORE INSERT ON public.feedback
  FOR EACH ROW EXECUTE FUNCTION public.enforce_feedback_rate();

-- ---------------------------------------------------------------------------
-- 5. Edge case: a suspended member could keep chatting until their token expired
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "messages_insert_participant" ON public.messages;
CREATE POLICY "messages_insert_participant" ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND public.is_user_active(auth.uid())
    AND public.can_access_conversation(conversation_id)
    AND NOT public.conversation_has_block(conversation_id)
  );

-- ---------------------------------------------------------------------------
-- 6. Admin lists: moderators may use the member and listing lists
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.admin_list_users(text, text, text, integer, integer);
CREATE OR REPLACE FUNCTION public.admin_list_users(
  p_kind   text DEFAULT 'all',      -- all | tenant | owner | admin | moderator
  p_status text DEFAULT 'all',      -- all | active | suspended
  p_search text DEFAULT NULL,
  p_limit  integer DEFAULT 51,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid, email text, name text, city text, role user_role, kind text,
  is_active boolean, is_moderator boolean, created_at timestamptz, onboarded boolean,
  listings bigint, open_reports bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  pat text;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('all', 'tenant', 'owner', 'admin', 'moderator') THEN
    RAISE EXCEPTION 'Invalid member type';
  END IF;
  IF p_status NOT IN ('all', 'active', 'suspended') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;

  pat := CASE WHEN nullif(btrim(p_search), '') IS NULL THEN NULL
         ELSE '%' || replace(replace(replace(btrim(p_search), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%' END;

  RETURN QUERY
  SELECT x.id, x.email, x.name, x.city, x.role, x.kind, x.is_active, x.is_moderator, x.created_at, x.onboarded, x.listings, x.open_reports
  FROM (
    SELECT u.id, u.email::text AS email, p.full_name::text AS name, p.city::text AS city, u.role,
           (CASE WHEN u.role = 'admin' THEN 'admin'
                 WHEN u.role = 'owner' OR EXISTS (SELECT 1 FROM properties pr WHERE pr.owner_id = u.id AND pr.status <> 'deleted') THEN 'owner'
                 ELSE 'tenant' END)::text AS kind,
           u.is_active, u.is_moderator, u.created_at, (p.onboarded_at IS NOT NULL) AS onboarded,
           (SELECT count(*) FROM properties pr WHERE pr.owner_id = u.id AND pr.status <> 'deleted') AS listings,
           (SELECT count(*) FROM reports r WHERE r.target_type = 'user' AND r.target_id = u.id AND r.status IN ('open', 'in_review')) AS open_reports
    FROM users u
    LEFT JOIN profiles p ON p.user_id = u.id
  ) x
  WHERE (p_kind = 'all' OR (p_kind = 'moderator' AND x.is_moderator) OR (p_kind <> 'moderator' AND x.kind = p_kind))
    AND (p_status = 'all' OR (p_status = 'active') = x.is_active)
    AND (pat IS NULL OR x.email ILIKE pat OR x.name ILIKE pat)
  ORDER BY x.created_at DESC
  LIMIT least(greatest(p_limit, 1), 101) OFFSET greatest(p_offset, 0);
END;
$$;

DROP FUNCTION IF EXISTS public.admin_list_listings(text, text, integer, integer);
CREATE OR REPLACE FUNCTION public.admin_list_listings(
  p_status text DEFAULT 'all',      -- all | live | paused | rented | expired | deleted | hidden
  p_search text DEFAULT NULL,
  p_limit  integer DEFAULT 51,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid, title text, city text, locality text, property_type text, monthly_rent integer,
  status text, moderation_hidden boolean, created_at timestamptz,
  owner_id uuid, owner_name text, owner_email text,
  photos bigint, saves bigint, open_reports bigint,
  filled_at timestamptz, auto_paused_at timestamptz, last_confirmed_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  pat text;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('all', 'live', 'paused', 'rented', 'expired', 'deleted', 'hidden') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;

  pat := CASE WHEN nullif(btrim(p_search), '') IS NULL THEN NULL
         ELSE '%' || replace(replace(replace(btrim(p_search), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%' END;

  RETURN QUERY
  SELECT pr.id, pr.title, pr.city, pr.locality, pr.property_type::text, pr.monthly_rent,
         pr.status::text, pr.moderation_hidden, pr.created_at,
         pr.owner_id, op.full_name::text, ou.email::text,
         (SELECT count(*) FROM property_images i WHERE i.property_id = pr.id),
         (SELECT count(*) FROM favorites f WHERE f.property_id = pr.id),
         (SELECT count(*) FROM reports r WHERE r.target_type = 'listing' AND r.target_id = pr.id AND r.status IN ('open', 'in_review')),
         pr.filled_at, pr.auto_paused_at, pr.last_confirmed_at
  FROM properties pr
  LEFT JOIN users ou ON ou.id = pr.owner_id
  LEFT JOIN profiles op ON op.user_id = pr.owner_id
  WHERE (p_status = 'all'
         OR (p_status = 'live'    AND pr.status = 'active' AND NOT pr.moderation_hidden)
         OR (p_status = 'paused'  AND pr.status = 'paused')
         OR (p_status = 'rented'  AND pr.status = 'paused' AND pr.filled_at IS NOT NULL)
         OR (p_status = 'expired' AND pr.status = 'paused' AND pr.auto_paused_at IS NOT NULL AND pr.filled_at IS NULL)
         OR (p_status = 'deleted' AND pr.status = 'deleted')
         OR (p_status = 'hidden'  AND pr.moderation_hidden AND pr.status <> 'deleted'))
    AND (pat IS NULL OR pr.title ILIKE pat OR pr.locality ILIKE pat OR op.full_name ILIKE pat OR ou.email::text ILIKE pat)
  ORDER BY pr.created_at DESC
  LIMIT least(greatest(p_limit, 1), 101) OFFSET greatest(p_offset, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_users(text, text, text, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_listings(text, text, integer, integer)    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_users(text, text, text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_listings(text, text, integer, integer)    TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Dashboard: now also counts rented / expired listings, moderators, appeals and feedback
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_dashboard()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today  date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  result jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  WITH
  listers AS (
    SELECT DISTINCT owner_id FROM properties WHERE status <> 'deleted'
  ),
  people AS (
    SELECT u.id, u.is_active, u.is_moderator, u.created_at, u.role,
           CASE WHEN u.role = 'admin' THEN 'admin'
                WHEN u.role = 'owner' OR l.owner_id IS NOT NULL THEN 'owner'
                ELSE 'tenant' END AS kind,
           p.city, p.onboarded_at
    FROM users u
    LEFT JOIN profiles p ON p.user_id = u.id
    LEFT JOIN listers l ON l.owner_id = u.id
  ),
  member_stats AS (
    SELECT jsonb_build_object(
      'total',             count(*),
      'tenants',           count(*) FILTER (WHERE kind = 'tenant' AND is_active),
      'owners',            count(*) FILTER (WHERE kind = 'owner' AND is_active),
      'admins',            count(*) FILTER (WHERE kind = 'admin'),
      'moderators',        count(*) FILTER (WHERE is_moderator),
      'suspended',         count(*) FILTER (WHERE NOT is_active),
      'tenants_suspended', count(*) FILTER (WHERE kind = 'tenant' AND NOT is_active),
      'owners_suspended',  count(*) FILTER (WHERE kind = 'owner' AND NOT is_active),
      'new_7d',            count(*) FILTER (WHERE kind <> 'admin' AND created_at >= now() - interval '7 days'),
      'prev_7d',           count(*) FILTER (WHERE kind <> 'admin' AND created_at >= now() - interval '14 days' AND created_at < now() - interval '7 days'),
      'new_30d',           count(*) FILTER (WHERE kind <> 'admin' AND created_at >= now() - interval '30 days'),
      'onboarded',         count(*) FILTER (WHERE kind <> 'admin' AND onboarded_at IS NOT NULL),
      'not_onboarded',     count(*) FILTER (WHERE kind <> 'admin' AND onboarded_at IS NULL)
    ) AS j FROM people
  ),
  listing_stats AS (
    SELECT jsonb_build_object(
      'live',    count(*) FILTER (WHERE status = 'active' AND NOT moderation_hidden),
      'paused',  count(*) FILTER (WHERE status = 'paused'),
      'deleted', count(*) FILTER (WHERE status = 'deleted'),
      'hidden',  count(*) FILTER (WHERE moderation_hidden AND status <> 'deleted'),
      'rented',  count(*) FILTER (WHERE status = 'paused' AND filled_at IS NOT NULL),
      'expired', count(*) FILTER (WHERE status = 'paused' AND auto_paused_at IS NOT NULL AND filled_at IS NULL),
      'expiring_soon', count(*) FILTER (WHERE status = 'active' AND renew_reminded_at IS NOT NULL),
      'total',   count(*),
      'new_7d',  count(*) FILTER (WHERE created_at >= now() - interval '7 days'),
      'prev_7d', count(*) FILTER (WHERE created_at >= now() - interval '14 days' AND created_at < now() - interval '7 days')
    ) AS j FROM properties
  ),
  report_stats AS (
    SELECT jsonb_build_object(
      'open',        count(*) FILTER (WHERE status = 'open'),
      'in_review',   count(*) FILTER (WHERE status = 'in_review'),
      'resolved',    count(*) FILTER (WHERE status = 'resolved'),
      'rejected',    count(*) FILTER (WHERE status = 'rejected'),
      'total',       count(*),
      'pending_listing', count(*) FILTER (WHERE status IN ('open', 'in_review') AND target_type = 'listing'),
      'pending_user',    count(*) FILTER (WHERE status IN ('open', 'in_review') AND target_type = 'user'),
      'oldest_pending',  min(created_at) FILTER (WHERE status IN ('open', 'in_review')),
      'avg_resolution_hours',
        round((avg(extract(epoch FROM (resolved_at - created_at))) FILTER (WHERE resolved_at IS NOT NULL) / 3600)::numeric, 1),
      'new_7d',      count(*) FILTER (WHERE created_at >= now() - interval '7 days')
    ) AS j FROM reports
  ),
  report_reasons AS (
    SELECT coalesce(jsonb_object_agg(reason, n), '{}'::jsonb) AS j
    FROM (SELECT reason::text AS reason, count(*) AS n FROM reports GROUP BY 1) r
  ),
  engagement AS (
    SELECT jsonb_build_object(
      'conversations',    (SELECT count(*) FROM conversations),
      'conversations_7d', (SELECT count(*) FROM conversations WHERE created_at >= now() - interval '7 days'),
      'messages',         (SELECT count(*) FROM messages),
      'messages_7d',      (SELECT count(*) FROM messages WHERE created_at >= now() - interval '7 days'),
      'favorites',        (SELECT count(*) FROM favorites),
      'chatters_7d',      (SELECT count(DISTINCT sender_id) FROM messages WHERE created_at >= now() - interval '7 days')
    ) AS j
  ),
  city_stats AS (
    SELECT c.city,
      (SELECT count(*) FROM people x WHERE x.city = c.city AND x.kind <> 'admin') AS members,
      (SELECT count(*) FROM properties q WHERE q.city = c.city AND q.status = 'active' AND NOT q.moderation_hidden) AS live_listings,
      (SELECT round(avg(q.monthly_rent)) FROM properties q WHERE q.city = c.city AND q.status = 'active' AND NOT q.moderation_hidden) AS avg_rent
    FROM (SELECT city FROM profiles WHERE city IS NOT NULL UNION SELECT city FROM properties) c
  ),
  type_stats AS (
    SELECT property_type::text AS type, count(*) AS count, round(avg(monthly_rent)) AS avg_rent
    FROM properties WHERE status = 'active' AND NOT moderation_hidden GROUP BY 1
  ),
  area_stats AS (
    SELECT city, locality, count(*) AS count
    FROM properties
    WHERE status = 'active' AND NOT moderation_hidden AND locality IS NOT NULL
    GROUP BY 1, 2 ORDER BY count(*) DESC, locality LIMIT 8
  ),
  days AS (
    SELECT (today - n) AS d FROM generate_series(0, 29) AS n
  ),
  daily AS (
    SELECT jsonb_agg(jsonb_build_object(
             'day', days.d::text,
             'members',  coalesce(m.n, 0),
             'listings', coalesce(l.n, 0),
             'messages', coalesce(g.n, 0)
           ) ORDER BY days.d) AS j
    FROM days
    LEFT JOIN (SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*) AS n
               FROM users WHERE role <> 'admin' AND created_at >= now() - interval '32 days' GROUP BY 1) m ON m.d = days.d
    LEFT JOIN (SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*) AS n
               FROM properties WHERE created_at >= now() - interval '32 days' GROUP BY 1) l ON l.d = days.d
    LEFT JOIN (SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*) AS n
               FROM messages WHERE created_at >= now() - interval '32 days' GROUP BY 1) g ON g.d = days.d
  ),
  funnel AS (
    SELECT jsonb_build_object(
      'signed_up',    (SELECT count(*) FROM users WHERE role <> 'admin'),
      'onboarded',    (SELECT count(*) FROM profiles p JOIN users u ON u.id = p.user_id WHERE u.role <> 'admin' AND p.onboarded_at IS NOT NULL),
      'posted_room',  (SELECT count(DISTINCT owner_id) FROM properties),
      'sent_message', (SELECT count(DISTINCT sender_id) FROM messages)
    ) AS j
  ),
  recent AS (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'id', x.id, 'action', x.action, 'target_type', x.target_type, 'target_id', x.target_id,
             'target_label', x.target_label, 'note', x.note, 'admin_name', x.admin_name, 'created_at', x.created_at
           ) ORDER BY x.created_at DESC), '[]'::jsonb) AS j
    FROM (
      SELECT a.id, a.action, a.target_type, a.target_id, a.note, a.created_at,
             ap.full_name AS admin_name,
             CASE a.target_type
               WHEN 'user'    THEN (SELECT email::text FROM users WHERE id = a.target_id)
               WHEN 'listing' THEN (SELECT title FROM properties WHERE id = a.target_id)
               ELSE NULL END AS target_label
      FROM admin_audit a
      LEFT JOIN profiles ap ON ap.user_id = a.admin_id
      ORDER BY a.created_at DESC LIMIT 10
    ) x
  )
  SELECT jsonb_build_object(
    'generated_at',   now(),
    'members',        (SELECT j FROM member_stats),
    'listings',       (SELECT j FROM listing_stats),
    'reports',        (SELECT j FROM report_stats),
    'report_reasons', (SELECT j FROM report_reasons),
    'engagement',     (SELECT j FROM engagement),
    'by_city',        (SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.members DESC), '[]'::jsonb) FROM city_stats c),
    'by_type',        (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.count DESC), '[]'::jsonb) FROM type_stats t),
    'top_areas',      (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) FROM area_stats a),
    'daily',          (SELECT j FROM daily),
    'funnel',         (SELECT j FROM funnel),
    'inbox',          jsonb_build_object(
                        'appeals_open', (SELECT count(*) FROM appeals WHERE status = 'open'),
                        'feedback_new', (SELECT count(*) FROM feedback WHERE status = 'new')),
    'recent_actions', (SELECT j FROM recent)
  ) INTO result;

  RETURN result;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7b. Edge case: an owner deletes a listing that people said they live in
-- ---------------------------------------------------------------------------
-- Before: the tenant's profile kept showing the dead place (with a broken link), the request could
-- never be answered (the owner's dashboard hides deleted places), and every dead pending request
-- counted towards the limit of 5 open requests, so a tenant could end up unable to ask again.
CREATE OR REPLACE FUNCTION public.end_residencies_of_deleted_listing()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE property_residents
     SET status = 'ended', ended_at = now(), show_on_listing = false
   WHERE property_id = NEW.id AND status IN ('pending', 'active');
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.end_residencies_of_deleted_listing() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS end_residencies_on_delete ON public.properties;
CREATE TRIGGER end_residencies_on_delete AFTER UPDATE OF status ON public.properties
  FOR EACH ROW WHEN (NEW.status = 'deleted' AND OLD.status IS DISTINCT FROM 'deleted')
  EXECUTE FUNCTION public.end_residencies_of_deleted_listing();

-- Anything already stranded by an earlier deletion is cleaned up once.
UPDATE public.property_residents r
   SET status = 'ended', ended_at = now(), show_on_listing = false
  FROM public.properties p
 WHERE p.id = r.property_id AND p.status = 'deleted' AND r.status IN ('pending', 'active');

-- And "where I live" never lists a deleted place, whatever its state.
CREATE OR REPLACE FUNCTION public.my_residences()
RETURNS TABLE (id uuid, property_id uuid, title text, city text, locality text, owner_name text,
               status text, move_in date, lease_end date, show_on_listing boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT r.id, r.property_id, p.title, p.city, p.locality, op.full_name::text,
         r.status, r.move_in, r.lease_end, r.show_on_listing
  FROM property_residents r
  JOIN properties p ON p.id = r.property_id AND p.status <> 'deleted'
  LEFT JOIN profiles op ON op.user_id = p.owner_id
  WHERE r.user_id = auth.uid() AND r.status IN ('pending', 'active')
  ORDER BY r.created_at DESC;
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Owner dashboard: lifecycle fields (rented, paused automatically, "still available?")
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.owner_overview()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid    uuid := auth.uid();
  today  date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  result jsonb;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;

  WITH
  mine AS (SELECT * FROM properties WHERE owner_id = uid AND status <> 'deleted'),
  res AS (SELECT r.* FROM property_residents r JOIN mine m ON m.id = r.property_id),
  card AS (
    SELECT m.created_at,
      jsonb_build_object(
        'id', m.id, 'title', m.title, 'city', m.city, 'locality', m.locality, 'status', m.status,
        'hidden', m.moderation_hidden, 'filled_at', m.filled_at, 'auto_paused_at', m.auto_paused_at,
        'last_confirmed_at', m.last_confirmed_at, 'reminded', m.renew_reminded_at IS NOT NULL, 'rent', m.monthly_rent, 'deposit', m.security_deposit,
        'type', m.property_type::text, 'bedrooms', m.bedrooms, 'created_at', m.created_at,
        'details', m.details,
        'cover', (SELECT i.url FROM property_images i WHERE i.property_id = m.id ORDER BY i.display_order LIMIT 1),
        'saves', (SELECT count(*) FROM favorites f WHERE f.property_id = m.id),
        'enquiries', (SELECT count(*) FROM conversations c WHERE c.property_id = m.id),
        'residents', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', r.id, 'name', r.name, 'occupation', r.occupation, 'phone', r.phone,
            'move_in', r.move_in, 'lease_end', r.lease_end, 'rent', r.monthly_rent,
            'deposit_paid', r.deposit_paid, 'notes', r.notes, 'status', r.status,
            'on_relok', r.user_id IS NOT NULL,
            'profile_id', (SELECT p.id FROM profiles p WHERE p.user_id = r.user_id),
            'shown', r.show_on_listing, 'requested', r.requested_by_resident, 'created_at', r.created_at
          ) ORDER BY (r.status = 'pending') DESC, (r.status = 'ended'), r.created_at)
          FROM res r WHERE r.property_id = m.id), '[]'::jsonb)
      ) AS j
    FROM mine m
  )
  SELECT jsonb_build_object(
    'places', coalesce((SELECT jsonb_agg(j ORDER BY created_at DESC) FROM card), '[]'::jsonb),
    'summary', jsonb_build_object(
      'places',        (SELECT count(*) FROM mine),
      'live',          (SELECT count(*) FROM mine WHERE status = 'active' AND NOT moderation_hidden),
      'residents',     (SELECT count(*) FROM res WHERE status = 'active'),
      'pending',       (SELECT count(*) FROM res WHERE status = 'pending'),
      'rent_roll',     (SELECT coalesce(sum(monthly_rent), 0) FROM res WHERE status = 'active'),
      'ending_soon',   (SELECT count(*) FROM res WHERE status = 'active' AND lease_end BETWEEN today AND today + 60),
      'lease_overdue', (SELECT count(*) FROM res WHERE status = 'active' AND lease_end < today),
      'needs_confirming', (SELECT count(*) FROM mine WHERE (status = 'active' AND renew_reminded_at IS NOT NULL) OR (status = 'paused' AND auto_paused_at IS NOT NULL AND filled_at IS NULL)),
      'saves',         (SELECT count(*) FROM favorites f JOIN mine m ON m.id = f.property_id),
      'enquiries',     (SELECT count(*) FROM conversations c JOIN mine m ON m.id = c.property_id)
    )
  ) INTO result;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_dashboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_dashboard() TO authenticated;
