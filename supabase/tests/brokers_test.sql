-- Tests for migration 046: broker listings with the owner's consent.
\set ON_ERROR_STOP 1
\set B '''99999999-0000-0000-0000-000000000461'''
\set S '''99999999-0000-0000-0000-000000000462'''
\set T '''99999999-0000-0000-0000-000000000463'''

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
CREATE OR REPLACE FUNCTION pg_temp.as_user(u uuid, aal text DEFAULT 'aal1') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', u::text, false), set_config('request.jwt.claim.aal', aal, false) $$;
CREATE OR REPLACE FUNCTION pg_temp.mk(title text) RETURNS uuid LANGUAGE sql AS $$
  SELECT public.create_property(jsonb_build_object(
    'title', title, 'description', 'x', 'monthly_rent', 15000, 'security_deposit', 30000, 'property_type', 'Apartment',
    'address', 'C-5 Broker Towers', 'locality', 'Kudasan', 'city', 'Gandhinagar', 'bedrooms', 2, 'bathrooms', 2, 'furnished', 'Semi',
    'available_from', current_date::text, 'gender_preference', 'Any', 'food_preference', 'Both',
    'details', jsonb_build_object('postedBy', 'owner')))
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

DELETE FROM private.app_settings WHERE key IN ('features', 'require_staff_mfa', 'billing');
INSERT INTO private.app_settings VALUES ('features', '{"brokers": true}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:B, 'b46@example.com', '{"full_name":"Bhavesh Broker"}'), (:S, 's46@example.com', '{"full_name":"Sana Staff"}'), (:T, 't46@example.com', '{"full_name":"Tara"}');
UPDATE public.users SET is_moderator = true WHERE id = :S;
UPDATE public.users SET phone = '919800000046' WHERE id = :B;

SELECT pg_temp.as_user(:B);
SET ROLE authenticated;
SELECT public.become_broker();
SELECT pg_temp.mk('Broker flat') AS pid \gset
SELECT pg_temp.check('a broker listing starts paused', (SELECT status = 'paused' FROM properties WHERE id = :'pid'));
SELECT pg_temp.expect_error('it cannot go live without the owner''s consent', format('UPDATE properties SET status = %L WHERE id = %L', 'active', :'pid'), 'owner approves');
SELECT pg_temp.expect_error('the broker''s own number is refused as the owner''s', format('SELECT public.request_owner_consent(%L, %L, %L, 1)', :'pid', 'Ramesh', '9800000046'), 'your own number');
SELECT pg_temp.expect_error('brokerage over 2 months is refused', format('SELECT public.request_owner_consent(%L, %L, %L, 3)', :'pid', 'Ramesh', '9812345678'), '0 to 2 months');
SELECT public.request_owner_consent(:'pid', 'Ramesh Patel', '+91 98123 45678', 1) AS req \gset
SELECT pg_temp.expect_error('the broker cannot read the owner''s phone or the code', 'SELECT owner_phone, otp_hash FROM listing_representations', 'permission denied');
SELECT pg_temp.check('the broker sees the request as pending', (SELECT status = 'pending' AND brokerage_months = 1 FROM listing_representations WHERE property_id = :'pid'));
SELECT pg_temp.expect_error('members cannot call the owner''s consent function', format('SELECT public.consent_decide(%L, %L, %L)', :'req'::jsonb ->> 'token', :'req'::jsonb ->> 'code', 'approve'), 'permission denied');
RESET ROLE;
SELECT (:'req'::jsonb ->> 'token') AS tok \gset
SELECT (:'req'::jsonb ->> 'code') AS code \gset
SELECT pg_temp.check('the code is 6 digits and stored only as a hash', :'code' ~ '^[0-9]{6}$' AND (SELECT otp_hash <> :'code' AND token_hash <> :'tok' FROM listing_representations WHERE property_id = :'pid'));

-- The owner, on the public page (the server calls these with the service key).
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT pg_temp.check('the consent page shows the listing, broker and brokerage, and only the last 4 digits of the phone',
  (public.consent_preview(:'tok') ->> 'broker') = 'Bhavesh Broker' AND (public.consent_preview(:'tok') ->> 'phone_hint') = '••••••5678');
SELECT pg_temp.check('a wrong link shows nothing', public.consent_preview('nope') IS NULL);
SELECT pg_temp.check('a wrong code is counted', public.consent_decide(:'tok', '000000', 'approve') = 'wrong_code' OR :'code' = '000000');
SELECT pg_temp.check('the right code approves', public.consent_decide(:'tok', :'code', 'approve') = 'approved');
SELECT pg_temp.expect_error('it cannot be approved twice', format('SELECT public.consent_decide(%L, %L, %L)', :'tok', :'code', 'approve'), 'already answered');

-- Approved, but the broker is not verified yet.
SELECT pg_temp.as_user(:B);
SET ROLE authenticated;
SELECT pg_temp.expect_error('approved but unverified broker: still cannot go live', format('UPDATE properties SET status = %L WHERE id = %L', 'active', :'pid'), 'broker check');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
INSERT INTO verifications (user_id, kind, status, provider, doc_type, decided_at) VALUES (:B, 'broker', 'approved', 'manual', 'pan', now());
SELECT pg_temp.as_user(:B);
SET ROLE authenticated;
UPDATE properties SET status = 'active' WHERE id = :'pid';
RESET ROLE;
SELECT pg_temp.check('consent + verified broker: the listing goes live', (SELECT status = 'active' FROM properties WHERE id = :'pid'));
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.check('tenants see the brokerage and consent on the listing', (public.listing_broker(:'pid') ->> 'brokerage_months')::numeric = 1 AND (public.listing_broker(:'pid') ->> 'owner_consent')::boolean);
RESET ROLE;

-- The owner revokes.
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT pg_temp.check('the owner revokes from the same link', public.consent_decide(:'tok', NULL, 'revoke') = 'revoked');
SELECT pg_temp.check('the listing is paused at once', (SELECT status = 'paused' FROM properties WHERE id = :'pid'));
SELECT pg_temp.as_user(:B);
SET ROLE authenticated;
SELECT pg_temp.expect_error('and the broker cannot put it back live', format('UPDATE properties SET status = %L WHERE id = %L', 'active', :'pid'), 'owner approves');
RESET ROLE;

-- Wrong codes lock it.
SELECT pg_temp.as_user(:B);
SET ROLE authenticated;
SELECT pg_temp.mk('Broker flat 2') AS pid2 \gset
SELECT (public.request_owner_consent(:'pid2', 'Ramesh Patel', '9812345678', 0.5) ->> 'token') AS tok2 \gset
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.consent_decide(:'tok2', 'x1', 'approve'), public.consent_decide(:'tok2', 'x2', 'approve'), public.consent_decide(:'tok2', 'x3', 'approve'),
       public.consent_decide(:'tok2', 'x4', 'approve'), public.consent_decide(:'tok2', 'x5', 'approve');
SELECT pg_temp.expect_error('after 5 wrong codes it locks', format('SELECT public.consent_decide(%L, %L, %L)', :'tok2', 'x6', 'approve'), 'Too many wrong codes');
SELECT pg_temp.check('the owner can still decline', public.consent_decide(:'tok2', NULL, 'decline') = 'declined');

-- Ordinary owners are not affected.
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('99999999-0000-0000-0000-000000000464', 'o46@example.com', '{"full_name":"Om"}');
SELECT pg_temp.as_user('99999999-0000-0000-0000-000000000464');
SET ROLE authenticated;
SELECT pg_temp.mk('Owner flat') AS opid \gset
RESET ROLE;
SELECT pg_temp.check('an owner''s own listing is live as before', (SELECT status = 'active' FROM properties WHERE id = :'opid'));
SELECT set_config('request.jwt.claim.sub', '', false);
DELETE FROM private.app_settings WHERE key = 'features';

-- ---------------------------------------------------------------- guard: server-only functions stay server-only
-- Supabase grants every new function to anon and authenticated directly; each of these must revoke both.
SELECT pg_temp.check('server-only function closed to members and visitors: ' || f,
  NOT has_function_privilege('authenticated', f, 'EXECUTE') AND NOT has_function_privilege('anon', f, 'EXECUTE'))
FROM unnest(ARRAY[
  'public.consent_preview(text)', 'public.consent_decide(text,text,text)',
  'public.mark_order_paid(text,text,integer,text,text,text)', 'public.mark_order_failed(text,text,text,text,text)',
  'public.attach_provider_order(uuid,text)', 'public.expire_stale_orders()', 'public.clear_expired_featured()',
  'public.esign_mark_sent(uuid,text,text)', 'public.esign_record_signature(text,text,text)', 'public.run_agreement_reminders()',
  'public.record_identity_result(uuid,text,text,text,text,text)', 'public.purge_verification_documents()', 'public.purge_old_relocation_requests()'
]) f;
