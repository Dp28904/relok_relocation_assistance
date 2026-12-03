-- Tests for migration 024 (launch readiness). Run after behaviour_test and security_test.
-- A and B are ordinary members, C is an admin (created by behaviour_test).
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
    RAISE NOTICE 'PASS  % → [%] %', label, SQLSTATE, SQLERRM;
  ELSE
    RAISE NOTICE 'FAIL  % → unexpected [%] %', label, SQLSTATE, SQLERRM;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.check(label text, ok boolean) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN RAISE NOTICE '%  %', CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, label; END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

-- A owns a listing, B owns none. (Earlier suites used up A's 10-listings-a-day allowance, so age those rows first.)
UPDATE properties SET created_at = now() - interval '3 days' WHERE owner_id = :A;
SELECT set_config('request.jwt.claim.sub', :A, false) \gset
SET ROLE authenticated;
SELECT public.create_property(jsonb_build_object(
  'title','Lifecycle room','description','For lifecycle tests','monthly_rent',8000,'security_deposit',8000,'property_type','Apartment',
  'address','Navrangpura','city','Ahmedabad','bedrooms',1,'bathrooms',1,'furnished','Semi','available_from',current_date::text,
  'gender_preference','Any','food_preference','Both')) AS life \gset
RESET ROLE;

-- ===================================================================== two-step verification
DELETE FROM private.app_settings WHERE key = 'require_staff_mfa';   -- production default: ON
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :C, false);
SELECT set_config('request.jwt.claim.aal', 'aal1', false);
SELECT pg_temp.check('2FA on: an admin with only a password is NOT an admin to the database', NOT public.is_admin());
SELECT pg_temp.expect_error('2FA on: password-only admin cannot open the dashboard', 'SELECT public.admin_dashboard()', 'Admin access required');
SELECT pg_temp.expect_error('2FA on: password-only admin cannot list members', 'SELECT * FROM public.admin_list_users()', 'Staff access required');
SELECT pg_temp.check('2FA on: password-only admin cannot read the report queue through the API', (SELECT count(*) FROM reports) = 0);
SELECT set_config('request.jwt.claim.aal', 'aal2', false);
SELECT pg_temp.check('2FA on: after a TOTP code the admin works', public.is_admin() AND public.is_staff());
SELECT pg_temp.check('2FA on: dashboard opens at aal2', (SELECT (public.admin_dashboard())->'members' IS NOT NULL));
SELECT set_config('request.jwt.claim.aal', '', false);
SELECT pg_temp.check('2FA on: no aal claim at all is treated as password-only', NOT public.is_admin());
RESET ROLE;
INSERT INTO private.app_settings VALUES ('require_staff_mfa', 'off') ON CONFLICT (key) DO UPDATE SET value = 'off';
SET ROLE authenticated;
SELECT pg_temp.check('2FA off (development): admin works with a password alone', public.is_admin());
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT pg_temp.check('a normal member is not staff, whatever the 2FA setting', NOT public.is_staff() AND NOT public.is_admin());
RESET ROLE;
-- The rest of this file runs with 2FA on and an aal2 session, like production.
DELETE FROM private.app_settings WHERE key = 'require_staff_mfa';
SELECT set_config('request.jwt.claim.aal', 'aal2', false) \gset

-- ===================================================================== moderators
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :B, false);
SELECT pg_temp.expect_error('moderator: a member cannot make themselves a moderator',
  format('UPDATE users SET is_moderator = true WHERE id = %L', :B), 'permission denied');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false) \gset
