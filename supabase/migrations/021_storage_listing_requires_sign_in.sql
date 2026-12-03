-- 021_storage_listing_requires_sign_in.sql
-- Nothing inside Relok may be browsed without signing in. The two photo buckets were
-- readable by `anon`, which let anyone list them with the public API key and learn
-- every listing id and photo file name.
--
-- Now only signed-in members can list or read through the API. Files are still served
-- by direct URL (the buckets stay "public" so <img> tags work). Those URLs hold a listing
-- UUID and a random file name, so they cannot be guessed or enumerated.
DROP POLICY IF EXISTS "avatars_public_read" ON storage.objects;
CREATE POLICY "avatars_public_read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "property_images_public_read" ON storage.objects;
CREATE POLICY "property_images_public_read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'property-images');

COMMENT ON POLICY "avatars_public_read" ON storage.objects IS 'Signed-in members can list and read avatars. Anonymous callers cannot list.';
COMMENT ON POLICY "property_images_public_read" ON storage.objects IS 'Signed-in members can list and read listing photos. Anonymous callers cannot list.';
