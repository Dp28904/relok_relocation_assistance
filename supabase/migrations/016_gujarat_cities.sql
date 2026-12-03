-- 016_gujarat_cities.sql
-- Relok launches in Ahmedabad and Gandhinagar (Gujarat) only.
-- The same list lives in lib/cities.ts; keep the two in sync when opening a city.

-- 1. Move anything outside the launch cities to Ahmedabad so the constraints can be validated.
--    (Only affects test/dev data created before the launch scope was narrowed.)
UPDATE profiles   SET city = 'Ahmedabad' WHERE city NOT IN ('Ahmedabad', 'Gandhinagar');
UPDATE properties SET city = 'Ahmedabad' WHERE city NOT IN ('Ahmedabad', 'Gandhinagar');

-- 2. Enforce it for every write path, including direct API calls.
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_city_supported;
ALTER TABLE profiles ADD CONSTRAINT profiles_city_supported
  CHECK (city IN ('Ahmedabad', 'Gandhinagar'));

ALTER TABLE properties DROP CONSTRAINT IF EXISTS properties_city_supported;
ALTER TABLE properties ADD CONSTRAINT properties_city_supported
  CHECK (city IN ('Ahmedabad', 'Gandhinagar'));

-- 3. Sign-up trigger: default city is Ahmedabad; an unsupported city from
--    user metadata falls back to it instead of failing sign-up.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  avatar text := NEW.raw_user_meta_data->>'avatar_url';
  wanted_city text := btrim(NEW.raw_user_meta_data->>'city');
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
    CASE WHEN wanted_city IN ('Ahmedabad', 'Gandhinagar') THEN wanted_city ELSE 'Ahmedabad' END,
    left(NULLIF(btrim(NEW.raw_user_meta_data->>'locality'), ''), 100)
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;