UPDATE users SET is_moderator = true WHERE id = :B;        -- the app does this with the service key
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :B, false);
SELECT pg_temp.check('moderator: is staff but not admin', public.is_staff() AND NOT public.is_admin());
SELECT pg_temp.expect_error('moderator: cannot see the analytics dashboard', 'SELECT public.admin_dashboard()', 'Admin access required');
SELECT pg_temp.check('moderator: can list members', (SELECT count(*) FROM public.admin_list_users()) >= 3);
SELECT pg_temp.check('moderator: can filter the moderator list', (SELECT bool_and(is_moderator) AND count(*) = 1 FROM public.admin_list_users('moderator')));
SELECT pg_temp.check('moderator: can list listings', (SELECT count(*) FROM public.admin_list_listings()) >= 1);
SELECT pg_temp.check('moderator: cannot read the audit log', (SELECT count(*) FROM admin_audit) = 0);
INSERT INTO admin_audit (admin_id, action, target_type, target_id, note) VALUES (:B, 'report_status', 'report', gen_random_uuid(), 'moderator note');
SELECT pg_temp.check('moderator: can write to the audit log as themselves', true);
SELECT pg_temp.expect_error('moderator: cannot write an audit line as someone else',
  format('INSERT INTO admin_audit (admin_id, action, target_type, target_id) VALUES (%L, %L, %L, gen_random_uuid())', :C, 'report_status', 'report'), 'row-level security');
UPDATE reports SET status = 'in_review', moderator_id = :B WHERE id = (SELECT id FROM reports LIMIT 1);
SELECT pg_temp.check('moderator: can work the report queue', (SELECT status FROM reports LIMIT 1) = 'in_review');
SELECT pg_temp.expect_error('moderator: cannot promote anyone to admin',
  format('UPDATE users SET role = %L WHERE id = %L', 'admin', :A), 'permission denied');
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT pg_temp.expect_error('a normal member is refused the member list', 'SELECT * FROM public.admin_list_users()', 'Staff access required');
SELECT pg_temp.check('a normal member cannot read the audit log through the API', (SELECT count(*) FROM admin_audit) = 0);
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false) \gset
UPDATE users SET is_moderator = false WHERE id = :B;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :B, false);
SELECT pg_temp.check('moderator: access ends the moment the flag is removed', NOT public.is_staff());
RESET ROLE;

-- ===================================================================== listing lifecycle
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT public.set_listing_lifecycle(:'life', 'rented');
SELECT pg_temp.check('rented: the listing is paused and stamped', (SELECT status = 'paused' AND filled_at IS NOT NULL FROM properties WHERE id = :'life'));
SELECT public.set_listing_lifecycle(:'life', 'renew');
SELECT pg_temp.check('renew: live again, no longer marked rented',
  (SELECT status = 'active' AND filled_at IS NULL AND renew_reminded_at IS NULL AND auto_paused_at IS NULL FROM properties WHERE id = :'life'));
SELECT pg_temp.expect_error('lifecycle: owners cannot write the rented stamp directly',
  format('UPDATE properties SET filled_at = now() WHERE id = %L', :'life'), 'permission denied');
SELECT pg_temp.expect_error('lifecycle: owners cannot push the confirmation date forward directly',
  format('UPDATE properties SET last_confirmed_at = now() WHERE id = %L', :'life'), 'permission denied');
SELECT pg_temp.expect_error('lifecycle: an unknown action is refused', format('SELECT public.set_listing_lifecycle(%L, %L)', :'life', 'explode'), 'Unknown action');
SELECT set_config('request.jwt.claim.sub', :B, false);
SELECT pg_temp.expect_error('lifecycle: another member cannot mark my place rented', format('SELECT public.set_listing_lifecycle(%L, %L)', :'life', 'rented'), 'Listing not found');
SELECT pg_temp.expect_error('lifecycle: another member cannot renew my place', format('SELECT public.set_listing_lifecycle(%L, %L)', :'life', 'renew'), 'Listing not found');
RESET ROLE;
SET ROLE anon;
SELECT pg_temp.expect_error('lifecycle: anonymous cannot call it', format('SELECT public.set_listing_lifecycle(%L, %L)', :'life', 'renew'), 'permission denied');
RESET ROLE;

