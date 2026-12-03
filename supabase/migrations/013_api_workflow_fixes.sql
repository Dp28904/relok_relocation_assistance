-- 013_api_workflow_fixes.sql
-- Fixes and helper functions from the endpoint-by-endpoint audit.
-- Each section names the endpoint it serves.

-- =====================================================================
-- 1. MESSAGING: fix RLS infinite recursion and a join-any-conversation hole
-- =====================================================================
-- conversation_participants' SELECT policy queried conversation_participants
-- itself, which Postgres rejects with "infinite recursion detected in policy".
-- The conversations and messages policies query that table too, so every chat
-- read and every message insert failed. The SECURITY DEFINER helper
-- can_access_conversation() (migration 008) reads the table without RLS.
--
-- conversation_participants_insert_self let any user insert themselves into any
-- conversation whose id they knew. Participants are now added only by
-- start_conversation() below.

DROP POLICY IF EXISTS "conversation_participants_select_own" ON conversation_participants;
DROP POLICY IF EXISTS "conversation_participants_select_member" ON conversation_participants;
CREATE POLICY "conversation_participants_select_member" ON conversation_participants
  FOR SELECT TO authenticated
  USING (public.can_access_conversation(conversation_id) OR public.is_admin());

DROP POLICY IF EXISTS "conversation_participants_insert_self" ON conversation_participants;

DROP POLICY IF EXISTS "conversations_select_participant" ON conversations;
CREATE POLICY "conversations_select_participant" ON conversations
  FOR SELECT TO authenticated
  USING (public.can_access_conversation(id) OR public.is_admin());

DROP POLICY IF EXISTS "conversations_update_participant" ON conversations;
CREATE POLICY "conversations_update_participant" ON conversations
  FOR UPDATE TO authenticated
  USING (public.can_access_conversation(id))
  WITH CHECK (public.can_access_conversation(id));

DROP POLICY IF EXISTS "conversations_insert_authenticated" ON conversations;

-- True when the current user and the other participant have blocked each other (either way).
CREATE OR REPLACE FUNCTION public.conversation_has_block(conv_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM conversation_participants other
    JOIN blocks b
      ON (b.blocker_id = auth.uid() AND b.blocked_id = other.user_id)
      OR (b.blocker_id = other.user_id AND b.blocked_id = auth.uid())
    WHERE other.conversation_id = conv_id
      AND other.user_id <> auth.uid()
  );
$$;

DROP POLICY IF EXISTS "messages_select_participant" ON messages;
CREATE POLICY "messages_select_participant" ON messages
  FOR SELECT TO authenticated
  USING (public.can_access_conversation(conversation_id) OR public.is_admin());

DROP POLICY IF EXISTS "messages_insert_participant" ON messages;
CREATE POLICY "messages_insert_participant" ON messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND public.can_access_conversation(conversation_id)
    AND NOT public.conversation_has_block(conversation_id)
  );

DROP POLICY IF EXISTS "messages_update_read_status" ON messages;
CREATE POLICY "messages_update_read_status" ON messages
  FOR UPDATE TO authenticated
  USING (public.can_access_conversation(conversation_id) OR public.is_admin())
  WITH CHECK (public.can_access_conversation(conversation_id) OR public.is_admin());

-- Message length is enforced by the database too, because the browser inserts directly.
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_content_length;
ALTER TABLE messages
  ADD CONSTRAINT messages_content_length
  CHECK (char_length(btrim(content)) BETWEEN 1 AND 2000) NOT VALID;

