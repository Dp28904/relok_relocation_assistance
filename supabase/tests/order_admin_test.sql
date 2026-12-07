-- Tests for migration 034: the member's orders, Admin → Orders and recorded refunds.
\set ON_ERROR_STOP 1
\set J '''99999999-0000-0000-0000-000000000341'''
\set K '''99999999-0000-0000-0000-000000000342'''
\set A '''99999999-0000-0000-0000-000000000343'''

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

DELETE FROM private.app_settings WHERE key IN ('features', 'require_staff_mfa');
INSERT INTO private.app_settings VALUES ('billing', 'on'), ('features', '{"billing_gateway": true}')
  ON CONFLICT (key) DO UPDATE SET value = excluded.value;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:J, 'j34@example.com', '{"full_name":"Jaya Owner"}'),
  (:K, 'k34@example.com', '{"full_name":"Kiran Other"}'),
  (:A, 'a34@example.com', '{"full_name":"Asha Admin"}');
UPDATE public.users SET role = 'owner' WHERE id IN (:J, :K);
UPDATE public.users SET role = 'admin' WHERE id = :A;

SELECT pg_temp.as_user(:J);
SET ROLE authenticated;
SELECT pg_temp.mk('Jaya free');
SELECT pg_temp.mk('Jaya paid') AS j2 \gset
SELECT (public.create_order('listing_30d', :'j2') ->> 'id') AS oid \gset
SELECT pg_temp.check('an unpaid attempt is not listed to the member', (SELECT count(*) = 0 FROM public.my_orders()));
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.attach_provider_order(:'oid', 'order_ADM1');
SELECT public.mark_order_paid('order_ADM1', 'pay_ADM1', 4900, 'evt_ADM1', 'payment.captured', 'h');

SELECT pg_temp.as_user(:J);
SET ROLE authenticated;
SELECT pg_temp.check('the member sees the paid order with its name, listing and invoice',
  (SELECT count(*) = 1 AND bool_and(product_name = 'Listing live for 30 days' AND subject_title = 'Jaya paid' AND invoice_no IS NOT NULL) FROM public.my_orders()));
SELECT pg_temp.expect_error('a member cannot list everyone''s orders', $q$SELECT * FROM public.admin_list_orders('all')$q$, 'Admin access required');
SELECT pg_temp.expect_error('a member cannot mark a refund', format('SELECT public.admin_mark_order_refunded(%L, %L)', :'oid', 'mine now'), 'Admin access required');
RESET ROLE;
SELECT pg_temp.as_user(:K);
SET ROLE authenticated;
SELECT pg_temp.check('another member sees none of it', (SELECT count(*) = 0 FROM public.my_orders()));
RESET ROLE;

SELECT pg_temp.as_user(:A, 'aal1');
SET ROLE authenticated;
SELECT pg_temp.expect_error('an admin without two-step verification cannot list orders', $q$SELECT * FROM public.admin_list_orders('all')$q$, 'Admin access required');
RESET ROLE;
SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.check('admin: the paid order is listed with the buyer', (SELECT count(*) = 1 AND bool_and(user_email = 'j34@example.com') FROM public.admin_list_orders('paid', 'j34@')));
SELECT pg_temp.check('admin: search by Razorpay payment id', (SELECT count(*) = 1 FROM public.admin_list_orders('all', 'pay_ADM1')));
SELECT pg_temp.expect_error('admin: a bad view is refused', $q$SELECT * FROM public.admin_list_orders('wizard')$q$, 'Invalid view');
SELECT pg_temp.expect_error('a refund needs a reason', format('SELECT public.admin_mark_order_refunded(%L, %L)', :'oid', ' '), 'Write why');
SELECT public.admin_mark_order_refunded(:'oid', 'Owner asked, rfnd_TEST1');
SELECT pg_temp.expect_error('an order cannot be refunded twice', format('SELECT public.admin_mark_order_refunded(%L, %L)', :'oid', 'again'), 'Only a paid order');
RESET ROLE;
SELECT pg_temp.check('the refund is recorded', (SELECT status = 'refunded' AND refunded_by = :A AND refund_note LIKE 'Owner asked%' FROM orders WHERE id = :'oid'));
SELECT pg_temp.check('what it paid for stops', (SELECT bool_and(revoked_at IS NOT NULL) FROM entitlements WHERE source_order_id = :'oid'));
SELECT pg_temp.check('the refund is in the admin log', (SELECT count(*) = 1 FROM admin_audit WHERE action = 'order_refunded' AND target_id = :'oid'));
SELECT pg_temp.as_user(:J);
SET ROLE authenticated;
SELECT pg_temp.check('the member sees it as refunded', (SELECT bool_and(status = 'refunded' AND refunded_at IS NOT NULL) FROM public.my_orders()));
RESET ROLE;

-- Attention list: a payment that could not be applied.
SELECT pg_temp.as_user(:J);
SET ROLE authenticated;
SELECT pg_temp.mk('Jaya gone') AS j3 \gset
SELECT (public.create_order('listing_30d', :'j3') ->> 'id') AS oid2 \gset
UPDATE properties SET status = 'deleted', deleted_at = now() WHERE id = :'j3';
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.attach_provider_order(:'oid2', 'order_ADM2');
SELECT public.mark_order_paid('order_ADM2', 'pay_ADM2', 4900, 'evt_ADM2', 'payment.captured', 'h');
SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.check('admin: "needs attention" shows the payment that could not be applied',
  (SELECT count(*) = 1 FROM public.admin_list_orders('attention') WHERE id = :'oid2'));
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '', false);
DELETE FROM private.app_settings WHERE key IN ('features', 'billing');