-- pausing by hand and resuming counts as confirming the listing
UPDATE properties SET last_confirmed_at = now() - interval '20 days' WHERE id = :'life';
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false);
UPDATE properties SET status = 'paused' WHERE id = :'life';
UPDATE properties SET status = 'active' WHERE id = :'life';
SELECT pg_temp.check('resuming a paused listing resets its 30-day clock', (SELECT last_confirmed_at > now() - interval '1 minute' FROM properties WHERE id = :'life'));
RESET ROLE;

-- ===================================================================== daily freshness job
SET ROLE authenticated;
SELECT pg_temp.expect_error('freshness job: members cannot run it', 'SELECT public.run_listing_freshness()', 'permission denied');
SELECT set_config('request.jwt.claim.sub', :C, false);
SELECT pg_temp.expect_error('freshness job: not even an admin through the API', 'SELECT public.run_listing_freshness()', 'permission denied');
RESET ROLE;
SET ROLE anon;
SELECT pg_temp.expect_error('freshness job: not the public key', 'SELECT public.run_listing_freshness()', 'permission denied');
RESET ROLE;

SET ROLE service_role;
SELECT pg_temp.expect_error('freshness job: nonsense periods are refused', 'SELECT public.run_listing_freshness(5, 9)', 'Invalid periods');
SELECT pg_temp.check('freshness job: a fresh listing is left alone',
  (SELECT jsonb_array_length(r->'expired') + jsonb_array_length(r->'reminded') = 0 FROM (SELECT public.run_listing_freshness() AS r) x));
RESET ROLE;

UPDATE properties SET last_confirmed_at = now() - interval '25 days' WHERE id = :'life';
SET ROLE service_role;
SELECT public.run_listing_freshness() AS run1 \gset
SELECT pg_temp.check('freshness job: 25 days old gets a reminder, stays live',
  (:'run1'::jsonb->'reminded') @> jsonb_build_array(jsonb_build_object('id', :'life'::text)) AND jsonb_array_length(:'run1'::jsonb->'expired') = 0
  AND (SELECT status = 'active' AND renew_reminded_at IS NOT NULL FROM properties WHERE id = :'life'));
SELECT public.run_listing_freshness() AS run2 \gset
SELECT pg_temp.check('freshness job: running again does not remind twice', jsonb_array_length(:'run2'::jsonb->'reminded') = 0);
RESET ROLE;

UPDATE properties SET last_confirmed_at = now() - interval '31 days' WHERE id = :'life';
SET ROLE service_role;
SELECT public.run_listing_freshness() AS run3 \gset
SELECT pg_temp.check('freshness job: 31 days old is paused automatically',
  (:'run3'::jsonb->'expired') @> jsonb_build_array(jsonb_build_object('id', :'life'::text))
  AND (SELECT status = 'paused' AND auto_paused_at IS NOT NULL AND filled_at IS NULL FROM properties WHERE id = :'life'));
SELECT public.run_listing_freshness() AS run4 \gset
SELECT pg_temp.check('freshness job: an expired listing is not processed again', jsonb_array_length(:'run4'::jsonb->'expired') = 0);
SELECT pg_temp.check('freshness job: it asks for the email to be sent', (:'run3'::jsonb->'expired'->0->>'send')::boolean);
RESET ROLE;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT public.set_listing_lifecycle(:'life', 'renew');
SELECT pg_temp.check('an auto-paused listing comes back with one tap', (SELECT status = 'active' AND auto_paused_at IS NULL AND renew_reminded_at IS NULL FROM properties WHERE id = :'life'));
RESET ROLE;

-- edge cases for the job
UPDATE properties SET last_confirmed_at = now() - interval '40 days', status = 'deleted', deleted_at = now() WHERE id = :'life';
SET ROLE service_role;
SELECT pg_temp.check('edge: a deleted listing is never touched by the job',
  (SELECT jsonb_array_length(r->'expired') + jsonb_array_length(r->'reminded') = 0 FROM (SELECT public.run_listing_freshness() AS r) x)
  AND (SELECT status = 'deleted' AND auto_paused_at IS NULL FROM properties WHERE id = :'life'));
