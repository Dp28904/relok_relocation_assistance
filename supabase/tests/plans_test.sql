-- Tests for migration 047: plans as prepaid periods, and the limits they change.
\set ON_ERROR_STOP 1
\set O '''99999999-0000-0000-0000-000000000471'''
\set B '''99999999-0000-0000-0000-000000000472'''
\set A '''99999999-0000-0000-0000-000000000473'''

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
    'address', 'Plan road', 'locality', 'Sector 7', 'city', 'Gandhinagar', 'bedrooms', 1, 'bathrooms', 1, 'furnished', 'Semi',
    'available_from', current_date::text, 'gender_preference', 'Any', 'food_preference', 'Both', 'details', jsonb_build_object('postedBy', 'owner')))
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

DELETE FROM private.app_settings WHERE key IN ('features', 'require_staff_mfa');
INSERT INTO private.app_settings VALUES ('billing', 'on'), ('features', '{"billing_gateway": true, "brokers": true}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:O, 'o47@example.com', '{"full_name":"Om"}'), (:B, 'b47@example.com', '{"full_name":"Bina Broker"}'), (:A, 'a47@example.com', '{"full_name":"Anu"}');
UPDATE public.users SET role = 'owner' WHERE id = :O;
UPDATE public.users SET role = 'admin' WHERE id = :A;

SELECT pg_temp.check('plans are on sale: Owner Plus monthly Rs 499, yearly Rs 4,999',
  (SELECT price_paise = 49900 AND grants = 'plan_owner_plus' AND grants_days = 30 FROM products WHERE code = 'plan_owner_plus_m')
  AND (SELECT price_paise = 499900 AND grants_days = 365 FROM products WHERE code = 'plan_owner_plus_y'));

-- ---------------------------------------------------------------- free plan: migration 025 rules unchanged
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.check('a new owner is on the free plan', (public.my_plan() ->> 'code') = 'owner_free');
SELECT pg_temp.mk('Plan 1') AS p1 \gset
SELECT pg_temp.mk('Plan 2') AS p2 \gset
SELECT pg_temp.check('free plan: the second listing still waits for Rs 49', (SELECT status = 'paused' AND needs_payment FROM properties WHERE id = :'p2'));
SELECT (public.create_order('plan_owner_plus_m') ->> 'id') AS oid \gset
RESET ROLE;

-- ---------------------------------------------------------------- buying Owner Plus
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.attach_provider_order(:'oid', 'order_PLAN1');
SELECT public.mark_order_paid('order_PLAN1', 'pay_PLAN1', 49900, 'evt_PLAN1', 'payment.captured', 'h');
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.check('paid: the owner is on Owner Plus for 30 days', (public.my_plan() ->> 'code') = 'owner_plus'
  AND (public.my_plan() ->> 'until')::timestamptz BETWEEN now() + interval '29 days' AND now() + interval '31 days');
UPDATE properties SET status = 'active' WHERE id = :'p2';
SELECT pg_temp.check('the waiting listing can now go live without Rs 49', (SELECT status = 'active' AND NOT needs_payment FROM properties WHERE id = :'p2'));
SELECT pg_temp.mk('Plan 3') AS p3 \gset
SELECT pg_temp.mk('Plan 4') AS p4 \gset
SELECT pg_temp.mk('Plan 5') AS p5 \gset
SELECT pg_temp.check('new listings 3 to 5 go live straight away', (SELECT bool_and(status = 'active' AND NOT needs_payment) FROM properties WHERE id IN (:'p3', :'p4', :'p5')));
SELECT pg_temp.mk('Plan 6') AS p6 \gset
SELECT pg_temp.check('the 6th listing is over the limit of 5: it waits for Rs 49', (SELECT status = 'paused' AND needs_payment FROM properties WHERE id = :'p6'));
RESET ROLE;

-- Plan ends: listings already live stay live; going live again needs payment.
UPDATE entitlements SET valid_until = now() - interval '1 minute', valid_from = now() - interval '31 days' WHERE kind = 'plan_owner_plus' AND user_id = :O;
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.check('after the plan ends, the owner is back on the free plan', (public.my_plan() ->> 'code') = 'owner_free');
UPDATE properties SET status = 'paused' WHERE id = :'p5';
UPDATE properties SET status = 'active' WHERE id = :'p5';
SELECT pg_temp.check('a listing the plan covered stays usable for the rest of its 30-day period', (SELECT status = 'active' FROM properties WHERE id = :'p5'));
UPDATE properties SET status = 'paused' WHERE id = :'p5';
RESET ROLE;
UPDATE properties SET last_confirmed_at = now() - interval '31 days' WHERE id = :'p5';
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.expect_error('once that period is over, an extra listing needs Rs 49 again', format('UPDATE properties SET status = %L WHERE id = %L', 'active', :'p5'), 'needs a payment');
RESET ROLE;

-- ---------------------------------------------------------------- brokers: listing caps by plan
SELECT pg_temp.as_user(:B);
SET ROLE authenticated;
SELECT public.become_broker();
SELECT pg_temp.check('a new broker is on the free Partner plan (3 listings)', (public.my_plan() ->> 'code') = 'partner_free');
SELECT pg_temp.mk('B1'), pg_temp.mk('B2'), pg_temp.mk('B3');
SELECT pg_temp.expect_error('a 4th listing on the free plan is refused', $q$SELECT pg_temp.mk('B4')$q$, 'allows 3 listings');
RESET ROLE;
SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT public.grant_entitlement_admin(:B, 'plan_partner_pro', :B, 90, 'Launch offer: 3 months Partner Pro');
SELECT pg_temp.expect_error('admins cannot grant a free plan as an entitlement', format('SELECT public.grant_entitlement_admin(%L, %L, %L, 30, %L)', :B, 'plan_partner_free', :B, 'x'), 'Unknown kind');
RESET ROLE;
SELECT pg_temp.as_user(:B);
SET ROLE authenticated;
SELECT pg_temp.check('the launch offer puts the broker on Partner Pro', (public.my_plan() ->> 'code') = 'partner_pro');
SELECT pg_temp.check('and a 4th listing is allowed', pg_temp.mk('B4') IS NOT NULL);
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
DELETE FROM private.app_settings WHERE key IN ('features', 'billing');
