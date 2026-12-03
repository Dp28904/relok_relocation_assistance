-- Behaviour test for migrations 011–013. Runs as the `authenticated` role with
-- request.jwt.claim.sub set per user, the way PostgREST does on Supabase.
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set C '''cccccccc-0000-0000-0000-000000000003'''

-- Helper: run SQL as a given user, expecting failure; prints PASS/FAIL.
CREATE OR REPLACE FUNCTION pg_temp.expect_error(label text, sql text, contains text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE sql;
  RAISE NOTICE 'FAIL  % (no error raised)', label;
EXCEPTION WHEN OTHERS THEN
  IF contains IS NULL OR SQLERRM ILIKE '%' || contains || '%' THEN
    RAISE NOTICE 'PASS  % → [%] %', label, SQLSTATE, SQLERRM;
  ELSE
    RAISE NOTICE 'FAIL  % → unexpected [%] %', label, SQLSTATE, SQLERRM;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(label text, ok boolean) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN RAISE NOTICE '%  %', CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, label; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

-- ---------- Sign-up trigger (signUpWithEmail / OAuth) ----------
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:A, 'a@example.com', '{"full_name":"Asha","city":"Gandhinagar"}'),
  (:B, 'b@example.com', '{"name":"Bilal"}'),
  (:C, NULL, '{}');
SELECT pg_temp.check('signup trigger: users rows created', (SELECT count(*) FROM users) = 3);
SELECT pg_temp.check('signup trigger: profile name + city from metadata',
  (SELECT full_name = 'Asha' AND city = 'Gandhinagar' FROM profiles WHERE user_id = :A));
SELECT pg_temp.check('signup trigger: OAuth "name" fallback', (SELECT full_name FROM profiles WHERE user_id = :B) = 'Bilal');
SELECT pg_temp.check('signup trigger: phone-only user (no email) still gets rows',
  EXISTS (SELECT 1 FROM profiles WHERE user_id = :C));
SELECT pg_temp.check('new profiles start not onboarded', (SELECT bool_and(onboarded_at IS NULL) FROM profiles));
UPDATE users SET role = 'admin' WHERE id = :C;

-- Staff two-step verification is a deployment setting; these tests run with it off (launch_test.sql turns it on).
INSERT INTO private.app_settings VALUES ('require_staff_mfa', 'off') ON CONFLICT (key) DO UPDATE SET value = 'off';

SET ROLE authenticated;

-- ---------- As A: listings ----------
SELECT set_config('request.jwt.claim.sub', :A, false);

SELECT pg_temp.expect_error('users: cannot promote self to admin',
  format('UPDATE users SET role = %L WHERE id = %L', 'admin', :A), 'permission denied');

-- saveProfileBundle: upserts must be repeatable (onConflict profile_id)
INSERT INTO user_preferences (profile_id, budget_min) SELECT id, 5000 FROM profiles WHERE user_id = :A
  ON CONFLICT (profile_id) DO UPDATE SET budget_min = EXCLUDED.budget_min;
INSERT INTO user_preferences (profile_id, budget_min) SELECT id, 9000 FROM profiles WHERE user_id = :A
  ON CONFLICT (profile_id) DO UPDATE SET budget_min = EXCLUDED.budget_min;
INSERT INTO house_rules (profile_id, visitors_allowed) SELECT id, true FROM profiles WHERE user_id = :A
  ON CONFLICT (profile_id) DO UPDATE SET visitors_allowed = EXCLUDED.visitors_allowed;
INSERT INTO house_rules (profile_id, visitors_allowed) SELECT id, false FROM profiles WHERE user_id = :A
  ON CONFLICT (profile_id) DO UPDATE SET visitors_allowed = EXCLUDED.visitors_allowed;
SELECT pg_temp.check('saveProfileBundle: second preferences save updates (no duplicate-key error)',
  (SELECT budget_min FROM user_preferences up JOIN profiles p ON p.id = up.profile_id WHERE p.user_id = :A) = 9000);
SELECT pg_temp.check('saveProfileBundle: house rules stay one row per profile',
  (SELECT count(*) FROM house_rules hr JOIN profiles p ON p.id = hr.profile_id WHERE p.user_id = :A) = 1);
UPDATE profiles SET onboarded_at = now() WHERE user_id = :A;

-- createProperty → create_property()
SELECT public.create_property(
  jsonb_build_object(
    'title','Sunny room in Koramangala','description','Bright room close to metro and cafes, fully furnished.',
    'monthly_rent',15000,'security_deposit',30000,'property_type','Independent Room','address','5th Block, Koramangala',
    'city','Ahmedabad','bedrooms',1,'bathrooms',1,'furnished','Semi','available_from',current_date::text,
    'gender_preference','Any','food_preference','Both'),
  ARRAY['Wi-Fi','AC','Not An Amenity']) AS listing_id \gset