RESET ROLE;
UPDATE properties SET status = 'active', deleted_at = NULL, last_confirmed_at = now() - interval '40 days', available_from = current_date - 90 WHERE id = :'life';
UPDATE properties SET last_confirmed_at = now() - interval '40 days' WHERE id = :'life';
INSERT INTO notification_settings (user_id, email_updates) VALUES (:A, false) ON CONFLICT (user_id) DO UPDATE SET email_updates = false;
SET ROLE service_role;
SELECT public.run_listing_freshness() AS run5 \gset
SELECT pg_temp.check('edge: a move-in date in the past does not stop the listing being paused (no CHECK failure)',
  (SELECT status = 'paused' FROM properties WHERE id = :'life'));
SELECT pg_temp.check('edge: an owner who switched updates off is not emailed, but the listing is still paused',
  NOT (:'run5'::jsonb->'expired'->0->>'send')::boolean);
RESET ROLE;
UPDATE notification_settings SET email_updates = true WHERE user_id = :A;

-- ===================================================================== appeals
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT pg_temp.expect_error('appeals: a member cannot write an appeal through the API',
  format('INSERT INTO appeals (user_id, message) VALUES (%L, %L)', :A, 'please let me back in'), 'permission denied');
SELECT pg_temp.check('appeals: a member sees none', (SELECT count(*) FROM appeals) = 0);
RESET ROLE;
INSERT INTO appeals (user_id, message) VALUES (:B, 'I think this was a mistake, please review');
SELECT pg_temp.expect_error('appeals: only one open appeal per person',
  format('INSERT INTO appeals (user_id, message) VALUES (%L, %L)', :B, 'sending a second one'), 'duplicate key');
SELECT pg_temp.expect_error('appeals: too-short messages are refused',
  format('INSERT INTO appeals (user_id, message) VALUES (%L, %L)', :A, 'hi'), 'violates check');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT pg_temp.check('appeals: another member cannot read B''s appeal', (SELECT count(*) FROM appeals) = 0);
SELECT set_config('request.jwt.claim.sub', :C, false);
SELECT pg_temp.check('appeals: an admin can read them', (SELECT count(*) FROM appeals) = 1);
UPDATE appeals SET status = 'declined', decided_by = :C, decided_at = now(), decision_note = 'Evidence reviewed' WHERE status = 'open';
SELECT pg_temp.check('appeals: an admin can decide', (SELECT status = 'declined' FROM appeals LIMIT 1));
SELECT pg_temp.expect_error('appeals: the appeal text cannot be rewritten',
  $q$UPDATE appeals SET message = 'changed after the fact'$q$, 'permission denied');
RESET ROLE;
INSERT INTO appeals (user_id, message) VALUES (:B, 'A new appeal after the first was declined');
SELECT pg_temp.check('appeals: after a decision the person can appeal again', (SELECT count(*) FROM appeals WHERE user_id = :B) = 2);

-- ===================================================================== feedback
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false);
INSERT INTO feedback (user_id, category, message, page) VALUES (:A, 'problem', 'The map does not load on my phone', '/home');
SELECT pg_temp.check('feedback: a member can send it', true);
SELECT pg_temp.expect_error('feedback: not in someone else''s name',
  format('INSERT INTO feedback (user_id, category, message) VALUES (%L, %L, %L)', :B, 'idea', 'impersonated feedback'), 'row-level security');
SELECT pg_temp.expect_error('feedback: an empty message is refused',
  format('INSERT INTO feedback (user_id, category, message) VALUES (%L, %L, %L)', :A, 'idea', ''), 'violates check');
SELECT pg_temp.expect_error('feedback: an invented category is refused',
  format('INSERT INTO feedback (user_id, category, message) VALUES (%L, %L, %L)', :A, 'hack', 'some message here'), 'violates check');
