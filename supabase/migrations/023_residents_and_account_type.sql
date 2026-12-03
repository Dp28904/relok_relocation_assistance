-- 023_residents_and_account_type.sql
--   * set_account_type()      lets a member say whether they are a tenant or an owner (onboarding, profile)
--   * property_residents      who lives in each place: the owner's private register
--   * listing_residents()     the public side: only people who agreed to be shown, first name and job only
--   * request_residency()     a tenant says "I live here"; the owner confirms or declines
--   * my_residences()         a tenant sees and controls where they are listed
--   * owner_overview()        one call for the owner's whole dashboard
--
-- Privacy rules, enforced here and not only in the app:
--   - Phone, rent paid, deposit and notes are visible to the owner of the place and nobody else.
--   - A person is shown on a listing only if they are a Relok member linked to that place AND chose to be shown.
--   - Nobody can link another member to a place: a member links themselves (request_residency), the owner confirms.

-- ---------------------------------------------------------------------------
-- 1. Account type
-- ---------------------------------------------------------------------------
-- The guard on users.role still blocks direct edits. This function switches it on for one statement.
CREATE OR REPLACE FUNCTION public.protect_user_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_account_type(p_type text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  IF p_type NOT IN ('tenant', 'owner') THEN
    RAISE EXCEPTION 'Choose tenant or owner';
  END IF;
  PERFORM set_config('relok.account_switch', 'on', true);   -- this transaction only
  UPDATE users SET role = p_type::user_role WHERE id = auth.uid() AND role IN ('tenant', 'owner');
  PERFORM set_config('relok.account_switch', 'off', true);
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Residents register (owner-private)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.property_residents (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id           uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  user_id               uuid REFERENCES public.users(id) ON DELETE SET NULL,
  name                  text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  occupation            text CHECK (occupation IS NULL OR char_length(occupation) <= 100),
  phone                 text CHECK (phone IS NULL OR char_length(phone) <= 20),
  move_in               date,
  lease_end             date,
  monthly_rent          integer CHECK (monthly_rent IS NULL OR monthly_rent BETWEEN 0 AND 10000000),
  deposit_paid          integer CHECK (deposit_paid IS NULL OR deposit_paid BETWEEN 0 AND 100000000),
  notes                 text CHECK (notes IS NULL OR char_length(notes) <= 500),
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'ended')),
  show_on_listing       boolean NOT NULL DEFAULT false,
  requested_by_resident boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now(),
  ended_at              timestamptz,
  CONSTRAINT residents_lease_order CHECK (lease_end IS NULL OR move_in IS NULL OR lease_end >= move_in)
);

CREATE INDEX IF NOT EXISTS idx_residents_property ON public.property_residents (property_id, status);
CREATE INDEX IF NOT EXISTS idx_residents_user ON public.property_residents (user_id) WHERE user_id IS NOT NULL;
-- One live link per member per place.
CREATE UNIQUE INDEX IF NOT EXISTS uq_residents_member_place
  ON public.property_residents (property_id, user_id) WHERE user_id IS NOT NULL AND status IN ('pending', 'active');

-- A place can't be stuffed with thousands of rows.
CREATE OR REPLACE FUNCTION public.limit_residents_per_place() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT count(*) FROM property_residents WHERE property_id = NEW.property_id) >= 100 THEN
    RAISE EXCEPTION 'A place can have at most 100 resident records.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS residents_cap ON public.property_residents;
CREATE TRIGGER residents_cap BEFORE INSERT ON public.property_residents
  FOR EACH ROW EXECUTE FUNCTION public.limit_residents_per_place();

ALTER TABLE public.property_residents ENABLE ROW LEVEL SECURITY;

-- Owner of the place only. One policy per operation: an INSERT may record people who are not on
-- Relok, or the owner themselves, but never link another member (that needs the member's own
-- request_residency). user_id cannot be changed afterwards (column grants below).
DROP POLICY IF EXISTS "residents_owner_all" ON public.property_residents;
DROP POLICY IF EXISTS "residents_owner_select" ON public.property_residents;
DROP POLICY IF EXISTS "residents_owner_insert" ON public.property_residents;
DROP POLICY IF EXISTS "residents_owner_update" ON public.property_residents;
DROP POLICY IF EXISTS "residents_owner_delete" ON public.property_residents;

CREATE POLICY "residents_owner_select" ON public.property_residents FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM properties p WHERE p.id = property_id AND p.owner_id = auth.uid()));
CREATE POLICY "residents_owner_insert" ON public.property_residents FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM properties p WHERE p.id = property_id AND p.owner_id = auth.uid())
              AND (user_id IS NULL OR user_id = auth.uid())
              AND status IN ('active', 'ended'));
CREATE POLICY "residents_owner_update" ON public.property_residents FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM properties p WHERE p.id = property_id AND p.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM properties p WHERE p.id = property_id AND p.owner_id = auth.uid()));
CREATE POLICY "residents_owner_delete" ON public.property_residents FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM properties p WHERE p.id = property_id AND p.owner_id = auth.uid()));