SELECT pg_temp.check('createProperty: listing created and owned by caller',
  (SELECT owner_id FROM properties WHERE id = :'listing_id') = :A);
SELECT pg_temp.check('createProperty: "Wi-Fi" matched seed "WiFi"; unknown amenity ignored',
  (SELECT count(*) FROM property_amenities WHERE property_id = :'listing_id') = 2);

-- addPropertyImages → add_property_images()
SELECT public.add_property_images(:'listing_id', (SELECT jsonb_agg(jsonb_build_object('url', 'https://x.supabase.co/storage/v1/object/public/property-images/' || :'listing_id' || '/' || n || '.jpg', 'category', CASE WHEN n = 1 THEN 'Bedroom' WHEN n = 2 THEN 'Kitchen' ELSE '  ' END)) FROM generate_series(1,3) n));
SELECT pg_temp.check('addPropertyImages: orders 0..2, first is cover',
  (SELECT array_agg(display_order ORDER BY display_order) = ARRAY[0,1,2]
      AND bool_and(is_primary = (display_order = 0)) FROM property_images WHERE property_id = :'listing_id'));
DELETE FROM property_images WHERE property_id = :'listing_id' AND display_order = 1;
SELECT public.add_property_images(:'listing_id', jsonb_build_array(jsonb_build_object('url', 'https://x.supabase.co/storage/v1/object/public/property-images/' || :'listing_id' || '/' || '4.jpg')));
SELECT pg_temp.check('addPropertyImages after a delete: no order collision (next = max + 1)',
  (SELECT max(display_order) FROM property_images WHERE property_id = :'listing_id') = 3);
SELECT pg_temp.check('addPropertyImages: categories saved, blank category stored as NULL',
  (SELECT count(*) FILTER (WHERE category = 'Bedroom') = 1
       AND count(*) FILTER (WHERE category IS NULL) = 2 FROM property_images WHERE property_id = :'listing_id'));
-- No photo cap: 40 more in one call, then the order keeps counting.
SELECT public.add_property_images(:'listing_id', (SELECT jsonb_agg(jsonb_build_object('url', 'https://x.supabase.co/storage/v1/object/public/property-images/' || :'listing_id' || '/' || 'bulk' || n || '.jpg', 'category', 'Bathroom')) FROM generate_series(1,40) n));
SELECT pg_temp.check('addPropertyImages: no cap (43 photos on one listing, orders unique)',
  (SELECT count(*) = 43 AND count(DISTINCT display_order) = 43 FROM property_images WHERE property_id = :'listing_id'));
DELETE FROM property_images WHERE property_id = :'listing_id' AND category = 'Bathroom';

-- reorderPropertyImages → reorder_property_images()
SELECT array_agg(id ORDER BY display_order DESC) AS reversed FROM property_images WHERE property_id = :'listing_id' \gset
SELECT public.reorder_property_images(:'listing_id', :'reversed'::uuid[]);
SELECT pg_temp.check('reorderPropertyImages: full reverse (swaps through unique index) succeeds',
  (SELECT array_agg(id ORDER BY display_order) FROM property_images WHERE property_id = :'listing_id') = :'reversed'::uuid[]);
SELECT pg_temp.expect_error('reorderPropertyImages: incomplete list rejected',
  format('SELECT public.reorder_property_images(%L, %L::uuid[])', :'listing_id', (:'reversed'::uuid[])[1:1]), 'exactly once');

-- setPropertyStatus on a listing whose move-in date has passed (old CHECK constraint)
RESET ROLE;
UPDATE properties SET available_from = current_date - 30 WHERE id = :'listing_id';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false);
UPDATE properties SET status = 'paused' WHERE id = :'listing_id' AND owner_id = :A;
UPDATE properties SET status = 'active' WHERE id = :'listing_id' AND owner_id = :A;
SELECT pg_temp.check('setPropertyStatus: works after move-in date has passed',
  (SELECT status FROM properties WHERE id = :'listing_id') = 'active');

-- ---------- As B: matching, messaging, moderation ----------
SELECT set_config('request.jwt.claim.sub', :B, false);

SELECT pg_temp.check('searchRoommates: other users'' preferences readable',
  (SELECT budget_min FROM user_preferences up JOIN profiles p ON p.id = up.profile_id WHERE p.user_id = :A) = 9000);
SELECT pg_temp.check('getMarketplaceData: amenities of others'' active listings readable',
  (SELECT count(*) FROM property_amenities WHERE property_id = :'listing_id') = 2);
SELECT pg_temp.expect_error('reorderPropertyImages by non-owner rejected',
  format('SELECT public.reorder_property_images(%L, %L::uuid[])', :'listing_id', :'reversed'), 'Listing not found');

