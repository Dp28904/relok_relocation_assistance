-- 015_moderation_visibility.sql
-- What admins' moderation actions mean for everyone else:
--   * a suspended user's profile and listings disappear from other users
--   * a listing hidden by an admin disappears, and its owner can't un-hide it
--     (owners can pause/reactivate, but this flag is separate)

-- Is this account active? SECURITY DEFINER because ordinary users can't read
-- other people's rows in public.users.
CREATE OR REPLACE FUNCTION public.is_user_active(uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT is_active FROM users WHERE id = uid), false);
$$;
REVOKE EXECUTE ON FUNCTION public.is_user_active(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_user_active(uuid) TO authenticated;

-- Admin-only visibility flag. Not in the authenticated UPDATE column grant
-- (migration 014), so only the service role (admin actions) can change it.
ALTER TABLE properties ADD COLUMN IF NOT EXISTS moderation_hidden boolean NOT NULL DEFAULT false;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS moderation_note text;

ALTER POLICY "properties_select_public_or_owner" ON properties
  USING (
    (status = 'active' AND NOT moderation_hidden AND public.is_user_active(owner_id))
    OR owner_id = auth.uid()
    OR public.is_admin()
  );

ALTER POLICY "profiles_select_public" ON profiles
  USING (
    public.is_user_active(user_id)
    OR user_id = auth.uid()
    OR public.is_admin()
  );

GRANT SELECT (id, user_id, full_name, bio, avatar_url, date_of_birth, gender, occupation,
              city, locality, created_at, updated_at, onboarded_at) ON profiles TO authenticated;

-- start_conversation: also refuse hidden listings and suspended owners.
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
    SELECT owner_id INTO other FROM properties
    WHERE id = listing_id AND status = 'active' AND NOT moderation_hidden;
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
