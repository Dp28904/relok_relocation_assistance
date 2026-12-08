-- 048_listing_contact_filter.sql
-- Contact details are hidden in listing and profile text too, not only in chats (migration 030).
--
-- Why: chats hide phone numbers until a deal is unlocked, but an owner could write "call 98xxxxxxxx" in a listing
-- title or description, or a member in their bio, and every visitor would see it. The deal would then leave Relok
-- before any visit or agreement. Listings and profiles are read by everyone, so there is no "unlocked" state here:
-- they are always filtered.
--
-- The app refuses such text with a clear message before saving (lib/validators: NoContactText). These triggers are
-- the backstop for direct API calls, which skip the app. They use the same rules as chats (private.mask_contacts).
--
-- Covered:
--   properties: title, description, and every text value inside details (floor, servicesNote, landlordNote, …)
--   profiles:   full_name, bio, occupation

-- Every string inside a jsonb value, at any depth, masked. Keys, numbers and booleans are left as they are.
CREATE OR REPLACE FUNCTION private.mask_contacts_jsonb(p jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF p IS NULL THEN RETURN NULL; END IF;
  CASE jsonb_typeof(p)
    WHEN 'string' THEN RETURN to_jsonb(private.mask_contacts(p #>> '{}'));
    WHEN 'object' THEN RETURN coalesce((SELECT jsonb_object_agg(k, private.mask_contacts_jsonb(v)) FROM jsonb_each(p) AS e(k, v)), '{}'::jsonb);
    WHEN 'array'  THEN RETURN coalesce((SELECT jsonb_agg(private.mask_contacts_jsonb(v) ORDER BY i) FROM jsonb_array_elements(p) WITH ORDINALITY AS a(v, i)), '[]'::jsonb);
    ELSE RETURN p;
  END CASE;
END;
$$;

-- Masked text kept within a column limit: the hidden marker is longer than a phone number, so text that was within
-- the limit could otherwise be pushed over it and refused. Text that was already too long is returned unchanged,
-- so the column CHECK still refuses it (a 10 KB bio must fail, not be quietly cut).
CREATE OR REPLACE FUNCTION private.mask_contacts_capped(p_text text, p_cap integer)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_text IS NULL OR char_length(p_text) > p_cap THEN p_text
              ELSE left(private.mask_contacts(p_text), p_cap) END
$$;

-- ---------------------------------------------------------------------------
-- Listings
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.properties_mask_contacts()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
BEGIN
  NEW.title       := private.mask_contacts_capped(NEW.title, 200);         -- limits from migration 017
  NEW.description := private.mask_contacts_capped(NEW.description, 5000);
  NEW.details     := private.mask_contacts_jsonb(NEW.details);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.properties_mask_contacts() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS properties_mask_contacts ON public.properties;
CREATE TRIGGER properties_mask_contacts
  BEFORE INSERT OR UPDATE OF title, description, details ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.properties_mask_contacts();

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.profiles_mask_contacts()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
BEGIN
  NEW.full_name  := private.mask_contacts_capped(NEW.full_name, 100);   -- limits from migration 014
  NEW.bio        := private.mask_contacts_capped(NEW.bio, 500);
  NEW.occupation := private.mask_contacts_capped(NEW.occupation, 100);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.profiles_mask_contacts() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS profiles_mask_contacts ON public.profiles;
CREATE TRIGGER profiles_mask_contacts
  BEFORE INSERT OR UPDATE OF full_name, bio, occupation ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_mask_contacts();

-- ---------------------------------------------------------------------------
-- Clean what is already stored. Only rows whose text actually changes are touched. Status is not changed, so the
-- billing, freshness and broker triggers have nothing to act on (and auth.uid() is empty here).
-- ---------------------------------------------------------------------------
UPDATE public.properties
   SET title = title
 WHERE title       IS DISTINCT FROM private.mask_contacts(title)
    OR description IS DISTINCT FROM private.mask_contacts(description)
    OR details     IS DISTINCT FROM private.mask_contacts_jsonb(details);

UPDATE public.profiles
   SET bio = bio
 WHERE full_name  IS DISTINCT FROM private.mask_contacts(full_name)
    OR bio        IS DISTINCT FROM private.mask_contacts(bio)
    OR occupation IS DISTINCT FROM private.mask_contacts(occupation);
