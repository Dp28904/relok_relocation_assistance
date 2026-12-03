-- 022_admin_analytics.sql
-- Everything the admin dashboard needs, computed in the database:
--   * admin_dashboard()      one call returns every number and chart series (1 round trip)
--   * admin_list_users()     members grouped as tenant / owner / admin, with listing and report counts
--   * admin_list_listings()  listings by live / paused / deleted / hidden, with owner, saves and report counts
--   * admin_audit            who suspended, restored or hid what, and why (append-only)
--
-- "Owner" is decided by behaviour, not by users.role: role is set once at sign-up and nothing
-- updates it when a tenant posts a room. So a member is an OWNER if their role is 'owner' or they
-- have at least one listing that is not deleted; everyone else (except admins) is a TENANT.
--
-- Every function checks is_admin() itself. They are SECURITY DEFINER (they read all rows),
-- so that check is the only gate: tests in supabase/tests prove non-admins are refused.

-- ---------------------------------------------------------------------------
-- 1. Audit log (append-only: no UPDATE or DELETE for anyone through the API)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_audit (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  action      text NOT NULL CHECK (action IN ('suspend_user', 'restore_user', 'hide_listing', 'show_listing', 'report_status')),
  target_type text NOT NULL CHECK (target_type IN ('user', 'listing', 'report')),
  target_id   uuid NOT NULL,
  note        text CHECK (note IS NULL OR char_length(note) <= 500),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON public.admin_audit (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_target ON public.admin_audit (target_type, target_id);

ALTER TABLE public.admin_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_audit_select_admin" ON public.admin_audit;
CREATE POLICY "admin_audit_select_admin" ON public.admin_audit
  FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "admin_audit_insert_admin" ON public.admin_audit;
CREATE POLICY "admin_audit_insert_admin" ON public.admin_audit
  FOR INSERT TO authenticated WITH CHECK (public.is_admin() AND admin_id = auth.uid());

REVOKE ALL ON public.admin_audit FROM PUBLIC, anon;
REVOKE UPDATE, DELETE, TRUNCATE ON public.admin_audit FROM authenticated;
GRANT SELECT, INSERT ON public.admin_audit TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Dashboard: one jsonb document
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
    SELECT u.id, u.is_active, u.created_at, u.role,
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
    'recent_actions', (SELECT j FROM recent)
  ) INTO result;

  RETURN result;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Member list: grouped as tenant / owner / admin, active or suspended
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_users(
  p_kind   text DEFAULT 'all',      -- all | tenant | owner | admin
  p_status text DEFAULT 'all',      -- all | active | suspended
  p_search text DEFAULT NULL,       -- part of the email or name
  p_limit  integer DEFAULT 51,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid, email text, name text, city text, role user_role, kind text,
  is_active boolean, created_at timestamptz, onboarded boolean,
  listings bigint, open_reports bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  pat text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('all', 'tenant', 'owner', 'admin') THEN
    RAISE EXCEPTION 'Invalid member type';
  END IF;
  IF p_status NOT IN ('all', 'active', 'suspended') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;

  -- LIKE wildcards typed by the admin are matched literally.
  pat := CASE WHEN nullif(btrim(p_search), '') IS NULL THEN NULL
         ELSE '%' || replace(replace(replace(btrim(p_search), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%' END;

  RETURN QUERY
  SELECT x.id, x.email, x.name, x.city, x.role, x.kind, x.is_active, x.created_at, x.onboarded, x.listings, x.open_reports
  FROM (
    SELECT u.id, u.email::text AS email, p.full_name::text AS name, p.city::text AS city, u.role,
           (CASE WHEN u.role = 'admin' THEN 'admin'
                 WHEN u.role = 'owner' OR EXISTS (SELECT 1 FROM properties pr WHERE pr.owner_id = u.id AND pr.status <> 'deleted') THEN 'owner'
                 ELSE 'tenant' END)::text AS kind,
           u.is_active, u.created_at, (p.onboarded_at IS NOT NULL) AS onboarded,
           (SELECT count(*) FROM properties pr WHERE pr.owner_id = u.id AND pr.status <> 'deleted') AS listings,
           (SELECT count(*) FROM reports r WHERE r.target_type = 'user' AND r.target_id = u.id AND r.status IN ('open', 'in_review')) AS open_reports
    FROM users u
    LEFT JOIN profiles p ON p.user_id = u.id
  ) x
  WHERE (p_kind = 'all' OR x.kind = p_kind)
    AND (p_status = 'all' OR (p_status = 'active') = x.is_active)
    AND (pat IS NULL OR x.email ILIKE pat OR x.name ILIKE pat)
  ORDER BY x.created_at DESC
  LIMIT least(greatest(p_limit, 1), 101) OFFSET greatest(p_offset, 0);
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Listing list: live / paused / deleted / hidden
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_listings(
  p_status text DEFAULT 'all',      -- all | live | paused | deleted | hidden
  p_search text DEFAULT NULL,       -- title, area, owner name or email
  p_limit  integer DEFAULT 51,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid, title text, city text, locality text, property_type text, monthly_rent integer,
  status text, moderation_hidden boolean, created_at timestamptz,
  owner_id uuid, owner_name text, owner_email text,
  photos bigint, saves bigint, open_reports bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  pat text;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('all', 'live', 'paused', 'deleted', 'hidden') THEN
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
         (SELECT count(*) FROM reports r WHERE r.target_type = 'listing' AND r.target_id = pr.id AND r.status IN ('open', 'in_review'))
  FROM properties pr
  LEFT JOIN users ou ON ou.id = pr.owner_id
  LEFT JOIN profiles op ON op.user_id = pr.owner_id
  WHERE (p_status = 'all'
         OR (p_status = 'live'    AND pr.status = 'active' AND NOT pr.moderation_hidden)
         OR (p_status = 'paused'  AND pr.status = 'paused')
         OR (p_status = 'deleted' AND pr.status = 'deleted')
         OR (p_status = 'hidden'  AND pr.moderation_hidden AND pr.status <> 'deleted'))
    AND (pat IS NULL OR pr.title ILIKE pat OR pr.locality ILIKE pat OR op.full_name ILIKE pat OR ou.email::text ILIKE pat)
  ORDER BY pr.created_at DESC
  LIMIT least(greatest(p_limit, 1), 101) OFFSET greatest(p_offset, 0);
END;
$$;

-- Only signed-in members can call these, and each one refuses anyone who is not an admin.
REVOKE ALL ON FUNCTION public.admin_dashboard()                                   FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_users(text, text, text, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_listings(text, text, integer, integer)    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_dashboard()                                   TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_users(text, text, text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_listings(text, text, integer, integer)    TO authenticated;
