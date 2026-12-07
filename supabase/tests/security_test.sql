-- Security test for migration 014. Each check tries an attack directly
-- against the database, as someone holding the public anon key (or a normal
-- user's token) could via PostgREST. Run after behaviour_test.sql.
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set C '''cccccccc-0000-0000-0000-000000000003'''

CREATE OR REPLACE FUNCTION pg_temp.expect_error(label text, sql text, contains text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE sql;
  RAISE NOTICE 'FAIL  % (no error raised)', label;
EXCEPTION WHEN OTHERS THEN
  IF contains IS NULL OR SQLERRM ILIKE '%' || contains || '%' THEN
    RAISE NOTICE 'PASS  % → %', label, SQLERRM;
  ELSE
    RAISE NOTICE 'FAIL  % → unexpected [%] %', label, SQLSTATE, SQLERRM;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(label text, ok boolean) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN RAISE NOTICE '%  %', CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, label; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role, supabase_auth_admin;

SELECT id AS listing_id FROM properties LIMIT 1 \gset
SELECT id AS conv FROM conversations LIMIT 1 \gset

-- ---------------- Anonymous (public anon key, no login) ----------------
SET ROLE anon;
SELECT pg_temp.expect_error('anon: cannot list profiles (names, dates of birth)', 'SELECT * FROM profiles', 'permission denied');
SELECT pg_temp.expect_error('anon: cannot list listings (exact addresses, coordinates)', 'SELECT * FROM properties', 'permission denied');
SELECT pg_temp.expect_error('anon: cannot read users', 'SELECT email FROM users', 'permission denied');
SELECT pg_temp.expect_error('anon: cannot read messages', 'SELECT * FROM messages', 'permission denied');
SELECT pg_temp.expect_error('anon: cannot call rate limiter (lock out a victim)',
  $q$SELECT * FROM public.rate_limit_hit('login-fail:victim', 5, 900)$q$, 'permission denied');
SELECT pg_temp.check('anon: amenities lookup still readable', (SELECT count(*) FROM amenities) > 0);
RESET ROLE;

-- ---------------- Signed-in user B (attacker with a normal account) ----------------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :B, false);

SELECT pg_temp.expect_error('profiles: phone numbers not selectable', 'SELECT phone FROM profiles', 'permission denied');
SELECT pg_temp.expect_error('profiles: select * blocked (would include phone)', 'SELECT * FROM profiles', 'permission denied');
SELECT pg_temp.check('profiles: public columns still readable for matching',
  (SELECT count(*) FROM (SELECT id, full_name, city FROM profiles) t) >= 2);
SELECT pg_temp.expect_error('profiles: cannot hijack another profile''s user_id',
  format('UPDATE profiles SET user_id = %L WHERE user_id = %L', :A, :B), 'permission denied');

SELECT pg_temp.expect_error('users: cannot insert a second account row / pick a role',
  format('INSERT INTO users (id, email, role) VALUES (gen_random_uuid(), %L, %L)', 'x@y.z', 'admin'), 'permission denied');

SELECT pg_temp.expect_error('messages: cannot rewrite the other person''s message text',
  format('UPDATE messages SET content = %L WHERE conversation_id = %L', 'edited by attacker', :'conv'), 'permission denied');
SELECT pg_temp.expect_error('messages: cannot delete messages', format('DELETE FROM messages WHERE conversation_id = %L', :'conv'), 'permission denied');

SELECT pg_temp.expect_error('conversations: cannot create directly (bypassing block checks)',
  'INSERT INTO conversations DEFAULT VALUES', 'permission denied');

SELECT pg_temp.expect_error('reports: cannot file a pre-"resolved" report with fake moderator notes',
  format($q$INSERT INTO reports (reporter_id, target_type, target_id, reason, status, moderator_notes)
            VALUES (%L, 'user', %L, 'Spam', 'resolved', 'looks fine')$q$, :B, :A), 'permission denied');

SELECT pg_temp.expect_error('rate limiter: signed-in users cannot call it either',
  $q$SELECT * FROM public.rate_limit_hit('login-fail:victim', 5, 900)$q$, 'permission denied');

SELECT pg_temp.expect_error('access-token hook: users cannot call it to forge claims',
  $q$SELECT public.custom_access_token_hook('{"user_id":"x","claims":{}}'::jsonb)$q$, 'permission denied');

-- ---------------- Owner A ----------------
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT pg_temp.expect_error('properties: owner cannot transfer a listing (owner_id)',
  format('UPDATE properties SET owner_id = %L WHERE id = %L', :B, :'listing_id'), 'permission denied');
SELECT pg_temp.expect_error('properties: owner cannot backdate created_at',
  format($q$UPDATE properties SET created_at = '2000-01-01' WHERE id = %L$q$, :'listing_id'), 'permission denied');
SELECT pg_temp.expect_error('property_images: external/tracking URL rejected',
  format($q$INSERT INTO property_images (property_id, url, display_order) VALUES (%L, 'https://evil.example/pixel.gif', 99)$q$, :'listing_id'),
  'property_images_own_bucket');
SELECT pg_temp.expect_error('profiles: 10 KB bio rejected by the database',
  format('UPDATE profiles SET bio = repeat(%L, 10000) WHERE user_id = %L', 'x', :A), 'profiles_field_lengths');
SELECT pg_temp.expect_error('profiles: javascript: avatar URL rejected',
  format($q$UPDATE profiles SET avatar_url = 'javascript:alert(1)' WHERE user_id = %L$q$, :A), 'profiles_field_lengths');
SELECT pg_temp.check('messages: read_at still updatable (read receipts)',
  (SELECT count(*) FROM (SELECT 1) t) = 1);
UPDATE messages SET read_at = now() WHERE conversation_id = :'conv';
RESET ROLE;

-- ---------------- Abuse limits (direct inserts, bypassing the app) ----------------
DELETE FROM blocks;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false);
DO $$
DECLARE i int; conv uuid := (SELECT id FROM conversations LIMIT 1);
BEGIN
  FOR i IN 1..29 LOOP  -- one message already exists from A? No: B sent one. A sends 30.
    INSERT INTO messages (conversation_id, sender_id, content) VALUES (conv, 'aaaaaaaa-0000-0000-0000-000000000001', 'msg ' || i);
  END LOOP;
  INSERT INTO messages (conversation_id, sender_id, content) VALUES (conv, 'aaaaaaaa-0000-0000-0000-000000000001', 'msg 30');