-- startConversation → start_conversation()
SELECT public.start_conversation(NULL, :'listing_id') AS conv \gset
SELECT public.start_conversation(NULL, :'listing_id') AS conv2 \gset
SELECT pg_temp.check('startConversation: repeat call returns the same conversation', :'conv' = :'conv2');
SELECT pg_temp.expect_error('startConversation: cannot message yourself',
  format('SELECT public.start_conversation(%L)', :B), 'yourself');

INSERT INTO messages (conversation_id, sender_id, content) VALUES (:'conv', :B, 'Hi, is the room still available?');
SELECT pg_temp.check('chat read: no RLS recursion, B sees own conversation + messages',
  (SELECT count(*) FROM messages WHERE conversation_id = :'conv') = 1
  AND (SELECT count(*) FROM conversation_participants WHERE conversation_id = :'conv') = 2);
SELECT pg_temp.check('last_message_at set by trigger',
  (SELECT last_message_at IS NOT NULL FROM conversations WHERE id = :'conv'));
SELECT pg_temp.expect_error('message length: empty message rejected',
  format('INSERT INTO messages (conversation_id, sender_id, content) VALUES (%L, %L, %L)', :'conv', :B, '   '), 'messages_content_length');
SELECT pg_temp.expect_error('cannot add self to someone else''s conversation',
  format('INSERT INTO conversation_participants (conversation_id, user_id) VALUES (%L, %L)', :'conv', :B), 'permission denied');

-- reportContent
INSERT INTO reports (reporter_id, target_type, target_id, reason) VALUES (:B, 'listing', :'listing_id', 'Spam');
SELECT pg_temp.expect_error('reportContent: duplicate open report rejected (→ "already reported")',
  format('INSERT INTO reports (reporter_id, target_type, target_id, reason) VALUES (%L, %L, %L, %L)', :B, 'listing', :'listing_id', 'Scam'),
  'idx_reports_one_open_per_target');

-- ---------- As A: read receipts, blocking ----------
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT public.mark_messages_read(:'conv');
SELECT pg_temp.check('markRead: partner''s message marked read',
  (SELECT read_at IS NOT NULL FROM messages WHERE conversation_id = :'conv' LIMIT 1));
INSERT INTO blocks (blocker_id, blocked_id) VALUES (:A, :B);
SELECT pg_temp.expect_error('blockUser: self-block rejected',
  format('INSERT INTO blocks (blocker_id, blocked_id) VALUES (%L, %L)', :A, :A), 'blocks_not_self');

SELECT set_config('request.jwt.claim.sub', :B, false);
SELECT pg_temp.expect_error('blocked: B can no longer send to A',
  format('INSERT INTO messages (conversation_id, sender_id, content) VALUES (%L, %L, %L)', :'conv', :B, 'hello?'), 'row-level security');
SELECT pg_temp.expect_error('blocked: B cannot start a new conversation with A',
  format('SELECT public.start_conversation(%L)', :A), 'can''t message');

-- ---------- As C (admin, not a participant) ----------
SELECT set_config('request.jwt.claim.sub', :C, false);
SELECT pg_temp.check('admin: sees report queue', (SELECT count(*) FROM reports) = 1);
SELECT pg_temp.check('users RLS: admin can read all users', (SELECT count(*) FROM users) = 3);

-- ---------- Anonymous ----------
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT pg_temp.check('users RLS: anonymous sees no emails', (SELECT count(*) FROM users) = 0);
RESET ROLE;

-- ---------------- Listing details (migration 018) ----------------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :C, false) \gset
SELECT public.create_property(jsonb_build_object(
  'title','Girls PG','description','Meals included','monthly_rent',8000,'security_deposit',0,'property_type','PG',
  'address','Satellite','city','Ahmedabad','bedrooms',1,'bathrooms',1,'furnished','Full','available_from',current_date::text,
  'gender_preference','Female','food_preference','Veg',
  'details', jsonb_build_object('kind','pg','occupancy','double','meals',jsonb_build_array('breakfast','dinner'),'bathroom','attached','nearby',jsonb_build_array('metro')))) AS pg_id \gset
SELECT pg_temp.check('details: saved with the listing and searchable by key',
  (SELECT details->>'kind' = 'pg' AND details @> '{"bathroom":"attached"}' FROM properties WHERE id = :'pg_id'));
SELECT pg_temp.check('details: listings without details default to an empty object',
  (SELECT bool_and(details = '{}'::jsonb) FROM properties WHERE id <> :'pg_id'));
RESET ROLE;
SELECT pg_temp.expect_error('details: must be a JSON object',
  format($q$UPDATE properties SET details = '[1,2]' WHERE id = %L$q$, :'pg_id'), 'properties_details_shape');

-- ---------------- Realtime (migration 020) ----------------
SELECT pg_temp.check('realtime: messages are published for live chat',
  EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages'));