DROP POLICY IF EXISTS "residents_admin_select" ON public.property_residents;
CREATE POLICY "residents_admin_select" ON public.property_residents
  FOR SELECT TO authenticated USING (public.is_admin());

-- Owners can write only the columns about the tenancy. Who is linked, and whether they are shown
-- publicly, belong to the resident.
REVOKE ALL ON public.property_residents FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.property_residents TO authenticated;
GRANT INSERT (property_id, user_id, name, occupation, phone, move_in, lease_end, monthly_rent, deposit_paid, notes, status)
  ON public.property_residents TO authenticated;
GRANT UPDATE (name, occupation, phone, move_in, lease_end, monthly_rent, deposit_paid, notes, status, ended_at)
  ON public.property_residents TO authenticated;

-- A tenant who posts a place they live in is listed as one of its residents.
CREATE OR REPLACE FUNCTION public.add_poster_as_resident() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.details->>'postedBy' = 'tenant' THEN
    INSERT INTO property_residents (property_id, user_id, name, occupation, status, show_on_listing, move_in)
    SELECT NEW.id, NEW.owner_id, coalesce(nullif(btrim(p.full_name), ''), 'Resident'), p.occupation, 'active', true, current_date
    FROM profiles p WHERE p.user_id = NEW.owner_id
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS properties_add_poster_resident ON public.properties;
CREATE TRIGGER properties_add_poster_resident AFTER INSERT ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.add_poster_as_resident();

-- ---------------------------------------------------------------------------
-- 3. Public side: who lives here (consenting members only; first name and job)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.listing_residents(p_property_id uuid)
RETURNS TABLE (profile_id uuid, first_name text, occupation text, move_in date)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT pr.id, split_part(btrim(pr.full_name), ' ', 1), coalesce(r.occupation, pr.occupation)::text, r.move_in
  FROM property_residents r
  JOIN properties p ON p.id = r.property_id
  JOIN users u ON u.id = r.user_id AND u.is_active
  JOIN profiles pr ON pr.user_id = r.user_id
  WHERE r.property_id = p_property_id
    AND r.status = 'active' AND r.show_on_listing
    AND ((p.status = 'active' AND NOT p.moderation_hidden) OR p.owner_id = auth.uid() OR public.is_admin())
  ORDER BY r.move_in NULLS LAST, r.created_at;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. A tenant says "I live here"
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_residency(p_property_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  new_id uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM properties WHERE id = p_property_id AND status = 'active' AND NOT moderation_hidden AND owner_id <> uid) THEN
    RAISE EXCEPTION 'This place is not available.';
  END IF;
  IF EXISTS (SELECT 1 FROM property_residents WHERE property_id = p_property_id AND user_id = uid AND status IN ('pending', 'active')) THEN
    RAISE EXCEPTION 'You have already asked to be listed here.';
  END IF;
  IF (SELECT count(*) FROM property_residents WHERE user_id = uid AND status = 'pending') >= 5 THEN
    RAISE EXCEPTION 'You have 5 requests waiting. Wait for an owner to answer first.';
  END IF;

  INSERT INTO property_residents (property_id, user_id, name, occupation, status, requested_by_resident, show_on_listing)
  SELECT p_property_id, uid, coalesce(nullif(btrim(p.full_name), ''), 'Resident'), p.occupation, 'pending', true, false
  FROM profiles p WHERE p.user_id = uid
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;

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
  JOIN properties p ON p.id = r.property_id
  LEFT JOIN profiles op ON op.user_id = p.owner_id
  WHERE r.user_id = auth.uid() AND r.status IN ('pending', 'active')
  ORDER BY r.created_at DESC;
END;
$$;

-- show / hide me on the listing, or leave (also cancels a pending request)
CREATE OR REPLACE FUNCTION public.update_my_residency(p_id uuid, p_action text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF p_action NOT IN ('show', 'hide', 'leave') THEN RAISE EXCEPTION 'Invalid action'; END IF;

  IF p_action = 'leave' THEN
    UPDATE property_residents SET status = 'ended', ended_at = now(), show_on_listing = false
    WHERE id = p_id AND user_id = auth.uid() AND status IN ('pending', 'active');
  ELSE
    UPDATE property_residents SET show_on_listing = (p_action = 'show')
    WHERE id = p_id AND user_id = auth.uid() AND status IN ('pending', 'active');
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found.'; END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. Owner dashboard in one call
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
        'hidden', m.moderation_hidden, 'rent', m.monthly_rent, 'deposit', m.security_deposit,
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
      'saves',         (SELECT count(*) FROM favorites f JOIN mine m ON m.id = f.property_id),
      'enquiries',     (SELECT count(*) FROM conversations c JOIN mine m ON m.id = c.property_id)
    )
  ) INTO result;

  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.set_account_type(text)             FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listing_residents(uuid)            FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_residency(uuid)            FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_residences()                    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_my_residency(uuid, text)    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.owner_overview()                   FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_account_type(text)          TO authenticated;
GRANT EXECUTE ON FUNCTION public.listing_residents(uuid)         TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_residency(uuid)         TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_residences()                 TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_residency(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_overview()                TO authenticated;