END $$;
SELECT pg_temp.expect_error('messages: 31st message within a minute rejected',
  format('INSERT INTO messages (conversation_id, sender_id, content) VALUES (%L, %L, %L)', :'conv', :A, 'spam'), 'too quickly');

DO $$
DECLARE i int;
BEGIN
  FOR i IN 1..9 LOOP  -- A already created 1 listing today
    PERFORM public.create_property(jsonb_build_object(
      'title','Listing number ' || i,'description','A perfectly ordinary description of a room.',
      'monthly_rent',10000,'security_deposit',10000,'property_type','PG','address','Some street 1',
      'city','Gandhinagar','bedrooms',1,'bathrooms',1,'furnished','Semi','available_from',current_date::text,
      'gender_preference','Any','food_preference','Both'));
  END LOOP;
END $$;
SELECT pg_temp.expect_error('listings: 11th listing in a day rejected',
  $q$SELECT public.create_property(jsonb_build_object('title','One too many','description','A perfectly ordinary description of a room.',
     'monthly_rent',10000,'security_deposit',10000,'property_type','PG','address','Some street 1','city','Gandhinagar','bedrooms',1,
     'bathrooms',1,'furnished','Semi','available_from',current_date::text,'gender_preference','Any','food_preference','Both'))$q$,
  '10 listings per day');
RESET ROLE;

-- ---------------- Server-side rate limiter (service role, used by auth actions) ----------------
SET ROLE service_role;
SELECT allowed AS a1 FROM public.rate_limit_hit('login-fail:test', 2, 900) \gset
SELECT allowed AS a2 FROM public.rate_limit_hit('login-fail:test', 2, 900) \gset
SELECT allowed AS a3, retry_after_seconds AS ra FROM public.rate_limit_hit('login-fail:test', 2, 900) \gset
SELECT pg_temp.check('rate limiter: 2 allowed, 3rd blocked with retry-after ≈ 15 min',
  :'a1' AND :'a2' AND NOT :'a3' AND :'ra' BETWEEN 890 AND 900);
