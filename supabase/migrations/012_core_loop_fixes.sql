-- 012_core_loop_fixes.sql
-- Fixes found while auditing the marketplace / matches / profile data paths.

-- ============================================
-- 1. house_rules: one row per profile
-- ============================================
-- The app upserts house rules by profile, but profile_id had no unique
-- constraint, so every save inserted a new row. With more than one row,
-- .single() fails and the saved rules never load again.
-- Keep the newest row per profile, then enforce uniqueness.
-- (NULL profile_id rows, used for property rules, stay allowed: NULLs never conflict.)
DELETE FROM house_rules hr
USING house_rules newer
WHERE hr.profile_id IS NOT NULL
  AND hr.profile_id = newer.profile_id
  AND (hr.updated_at, hr.id) < (newer.updated_at, newer.id);

ALTER TABLE house_rules
  DROP CONSTRAINT IF EXISTS house_rules_profile_id_key;
ALTER TABLE house_rules
  ADD CONSTRAINT house_rules_profile_id_key UNIQUE (profile_id);

-- ============================================
-- 2. user_preferences: readable by signed-in users
-- ============================================
-- Roommate matching shows other people's budget, diet, smoking and
-- cleanliness. The only policy was "owner only", so every other user's
-- preferences came back empty and every match card showed defaults.
-- Write access stays owner-only via the existing user_preferences_all_own policy.
DROP POLICY IF EXISTS "user_preferences_select_authenticated" ON user_preferences;
CREATE POLICY "user_preferences_select_authenticated" ON user_preferences
  FOR SELECT TO authenticated
  USING (true);

-- ============================================
-- 3. property_amenities: readable for active listings
-- ============================================
-- Same pattern as property_images_select_public_or_owner.
DROP POLICY IF EXISTS "property_amenities_select_public_or_owner" ON property_amenities;
CREATE POLICY "property_amenities_select_public_or_owner" ON property_amenities
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM properties
      WHERE properties.id = property_amenities.property_id
        AND (properties.status = 'active' OR properties.owner_id = auth.uid() OR is_admin())
    )
  );

-- ============================================
-- 4. Indexes for the hot read paths
-- ============================================
-- Marketplace: active listings in a city, newest first.
CREATE INDEX IF NOT EXISTS idx_properties_active_city_created
  ON properties (city, created_at DESC)
  WHERE status = 'active';

-- Matches / marketplace roommates: profiles in a city, newest first.
CREATE INDEX IF NOT EXISTS idx_profiles_city_created
  ON profiles (city, created_at DESC);

-- ============================================
-- 5. Keep conversations.last_message_at current
-- ============================================
-- The chat list is ordered by last_message_at, but nothing ever set it.
CREATE OR REPLACE FUNCTION public.touch_conversation_last_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE conversations
     SET last_message_at = NEW.created_at
   WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS touch_conversation_last_message ON messages;
CREATE TRIGGER touch_conversation_last_message
  AFTER INSERT ON messages
  FOR EACH ROW EXECUTE FUNCTION public.touch_conversation_last_message();
