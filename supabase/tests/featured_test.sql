-- Tests for migration 035: featured listings.
\set ON_ERROR_STOP 1
\set L '''99999999-0000-0000-0000-000000000351'''
\set A '''99999999-0000-0000-0000-000000000352'''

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
    'title', title, 'description', 'x', 'monthly_rent', 9000, 'security_deposit', 9000, 'property_type', 'Apartment',
    'address', 'Test road', 'city', 'Gandhinagar', 'bedrooms', 1, 'bathrooms', 1, 'furnished', 'Semi',
    'available_from', current_date::text, 'gender_preference', 'Any', 'food_preference', 'Both',
    'details', jsonb_build_object('postedBy', 'owner')))
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

DELETE FROM private.app_settings WHERE key IN ('features', 'require_staff_mfa', 'billing');
INSERT INTO private.app_settings VALUES ('features', '{"billing_gateway": true}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:L, 'l35@example.com', '{"full_name":"Lata Owner"}'),
  (:A, 'a35@example.com', '{"full_name":"Arun Admin"}');
UPDATE public.users SET role = 'owner' WHERE id = :L;
UPDATE public.users SET role = 'admin' WHERE id = :A;

SELECT pg_temp.as_user(:L);
SET ROLE authenticated;
SELECT pg_temp.mk('Lata live') AS live \gset
SELECT pg_temp.mk('Lata paused') AS paused \gset
UPDATE properties SET status = 'paused' WHERE id = :'paused';
SELECT pg_temp.check('featured 7 days is on sale at Rs 99', (public.create_order('featured_7d', :'live') ->> 'amount_paise')::int = 9900);
SELECT (public.create_order('featured_30d', :'live') ->> 'id') AS oid \gset
SELECT pg_temp.check('featured 30 days costs Rs 299', (SELECT amount_paise = 29900 FROM orders WHERE id = :'oid'));
SELECT pg_temp.expect_error('a paused listing cannot be featured', format('SELECT public.create_order(%L, %L)', 'featured_7d', :'paused'), 'Only a live listing');
SELECT pg_temp.expect_error('the owner cannot set featured_until themselves', format('UPDATE properties SET featured_until = now() + interval %L WHERE id = %L', '1 year', :'live'), 'permission denied');
SELECT pg_temp.check('members can read featured_until (Explore sorts by it)', (SELECT featured_until IS NULL FROM properties WHERE id = :'live'));
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.attach_provider_order(:'oid', 'order_FEAT1');
SELECT public.mark_order_paid('order_FEAT1', 'pay_FEAT1', 29900, 'evt_FEAT1', 'payment.captured', 'h');
SELECT pg_temp.check('paying features the listing for 30 days',
  (SELECT featured_until BETWEEN now() + interval '29 days 23 hours' AND now() + interval '30 days 1 minute' FROM properties WHERE id = :'live'));
SELECT pg_temp.check('the entitlement exists', public.has_entitlement('featured', :'live'));

-- Admin free week stacks on top.
SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT public.grant_entitlement_admin(:L, 'featured', :'live', 7, 'Launch offer') AS e2 \gset
RESET ROLE;
SELECT pg_temp.check('an admin week extends it to about 37 days',
  (SELECT featured_until BETWEEN now() + interval '36 days 23 hours' AND now() + interval '37 days 1 minute' FROM properties WHERE id = :'live'));

-- Refund ends the paid part.
SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT public.admin_mark_order_refunded(:'oid', 'Test refund rfnd_F1');
SELECT public.revoke_entitlement_admin(:'e2', 'Test');
RESET ROLE;
SELECT pg_temp.check('after the refund and revoke it is no longer featured', (SELECT featured_until IS NULL FROM properties WHERE id = :'live'));

-- Expiry clean-up.
UPDATE properties SET featured_until = now() - interval '1 hour' WHERE id = :'live';
SELECT public.clear_expired_featured() AS cleared \gset
SELECT pg_temp.check('clear_expired_featured removes past dates', :cleared >= 1 AND (SELECT featured_until IS NULL FROM properties WHERE id = :'live'));

SELECT set_config('request.jwt.claim.sub', '', false);
DELETE FROM private.app_settings WHERE key = 'features';