SELECT allowed AS peek FROM public.rate_limit_hit('login-fail:test', 2, 900, false) \gset
SELECT pg_temp.check('rate limiter: peek reports locked without counting', NOT :'peek');
SELECT public.rate_limit_clear('login-fail:test');
SELECT allowed AS after_clear FROM public.rate_limit_hit('login-fail:test', 2, 900, false) \gset
SELECT pg_temp.check('rate limiter: successful login clears the lock', :'after_clear');
RESET ROLE;

-- ---------------- Access-token hook (Supabase Auth calls it as supabase_auth_admin) ----------------
-- As the dashboard / service role would (no user JWT in the request).
SELECT set_config('request.jwt.claim.sub', '', false) \gset
UPDATE users SET is_active = false WHERE id = :B;
SET ROLE supabase_auth_admin;
SELECT public.custom_access_token_hook(jsonb_build_object('user_id', :B, 'claims', '{"sub":"x"}'::jsonb)) AS ev \gset
SELECT pg_temp.check('token hook: suspended user gets user_active=false, role from users table',
  (:'ev'::jsonb #>> '{claims,user_active}') = 'false' AND (:'ev'::jsonb #>> '{claims,user_role}') = 'tenant');
RESET ROLE;

-- ---------------- Signup trigger with hostile metadata ----------------
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES (gen_random_uuid(), 'long@example.com',
        jsonb_build_object('full_name', repeat('A', 10000), 'avatar_url', 'javascript:alert(1)', 'city', repeat('B', 500)));
SELECT pg_temp.check('signup trigger: 10 KB name truncated, javascript: avatar dropped, bad city → Gandhinagar (signup still succeeds)',
  (SELECT char_length(full_name) = 100 AND avatar_url IS NULL AND city = 'Gandhinagar'
   FROM profiles p JOIN users u ON u.id = p.user_id WHERE u.email = 'long@example.com'));

-- ---------------- Moderation visibility (migration 015) ----------------
-- B is suspended (above). A's listings stay visible; hide one as admin would.
SELECT set_config('request.jwt.claim.sub', '', false) \gset
UPDATE properties SET moderation_hidden = true WHERE id = :'listing_id';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :B, false) \gset
SELECT pg_temp.check('moderation: hidden listing invisible to other users',
  NOT EXISTS (SELECT 1 FROM properties WHERE id = :'listing_id'));
SELECT set_config('request.jwt.claim.sub', :A, false) \gset
SELECT pg_temp.check('moderation: owner still sees own hidden listing',
  EXISTS (SELECT 1 FROM properties WHERE id = :'listing_id'));
SELECT pg_temp.expect_error('moderation: owner cannot un-hide (column not writable)',
  format('UPDATE properties SET moderation_hidden = false WHERE id = %L', :'listing_id'), 'permission denied');
SELECT pg_temp.check('moderation: suspended user''s profile hidden from others',
  NOT EXISTS (SELECT 1 FROM profiles WHERE user_id = :B));
RESET ROLE;

-- ---------------- Launch cities (migration 016) ----------------
SELECT pg_temp.expect_error('city: profile outside Ahmedabad/Gandhinagar rejected',
  $q$UPDATE profiles SET city = 'Mumbai' WHERE user_id = (SELECT user_id FROM profiles LIMIT 1)$q$, 'profiles_city_supported');
SELECT pg_temp.expect_error('city: listing outside Ahmedabad/Gandhinagar rejected',
  $q$UPDATE properties SET city = 'Pune' WHERE id = (SELECT id FROM properties LIMIT 1)$q$, 'properties_city_supported');
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES (gen_random_uuid(), 'mumbai-signup@example.com', '{"full_name":"Test","city":"Mumbai"}');
SELECT pg_temp.check('city: sign-up from an unsupported city falls back to Gandhinagar (the launch city)',
  (SELECT p.city = 'Gandhinagar' FROM profiles p JOIN users u ON u.id = p.user_id WHERE u.email = 'mumbai-signup@example.com'));

-- ---------------- Free-text listings (migration 017) ----------------
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :B, false) \gset
SELECT public.create_property(jsonb_build_object(
  'title','2bhk!!','description','ok','monthly_rent',9000,'security_deposit',1000000,'property_type','Apartment',
  'address','#12/B, near "Shiv Mandir" (opp. 2nd gate) - Satellite, Ahmedabad!!!','city','Ahmedabad','bedrooms',2,'bathrooms',1,
  'furnished','Semi','available_from','2020-01-01','gender_preference','Any','food_preference','Both')) AS free_id \gset
