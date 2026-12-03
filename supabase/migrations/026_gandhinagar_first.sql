-- 026_gandhinagar_first.sql
-- Relok launches in Gandhinagar first. The supported cities stay Gandhinagar and Ahmedabad (016);
-- what changes is the default: an account that signs up without choosing a city (for example with
-- Google) now starts in Gandhinagar. The list of areas lives in lib/cities.ts, not in the database,
-- so adding sectors and areas needs no migration. Idempotent.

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
    CASE WHEN wanted_city IN ('Ahmedabad', 'Gandhinagar') THEN wanted_city ELSE 'Gandhinagar' END,
    left(NULLIF(btrim(NEW.raw_user_meta_data->>'locality'), ''), 100)
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.handle_new_auth_user() FROM PUBLIC, anon, authenticated;