-- start_conversation: one round trip to find or create a 1:1 conversation.
-- Pass other_user_id, or only listing_id to message that listing's owner.
CREATE OR REPLACE FUNCTION public.start_conversation(
  other_user_id uuid DEFAULT NULL,
  listing_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  other uuid := other_user_id;
  conv uuid;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  IF listing_id IS NOT NULL THEN
    SELECT owner_id INTO other FROM properties WHERE id = listing_id AND status = 'active';
    IF other IS NULL THEN
      RAISE EXCEPTION 'This listing is no longer available';
    END IF;
    IF other_user_id IS NOT NULL AND other_user_id <> other THEN
      RAISE EXCEPTION 'That user does not own this listing';
    END IF;
  END IF;

  IF other IS NULL THEN
    RAISE EXCEPTION 'Choose who to message';
  END IF;
  IF other = me THEN
    RAISE EXCEPTION 'You cannot message yourself';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = other AND is_active) THEN
    RAISE EXCEPTION 'This user is no longer available';
  END IF;
  IF EXISTS (
    SELECT 1 FROM blocks
    WHERE (blocker_id = me AND blocked_id = other)
       OR (blocker_id = other AND blocked_id = me)
  ) THEN
    RAISE EXCEPTION 'You can''t message this user';
  END IF;

  -- Serialize concurrent calls for the same pair + listing so a double click
  -- can't create two conversations.
  PERFORM pg_advisory_xact_lock(
    hashtext(least(me, other)::text || greatest(me, other)::text || coalesce(listing_id::text, ''))
  );

  SELECT c.id INTO conv
  FROM conversations c
  JOIN conversation_participants a ON a.conversation_id = c.id AND a.user_id = me
  JOIN conversation_participants b ON b.conversation_id = c.id AND b.user_id = other
  WHERE c.property_id IS NOT DISTINCT FROM listing_id
  LIMIT 1;

  IF conv IS NOT NULL THEN
    RETURN conv;
  END IF;

  INSERT INTO conversations (property_id) VALUES (listing_id) RETURNING id INTO conv;
  INSERT INTO conversation_participants (conversation_id, user_id)
  VALUES (conv, me), (conv, other);
  RETURN conv;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.start_conversation(uuid, uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.start_conversation(uuid, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.mark_messages_read(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.mark_messages_read(uuid) TO authenticated;

-- =====================================================================
-- 2. SIGN-UP: create users + profiles rows in the database
-- =====================================================================
-- signUpWithEmail inserted the profile from the app right after auth.signUp().
-- With email confirmation on there is no session yet, so RLS rejected it. With
-- confirmation off, profiles.user_id → users(id) failed because the users row
-- was only created later in /auth/callback. Either way the user saw an error
-- although the account existed. A trigger on auth.users makes both rows exist
-- for every sign-up method (email, Google, Facebook), with no app round trips.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS onboarded_at timestamptz;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.users (id, email, role)
  VALUES (NEW.id, COALESCE(NEW.email, NEW.id::text || '@users.noemail'), 'tenant')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.profiles (user_id, full_name, avatar_url, city, locality)
  VALUES (
    NEW.id,
    COALESCE(
      NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''),
      NULLIF(btrim(NEW.raw_user_meta_data->>'name'), ''),
      'New User'
    ),
    NULLIF(NEW.raw_user_meta_data->>'avatar_url', ''),
    COALESCE(NULLIF(btrim(NEW.raw_user_meta_data->>'city'), ''), 'Bengaluru'),
    NULLIF(btrim(NEW.raw_user_meta_data->>'locality'), '')
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Backfill accounts created before this trigger existed.
INSERT INTO public.users (id, email, role)
SELECT id, COALESCE(email, id::text || '@users.noemail'), 'tenant'
FROM auth.users
ON CONFLICT DO NOTHING;

INSERT INTO public.profiles (user_id, full_name, avatar_url, city)
SELECT
  u.id,
  COALESCE(
    NULLIF(btrim(u.raw_user_meta_data->>'full_name'), ''),
    NULLIF(btrim(u.raw_user_meta_data->>'name'), ''),
    'New User'
  ),
  NULLIF(u.raw_user_meta_data->>'avatar_url', ''),
  'Bengaluru'
FROM auth.users u
JOIN public.users pu ON pu.id = u.id
ON CONFLICT DO NOTHING;

-- Anyone who already saved preferences has finished onboarding.
UPDATE profiles p
SET onboarded_at = p.updated_at
WHERE p.onboarded_at IS NULL
  AND EXISTS (SELECT 1 FROM user_preferences up WHERE up.profile_id = p.id);

-- =====================================================================
-- 3. LISTINGS
-- =====================================================================

-- 3a. available_from CHECK (>= CURRENT_DATE) is re-evaluated on every UPDATE,
-- so pausing, editing or deleting a listing whose move-in date had passed
-- failed. The "not in the past" rule belongs to creation only; the app
-- validates it there.
ALTER TABLE properties DROP CONSTRAINT IF EXISTS properties_available_from_check;

-- 3b. Let PostgREST embed the owner's profile in listing queries (one round
-- trip instead of a second lookup). Every user has a profile after section 2.
ALTER TABLE properties DROP CONSTRAINT IF EXISTS properties_owner_profile_fkey;
ALTER TABLE properties
  ADD CONSTRAINT properties_owner_profile_fkey
  FOREIGN KEY (owner_id) REFERENCES profiles(user_id) ON DELETE CASCADE;

-- 3c. create_property: listing + amenities in one transaction and one round trip.
-- SECURITY INVOKER, so the normal RLS insert policies apply.
-- Amenity names match ignoring case and punctuation ("Wi-Fi" = "WiFi").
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
    smoking_allowed, pets_allowed, food_preference, status
  )
  SELECT
    auth.uid(), r.title, r.description, r.monthly_rent, r.security_deposit, r.maintenance_fee,
    r.property_type, r.address, r.locality, r.city, r.latitude, r.longitude, r.bedrooms, r.bathrooms,
    COALESCE(r.balcony, false), COALESCE(r.parking, false), r.furnished, r.size_sqft, r.available_from,
    r.gender_preference, COALESCE(r.smoking_allowed, false), COALESCE(r.pets_allowed, false),
    r.food_preference, 'active'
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

-- 3d. add_property_images: append photos with correct order in one statement.
-- The app used existingImages.length as the next order, which collided with the
-- (property_id, display_order) unique index after any photo was deleted.
CREATE OR REPLACE FUNCTION public.add_property_images(prop_id uuid, urls text[])
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  base int;
  existing int;
BEGIN
  -- Lock the listing so two concurrent uploads can't pick the same order.
  PERFORM 1 FROM properties WHERE id = prop_id AND owner_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing not found';
  END IF;

  SELECT count(*), COALESCE(max(display_order) + 1, 0)
    INTO existing, base
  FROM property_images WHERE property_id = prop_id;

  IF existing + cardinality(urls) > 12 THEN
    RAISE EXCEPTION 'A listing can have at most 12 photos';
  END IF;

  INSERT INTO property_images (property_id, url, display_order, is_primary)
  SELECT prop_id, u.url, base + u.ord::int - 1, (existing = 0 AND u.ord = 1)
  FROM unnest(urls) WITH ORDINALITY AS u(url, ord);
END;
$$;

-- 3e. reorder_property_images: new order in one transaction.
-- Parallel per-row updates swapped orders through the unique index and failed
-- half way. Here orders are first moved to negatives, then set.
CREATE OR REPLACE FUNCTION public.reorder_property_images(prop_id uuid, image_ids uuid[])
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  PERFORM 1 FROM properties WHERE id = prop_id AND owner_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing not found';
  END IF;

  IF cardinality(image_ids) <> (SELECT count(DISTINCT x) FROM unnest(image_ids) x)
     OR cardinality(image_ids) <> (SELECT count(*) FROM property_images WHERE property_id = prop_id)
     OR EXISTS (
       SELECT 1 FROM unnest(image_ids) x
       WHERE x NOT IN (SELECT id FROM property_images WHERE property_id = prop_id)
     )
  THEN
    RAISE EXCEPTION 'Send every photo of this listing exactly once';
  END IF;

  UPDATE property_images SET display_order = -display_order - 1 WHERE property_id = prop_id;

  UPDATE property_images p
  SET display_order = u.ord::int - 1,
      is_primary = (u.ord = 1)
  FROM unnest(image_ids) WITH ORDINALITY AS u(id, ord)
  WHERE p.id = u.id AND p.property_id = prop_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_property(jsonb, text[]) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.add_property_images(uuid, text[]) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.reorder_property_images(uuid, uuid[]) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.create_property(jsonb, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_property_images(uuid, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reorder_property_images(uuid, uuid[]) TO authenticated;

-- =====================================================================
-- 4. MODERATION
-- =====================================================================
-- One open report per reporter per target (a double click or repeat report
-- returns "already reported" instead of filling the admin queue).
CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_one_open_per_target
  ON reports (reporter_id, target_type, target_id)
  WHERE status IN ('open', 'in_review');

-- Admin queue: filter by status, newest first.
CREATE INDEX IF NOT EXISTS idx_reports_status_created
  ON reports (status, created_at DESC);

ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_description_length;
ALTER TABLE reports
  ADD CONSTRAINT reports_description_length
  CHECK (description IS NULL OR char_length(description) <= 1000) NOT VALID;

ALTER TABLE blocks DROP CONSTRAINT IF EXISTS blocks_not_self;
ALTER TABLE blocks ADD CONSTRAINT blocks_not_self CHECK (blocker_id <> blocked_id) NOT VALID;