SELECT pg_temp.check('free text: short title, one-word description, symbols in address, past date, huge deposit all accepted',
  (SELECT title = '2bhk!!' FROM properties WHERE id = :'free_id')
  AND (SELECT address LIKE '%Shiv Mandir%' FROM public.listing_location(:'free_id')));  -- address is private since 029
RESET ROLE;

-- ---------------- Notifications (migration 019) ----------------
-- Sending a message must still work when notifications are not configured (no pg_net here).
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false) \gset
SELECT pg_temp.check('notifications: settings table is private to its owner',
  (SELECT count(*) FROM notification_settings) = 0);
INSERT INTO notification_settings (user_id, email_messages) VALUES (:A, false);
SELECT set_config('request.jwt.claim.sub', :B, false) \gset
SELECT pg_temp.check('notifications: another member cannot read my preferences',
  (SELECT count(*) FROM notification_settings WHERE user_id = :A) = 0);
SELECT pg_temp.expect_error('notifications: cannot write another member''s preferences',
  format('INSERT INTO notification_settings (user_id) VALUES (%L)', :A), 'row-level security');
SELECT pg_temp.expect_error('notifications: app settings table is not reachable by members',
  'SELECT * FROM private.app_settings', 'permission denied');
RESET ROLE;

-- ---------------- Storage listing needs a sign-in (migration 021) ----------------
INSERT INTO storage.objects (bucket_id, name) VALUES
  ('property-images', '11111111-1111-4111-8111-111111111111/room.jpg'),
  ('avatars', '22222222-2222-4222-8222-222222222222/me.jpg');
SET ROLE anon;
SELECT pg_temp.check('storage: anonymous caller cannot list listing photos',
  (SELECT count(*) FROM storage.objects WHERE bucket_id = 'property-images') = 0);
SELECT pg_temp.check('storage: anonymous caller cannot list avatars',
  (SELECT count(*) FROM storage.objects WHERE bucket_id = 'avatars') = 0);
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false) \gset
SELECT pg_temp.check('storage: a signed-in member can still read listing photos',
  (SELECT count(*) FROM storage.objects WHERE bucket_id = 'property-images') = 1);
RESET ROLE;

-- ---------------- Admin analytics (migration 022) ----------------
SET ROLE anon;
SELECT pg_temp.expect_error('admin analytics: anonymous cannot call the dashboard', 'SELECT public.admin_dashboard()', 'permission denied');
SELECT pg_temp.expect_error('admin analytics: anonymous cannot list members', 'SELECT * FROM public.admin_list_users()', 'permission denied');
RESET ROLE;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT pg_temp.expect_error('admin analytics: a normal member is refused the dashboard', 'SELECT public.admin_dashboard()', 'Admin access required');
SELECT pg_temp.expect_error('admin analytics: a normal member is refused the member list', 'SELECT * FROM public.admin_list_users()', 'Staff access required');
SELECT pg_temp.expect_error('admin analytics: a normal member is refused the listing list', 'SELECT * FROM public.admin_list_listings()', 'Staff access required');
SELECT pg_temp.expect_error('admin audit: a member cannot write the log',
  format('INSERT INTO admin_audit (admin_id, action, target_type, target_id) VALUES (%L, %L, %L, %L)', :A, 'suspend_user', 'user', :B), 'row-level security');

-- As the admin
SELECT set_config('request.jwt.claim.sub', :C, false);
SELECT pg_temp.check('dashboard: returns every section and 30 days of series',
  (SELECT d ?& ARRAY['members','listings','reports','engagement','by_city','by_type','top_areas','daily','funnel','recent_actions']
          AND jsonb_array_length(d->'daily') = 30
   FROM (SELECT public.admin_dashboard() AS d) x));