SELECT pg_temp.check('feedback: members cannot read it back (even their own)', (SELECT count(*) FROM feedback) = 0);
UPDATE feedback SET status = 'done';
SELECT pg_temp.check('feedback: a member''s attempt to mark it done changes nothing', (SELECT count(*) FROM feedback WHERE status = 'done') = 0);
DO $$ BEGIN
  FOR i IN 1..25 LOOP
    BEGIN INSERT INTO feedback (user_id, category, message) VALUES (current_setting('request.jwt.claim.sub')::uuid, 'idea', 'bulk feedback number ' || i);
    EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS  feedback: spam stops after % messages today → %', i, SQLERRM; EXIT; END;
  END LOOP;
END $$;
SELECT set_config('request.jwt.claim.sub', :C, false);
SELECT pg_temp.check('feedback: staff can read it', (SELECT count(*) FROM feedback) >= 2);
UPDATE feedback SET status = 'seen' WHERE category = 'problem';
SELECT pg_temp.check('feedback: staff can mark it seen', (SELECT count(*) FROM feedback WHERE status = 'seen') = 1);
RESET ROLE;

-- ===================================================================== edge cases around suspension
SELECT conversation_id AS a_conv FROM conversation_participants WHERE user_id = :A LIMIT 1 \gset
-- Age the earlier rows so the per-day and per-minute limits (which run before row security) are not what we test here.
UPDATE feedback SET created_at = now() - interval '2 days';
UPDATE messages SET created_at = now() - interval '1 day';
SELECT set_config('request.jwt.claim.sub', '', false) \gset
UPDATE users SET is_active = false WHERE id = :A;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT pg_temp.expect_error('edge: a suspended member cannot send feedback',
  format('INSERT INTO feedback (user_id, category, message) VALUES (%L, %L, %L)', :A, 'idea', 'still here'), 'row-level security');
SELECT pg_temp.expect_error('edge: a suspended member cannot keep chatting until their token expires',
  format('INSERT INTO messages (conversation_id, sender_id, content) VALUES (%L, %L, %L)', :'a_conv', :A, 'hello'), 'row-level security');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false) \gset
UPDATE users SET is_active = true WHERE id = :A;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false);
INSERT INTO messages (conversation_id, sender_id, content) VALUES (:'a_conv', :A, 'back again');
SELECT pg_temp.check('edge: once restored, the same member can chat again', true);
RESET ROLE;

-- ===================================================================== edge: owner deletes a listing that people live in
UPDATE properties SET created_at = now() - interval '3 days' WHERE owner_id = :A;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :A, false);
SELECT public.create_property(jsonb_build_object(
  'title','Doomed room','description','Will be deleted','monthly_rent',9000,'security_deposit',9000,'property_type','Apartment',
  'address','Maninagar','city','Ahmedabad','bedrooms',1,'bathrooms',1,'furnished','Semi','available_from',current_date::text,
  'gender_preference','Any','food_preference','Both')) AS doomed \gset
SELECT set_config('request.jwt.claim.sub', :B, false);
SELECT public.request_residency(:'doomed') AS doomed_req \gset
SELECT pg_temp.check('edge: before deletion the tenant sees the request on their profile', (SELECT count(*) FROM public.my_residences() WHERE property_id = :'doomed') = 1);
SELECT set_config('request.jwt.claim.sub', :A, false);
UPDATE property_residents SET status = 'active' WHERE id = :'doomed_req';
UPDATE properties SET status = 'deleted', deleted_at = now() WHERE id = :'doomed';
SELECT set_config('request.jwt.claim.sub', :B, false);
SELECT pg_temp.check('edge: deleting the listing removes it from the tenant''s "where I live"', (SELECT count(*) FROM public.my_residences() WHERE property_id = :'doomed') = 0);
RESET ROLE;
SELECT pg_temp.check('edge: the residency is ended and no longer shown', (SELECT status = 'ended' AND NOT show_on_listing AND ended_at IS NOT NULL FROM property_residents WHERE id = :'doomed_req'));
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', :C, false);
SELECT pg_temp.expect_error('edge: nobody can ask to live in a deleted listing', format('SELECT public.request_residency(%L)', :'doomed'), 'not available');
RESET ROLE;
