-- 029_private_location.sql  (MASTER_PLAN.md step 1.2)
-- The exact address and map position of a listing are no longer readable by members.
--
-- Before: any signed-in member could read properties.address / latitude / longitude straight from the
-- API, so a broker posing as a tenant could collect every address and close the deal outside Relok.
--
-- Now:
--   * Column privileges: members can SELECT every column of properties EXCEPT address, latitude, longitude
--     (the same pattern as profiles.phone). Owners can still WRITE them (UPDATE grant unchanged).
--   * approx_lat / approx_lng: the position moved by a fixed pseudo-random offset of 150-400 m, set by a
--     trigger. Safe to show on a map or use for travel times (commute job, Phase 2).
--   * listing_location(id): the one way to read the exact address. Returns it to the listing's owner and
--     to staff. (Phase 3 adds: a tenant with a confirmed visit, within the visit window.) Every read by
--     someone other than the owner is logged in address_reveals.
--
-- This replaces the "move the address into its own table" idea in IMPLEMENTATION_PLAN.md (migration 029):
-- column privileges give the same protection without rewriting create_property() and every listing query.

-- ---------------------------------------------------------------------------
-- 1. Approximate position
-- ---------------------------------------------------------------------------
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS approx_lat double precision,
  ADD COLUMN IF NOT EXISTS approx_lng double precision;

COMMENT ON COLUMN public.properties.approx_lat IS 'latitude moved 150-400 m in a direction fixed per listing. Never reveals the exact spot.';

-- Offset derived from the listing id, so it is stable (saving again does not move the pin around, which
-- would let someone average many readings back to the real spot).
CREATE OR REPLACE FUNCTION private.approx_point(p_id uuid, p_lat double precision, p_lng double precision,
                                                OUT lat double precision, OUT lng double precision)
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  h bytea := decode(md5(p_id::text), 'hex');
  angle double precision := (get_byte(h, 0) * 256 + get_byte(h, 1)) / 65536.0 * 2 * pi();
  metres double precision := 150 + (get_byte(h, 2) / 255.0) * 250;
BEGIN
  IF p_lat IS NULL OR p_lng IS NULL THEN
    lat := NULL; lng := NULL; RETURN;
  END IF;
  lat := round((p_lat + (metres * cos(angle)) / 111320.0)::numeric, 5);
  lng := round((p_lng + (metres * sin(angle)) / (111320.0 * cos(radians(p_lat))))::numeric, 5);
END;
$$;

CREATE OR REPLACE FUNCTION public.properties_set_approx_point()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE p record;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.latitude IS DISTINCT FROM OLD.latitude OR NEW.longitude IS DISTINCT FROM OLD.longitude
     OR NEW.approx_lat IS DISTINCT FROM OLD.approx_lat OR NEW.approx_lng IS DISTINCT FROM OLD.approx_lng THEN
    p := private.approx_point(NEW.id, NEW.latitude, NEW.longitude);
    NEW.approx_lat := p.lat;
    NEW.approx_lng := p.lng;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS properties_set_approx_point ON public.properties;
CREATE TRIGGER properties_set_approx_point
  BEFORE INSERT OR UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.properties_set_approx_point();

-- Existing rows.
UPDATE public.properties
   SET approx_lat = (private.approx_point(id, latitude, longitude)).lat,
       approx_lng = (private.approx_point(id, latitude, longitude)).lng
 WHERE latitude IS NOT NULL AND longitude IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. Column privileges: everything except the exact location
-- ---------------------------------------------------------------------------
REVOKE SELECT ON public.properties FROM authenticated;
GRANT SELECT (
  id, owner_id, title, description, monthly_rent, security_deposit, maintenance_fee, property_type,
  locality, city, approx_lat, approx_lng, bedrooms, bathrooms, balcony, parking, furnished, size_sqft,
  available_from, gender_preference, smoking_allowed, pets_allowed, food_preference, status,
  created_at, updated_at, deleted_at, details, moderation_hidden, moderation_note,
  last_confirmed_at, renew_reminded_at, auto_paused_at, filled_at, posted_kind, needs_payment
) ON public.properties TO authenticated;

-- ---------------------------------------------------------------------------
-- 3. Reveal log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.address_reveals (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  viewer_id   uuid REFERENCES public.users(id) ON DELETE SET NULL,
  reason      text NOT NULL CHECK (reason IN ('staff', 'visit')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_address_reveals_viewer ON public.address_reveals (viewer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_address_reveals_property ON public.address_reveals (property_id, created_at DESC);

ALTER TABLE public.address_reveals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.address_reveals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.address_reveals TO authenticated;
DROP POLICY IF EXISTS address_reveals_select_staff ON public.address_reveals;
CREATE POLICY address_reveals_select_staff ON public.address_reveals
  FOR SELECT TO authenticated USING (public.is_staff());

-- ---------------------------------------------------------------------------
-- 4. The one way to read the exact location
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.listing_location(p_property_id uuid)
RETURNS TABLE (address text, latitude double precision, longitude double precision)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  p record;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  SELECT pr.owner_id, pr.address, pr.latitude, pr.longitude INTO p
    FROM properties pr WHERE pr.id = p_property_id AND pr.status <> 'deleted';
  IF NOT FOUND THEN
    RETURN;  -- nothing, same as "not allowed": does not reveal which ids exist
  END IF;

  IF p.owner_id = me THEN
    RETURN QUERY SELECT p.address, p.latitude, p.longitude;
    RETURN;
  END IF;

  IF public.is_staff() THEN
    INSERT INTO address_reveals (property_id, viewer_id, reason) VALUES (p_property_id, me, 'staff');
    RETURN QUERY SELECT p.address, p.latitude, p.longitude;
    RETURN;
  END IF;

  -- Phase 3 (visits): a tenant with a confirmed visit, from 3 hours before the slot to 24 hours after,
  -- gets the address here and the read is logged with reason 'visit'.
  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.listing_location(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listing_location(uuid) TO authenticated;