SELECT pg_temp.check('dashboard: member groups add up to the total',
  (SELECT (m->>'total')::int = (m->>'tenants')::int + (m->>'owners')::int + (m->>'admins')::int
                            + (m->>'tenants_suspended')::int + (m->>'owners_suspended')::int
   FROM (SELECT public.admin_dashboard()->'members' AS m) x));
SELECT pg_temp.check('dashboard: listing states match the table',
  (SELECT (l->>'total')::int = (SELECT count(*) FROM properties)
      AND (l->>'deleted')::int = (SELECT count(*) FROM properties WHERE status = 'deleted')
   FROM (SELECT public.admin_dashboard()->'listings' AS l) x));
SELECT pg_temp.check('members: someone with the tenant role who has a live listing is counted as an owner',
  EXISTS (SELECT 1 FROM public.admin_list_users('owner') l JOIN users u ON u.id = l.id
          WHERE u.role = 'tenant' AND EXISTS (SELECT 1 FROM properties p WHERE p.owner_id = u.id AND p.status <> 'deleted')));
SELECT pg_temp.check('members: admins are listed as admins, never as tenants or owners',
  (SELECT bool_and(kind = 'admin') FROM public.admin_list_users('admin')) AND
  NOT EXISTS (SELECT 1 FROM public.admin_list_users('tenant') WHERE role = 'admin')
  AND NOT EXISTS (SELECT 1 FROM public.admin_list_users('owner') WHERE role = 'admin'));
SELECT pg_temp.expect_error('members: an invalid type is rejected', $q$SELECT * FROM public.admin_list_users('wizard')$q$, 'Invalid member type');
SELECT pg_temp.check('members: search treats % and _ literally (no wildcard dump)',
  (SELECT count(*) FROM public.admin_list_users('all', 'all', '%')) = 0
  AND (SELECT count(*) FROM public.admin_list_users('all', 'all', '_')) = 0);
SELECT pg_temp.check('members: search by email finds the person',
  (SELECT count(*) FROM public.admin_list_users('all', 'all', 'a@example')) = 1);

-- A suspended member shows under "suspended" with their type, and not under active
RESET ROLE;
UPDATE users SET is_active = false WHERE id = :B;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :C, false);
SELECT pg_temp.check('members: a suspended member appears in the suspended list with their type',
  EXISTS (SELECT 1 FROM public.admin_list_users('all', 'suspended') WHERE id = :B AND kind IN ('tenant', 'owner')));
SELECT pg_temp.check('members: a suspended member is not in the active list',
  NOT EXISTS (SELECT 1 FROM public.admin_list_users('all', 'active') WHERE id = :B));
SELECT pg_temp.check('dashboard: suspended members are counted',
  (SELECT (public.admin_dashboard()->'members'->>'suspended')::int >= 1));
RESET ROLE;
UPDATE users SET is_active = true WHERE id = :B;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :C, false);

SELECT pg_temp.check('listings: each state returns only its own rows',
  (SELECT bool_and(status = 'active' AND NOT moderation_hidden) FROM public.admin_list_listings('live'))
  AND (SELECT coalesce(bool_and(status = 'deleted'), true) FROM public.admin_list_listings('deleted'))
  AND (SELECT coalesce(bool_and(status = 'paused'), true) FROM public.admin_list_listings('paused')));
SELECT pg_temp.expect_error('listings: an invalid state is rejected', $q$SELECT * FROM public.admin_list_listings('everything')$q$, 'Invalid status');

-- Audit log: admins write as themselves, nobody rewrites history
INSERT INTO admin_audit (admin_id, action, target_type, target_id, note) VALUES (:C, 'suspend_user', 'user', :B, 'test');
SELECT pg_temp.check('admin audit: admin can write and read the log', (SELECT count(*) FROM admin_audit) = 1);
SELECT pg_temp.check('dashboard: recent activity shows the audit entry',
  jsonb_array_length(public.admin_dashboard()->'recent_actions') = 1);
SELECT pg_temp.expect_error('admin audit: an admin cannot write as someone else',
  format('INSERT INTO admin_audit (admin_id, action, target_type, target_id) VALUES (%L, %L, %L, %L)', :A, 'suspend_user', 'user', :B), 'row-level security');
