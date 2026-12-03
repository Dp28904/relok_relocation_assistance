-- 018_listing_details.sql
-- Structured description of a place: what it is (PG, 2 BHK flat, shared room…),
-- who posted it, sharing, who already lives there, bathroom, kitchen and meals,
-- building, bills, what is nearby, brokerage and agreement.
--
-- Stored as one jsonb object so new options never need a migration. The app
-- validates the shape (lib/validators/listing-details.ts); the database only
-- guarantees it is an object of reasonable size. A GIN index makes future
-- filters ("attached bathroom", "near metro", "girls PG") fast.

ALTER TABLE properties ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE properties DROP CONSTRAINT IF EXISTS properties_details_shape;
ALTER TABLE properties ADD CONSTRAINT properties_details_shape
  CHECK (jsonb_typeof(details) = 'object' AND pg_column_size(details) <= 8192);

CREATE INDEX IF NOT EXISTS idx_properties_details ON properties USING GIN (details jsonb_path_ops);

-- Owners may edit details (column-level grant, see migration 014).
GRANT UPDATE (details) ON properties TO authenticated;

-- create_property: also save details.
CREATE OR REPLACE FUNCTION public.create_property(listing jsonb, amenity_names text[] DEFAULT '{}')
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  INSERT INTO properties (
    owner_id, title, description, monthly_rent, security_deposit, maintenance_fee,
    property_type, address, locality, city, latitude, longitude, bedrooms, bathrooms,
    balcony, parking, furnished, size_sqft, available_from, gender_preference,
    smoking_allowed, pets_allowed, food_preference, status, details
  )
  SELECT
    auth.uid(), r.title, r.description, r.monthly_rent, r.security_deposit, r.maintenance_fee,
    r.property_type, r.address, r.locality, r.city, r.latitude, r.longitude, r.bedrooms, r.bathrooms,
    COALESCE(r.balcony, false), COALESCE(r.parking, false), r.furnished, r.size_sqft, r.available_from,
    r.gender_preference, COALESCE(r.smoking_allowed, false), COALESCE(r.pets_allowed, false),
    r.food_preference, 'active', COALESCE(r.details, '{}'::jsonb)
  FROM jsonb_populate_record(NULL::properties, listing) r
  RETURNING id INTO new_id;

  INSERT INTO property_amenities (property_id, amenity_id)
  SELECT new_id, a.id
  FROM amenities a
  WHERE lower(regexp_replace(a.name, '[^A-Za-z0-9]', '', 'g')) IN (
    SELECT lower(regexp_replace(n, '[^A-Za-z0-9]', '', 'g')) FROM unnest(amenity_names) n
  )
  ON CONFLICT DO NOTHING;

  RETURN new_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_property(jsonb, text[]) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.create_property(jsonb, text[]) TO authenticated;
