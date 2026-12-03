-- 017_free_text_and_photo_gallery.sql
-- 1. Listing text fields are free-form: any characters, any style of writing.
--    Only generous upper bounds remain, so one request can't store megabytes.
-- 2. Listings can have any number of photos, each labelled with the area it
--    shows (Bedroom, Kitchen, Bathroom, or whatever the owner types).

-- ---------------------------------------------------------------------------
-- 1. Relax the text limits added in migration 014 (title >= 5, description >= 20,
--    address >= 5 made short or informal entries impossible).
-- ---------------------------------------------------------------------------
ALTER TABLE properties DROP CONSTRAINT IF EXISTS properties_field_limits;
ALTER TABLE properties ADD CONSTRAINT properties_field_limits CHECK (
  char_length(title) BETWEEN 1 AND 200
  AND char_length(description) BETWEEN 1 AND 5000
  AND char_length(address) BETWEEN 1 AND 500
  AND monthly_rent BETWEEN 1 AND 10000000
  AND security_deposit BETWEEN 0 AND 100000000
  AND (latitude IS NULL OR latitude BETWEEN -90 AND 90)
  AND (longitude IS NULL OR longitude BETWEEN -180 AND 180)
);

-- ---------------------------------------------------------------------------
-- 2. Photo gallery
-- ---------------------------------------------------------------------------
ALTER TABLE property_images ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE property_images DROP CONSTRAINT IF EXISTS property_images_category_length;
ALTER TABLE property_images ADD CONSTRAINT property_images_category_length
  CHECK (category IS NULL OR char_length(category) <= 60);

-- Append photos to a listing, in the order given, with no cap on how many.
-- items = [{"url": "...", "category": "Bedroom"}, ...]
-- Replaces the earlier (uuid, text[]) version that refused more than 12 photos.
DROP FUNCTION IF EXISTS public.add_property_images(uuid, text[]);

CREATE OR REPLACE FUNCTION public.add_property_images(prop_id uuid, items jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  base int;
  existing int;
BEGIN
  IF jsonb_typeof(items) IS DISTINCT FROM 'array' OR jsonb_array_length(items) = 0 THEN
    RAISE EXCEPTION 'Send at least one photo';
  END IF;

  -- Lock the listing so two concurrent batches can't pick the same order.
  PERFORM 1 FROM properties WHERE id = prop_id AND owner_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing not found';
  END IF;

  SELECT count(*), COALESCE(max(display_order) + 1, 0)
    INTO existing, base
  FROM property_images WHERE property_id = prop_id;

  INSERT INTO property_images (property_id, url, display_order, is_primary, category)
  SELECT prop_id,
         i.item->>'url',
         base + i.ord::int - 1,
         (existing = 0 AND i.ord = 1),
         NULLIF(btrim(i.item->>'category'), '')
  FROM jsonb_array_elements(items) WITH ORDINALITY AS i(item, ord);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.add_property_images(uuid, jsonb) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.add_property_images(uuid, jsonb) TO authenticated;