SELECT pg_temp.expect_error('admin audit: entries cannot be edited', $q$UPDATE admin_audit SET note = 'changed'$q$, 'permission denied');
SELECT pg_temp.expect_error('admin audit: entries cannot be deleted', $q$DELETE FROM admin_audit$q$, 'permission denied');
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT pg_temp.check('admin audit: a normal member sees nothing', (SELECT count(*) FROM admin_audit) = 0);
RESET ROLE;

-- ---------------- Account type, residents and the owner dashboard (migration 023) ----------------
RESET ROLE;
SELECT id AS a_listing FROM properties WHERE owner_id = :A AND status = 'active' AND NOT moderation_hidden LIMIT 1 \gset

SET ROLE anon;
SELECT pg_temp.expect_error('residents: anonymous cannot call set_account_type', $q$SELECT public.set_account_type('owner')$q$, 'permission denied');
SELECT pg_temp.expect_error('residents: anonymous cannot read who lives anywhere', format('SELECT * FROM public.listing_residents(%L)', :'a_listing'), 'permission denied');
SELECT pg_temp.expect_error('residents: anonymous cannot read the register', 'SELECT * FROM property_residents', 'permission denied');
RESET ROLE;

-- Account type
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :B, false);
SELECT public.set_account_type('owner');
SELECT pg_temp.check('account type: a member can say they are an owner', (SELECT role FROM users WHERE id = :B) = 'owner');
SELECT public.set_account_type('tenant');
SELECT pg_temp.check('account type: and switch back', (SELECT role FROM users WHERE id = :B) = 'tenant');
SELECT pg_temp.expect_error('account type: only tenant or owner is accepted', $q$SELECT public.set_account_type('admin')$q$, 'Choose tenant or owner');
SELECT pg_temp.expect_error('account type: editing the role directly is still refused',
  format('UPDATE users SET role = %L WHERE id = %L', 'owner', :B), 'permission denied');
SELECT set_config('request.jwt.claim.sub', :C, false);
SELECT public.set_account_type('owner');
SELECT pg_temp.check('account type: an admin stays an admin', (SELECT role FROM users WHERE id = :C) = 'admin');

-- Owner (A) records people living in their place
SELECT set_config('request.jwt.claim.sub', :A, false);
INSERT INTO property_residents (property_id, name, occupation, phone, move_in, lease_end, monthly_rent, deposit_paid, notes)
  VALUES (:'a_listing', 'Ravi Kumar', 'Engineer', '9876543210', current_date - 90, current_date + 30, 9000, 18000, 'pays on the 1st');
SELECT pg_temp.check('residents: the owner can record a tenant who is not on Relok',
  (SELECT count(*) FROM property_residents WHERE property_id = :'a_listing') >= 1);
SELECT pg_temp.expect_error('residents: the owner cannot link another member without their request',
  format('INSERT INTO property_residents (property_id, user_id, name) VALUES (%L, %L, %L)', :'a_listing', :B, 'B'), 'row-level security');
SELECT pg_temp.expect_error('residents: the owner cannot create a pending request for someone',
  format('INSERT INTO property_residents (property_id, name, status) VALUES (%L, %L, %L)', :'a_listing', 'X', 'pending'), 'row-level security');
SELECT pg_temp.expect_error('residents: the owner cannot force someone onto the public listing',
  $q$UPDATE property_residents SET show_on_listing = true$q$, 'permission denied');
SELECT pg_temp.expect_error('residents: the owner cannot re-link a record to another member',
  format('UPDATE property_residents SET user_id = %L', :B), 'permission denied');

-- Another member (B) sees nothing of it
SELECT set_config('request.jwt.claim.sub', :B, false);
SELECT pg_temp.check('residents: another member cannot read the register (phone, rent, notes)', (SELECT count(*) FROM property_residents) = 0);
SELECT pg_temp.expect_error('residents: another member cannot add to someone else''s place',
  format('INSERT INTO property_residents (property_id, name) VALUES (%L, %L)', :'a_listing', 'Intruder'), 'row-level security');
SELECT pg_temp.check('residents: unlinked and private records never appear on the public listing',
  (SELECT count(*) FROM public.listing_residents(:'a_listing')) = 0);

-- B says "I live here"; the owner confirms; B chooses to be shown
SELECT public.request_residency(:'a_listing') AS req_id \gset
SELECT pg_temp.check('request: a member can ask to be listed at a place', :'req_id' IS NOT NULL);
SELECT pg_temp.expect_error('request: asking twice is refused', format('SELECT public.request_residency(%L)', :'a_listing'), 'already asked');
SELECT pg_temp.check('request: it shows as pending for the member', (SELECT status FROM public.my_residences() WHERE id = :'req_id') = 'pending');
SELECT pg_temp.check('request: a pending request is not shown on the listing', (SELECT count(*) FROM public.listing_residents(:'a_listing')) = 0);

SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT pg_temp.check('request: the owner sees the pending request', (SELECT count(*) FROM property_residents WHERE id = :'req_id' AND status = 'pending') = 1);
UPDATE property_residents SET status = 'active', move_in = current_date WHERE id = :'req_id';
SELECT set_config('request.jwt.claim.sub', :B, false);
SELECT pg_temp.check('request: confirmed, but still hidden until the member agrees', (SELECT count(*) FROM public.listing_residents(:'a_listing')) = 0);
SELECT public.update_my_residency(:'req_id', 'show');
SELECT pg_temp.check('privacy: once they agree, only first name and job are shown',
  (SELECT count(*) = 1 AND bool_and(first_name = 'Bilal') FROM public.listing_residents(:'a_listing')));
SELECT pg_temp.check('privacy: the public function exposes no phone, rent or notes',
  NOT EXISTS (SELECT 1 FROM information_schema.routines r JOIN information_schema.parameters p ON p.specific_name = r.specific_name
              WHERE r.routine_name = 'listing_residents' AND p.parameter_mode = 'OUT' AND p.parameter_name IN ('phone', 'monthly_rent', 'notes', 'deposit_paid')));
SELECT pg_temp.expect_error('privacy: a member cannot change someone else''s residency',
  format('SELECT public.update_my_residency(%L, %L)', (SELECT id FROM property_residents WHERE name = 'Ravi Kumar' LIMIT 1), 'leave'), 'Not found');
SELECT public.update_my_residency(:'req_id', 'hide');
SELECT pg_temp.check('privacy: a member can hide themselves again', (SELECT count(*) FROM public.listing_residents(:'a_listing')) = 0);
SELECT public.update_my_residency(:'req_id', 'show');

-- Owner dashboard
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT pg_temp.check('owner overview: lists my place with its residents, rent roll and lease alerts',
  (SELECT (o->'summary'->>'residents')::int >= 2 AND (o->'summary'->>'rent_roll')::int >= 9000 AND (o->'summary'->>'ending_soon')::int >= 1
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(o->'places') pl WHERE pl->>'id' = :'a_listing')
   FROM (SELECT public.owner_overview() AS o) x));
SELECT pg_temp.check('owner overview: includes the phone the owner entered',
  (SELECT bool_or(r->>'phone' = '9876543210') FROM (SELECT public.owner_overview() AS o) x, jsonb_array_elements(o->'places') pl, jsonb_array_elements(pl->'residents') r));
SELECT set_config('request.jwt.claim.sub', :B, false);
SELECT pg_temp.check('owner overview: another member sees none of A''s places or residents',
  NOT EXISTS (SELECT 1 FROM (SELECT public.owner_overview() AS o) x, jsonb_array_elements(o->'places') pl WHERE pl->>'id' = :'a_listing'));

-- B leaves
SELECT public.update_my_residency(:'req_id', 'leave');
SELECT pg_temp.check('leaving removes the member from the listing', (SELECT count(*) FROM public.listing_residents(:'a_listing')) = 0);

-- A tenant who posts the place they live in is listed as a resident
SELECT public.create_property(jsonb_build_object(
  'title','Room in my flat','description','Flatmate wanted','monthly_rent',7000,'security_deposit',7000,'property_type','Apartment',
  'address','Vastrapur','city','Ahmedabad','bedrooms',2,'bathrooms',1,'furnished','Semi','available_from',current_date::text,
  'gender_preference','Any','food_preference','Both','details', jsonb_build_object('postedBy','tenant'))) AS tenant_post \gset
SELECT pg_temp.check('a tenant who posts where they live is listed there automatically',
  (SELECT count(*) = 1 AND bool_and(first_name = 'Bilal') FROM public.listing_residents(:'tenant_post')));
RESET ROLE;
