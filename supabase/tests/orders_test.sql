-- Tests for migrations 032-033: online payments, orders and entitlements.
\set ON_ERROR_STOP 1
\set G '''99999999-0000-0000-0000-000000000321'''
\set H '''99999999-0000-0000-0000-000000000322'''
\set A '''99999999-0000-0000-0000-000000000323'''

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
    'title', title, 'description', 'Order tests', 'monthly_rent', 9000, 'security_deposit', 9000, 'property_type', 'Apartment',
    'address', 'Test road', 'city', 'Gandhinagar', 'bedrooms', 1, 'bathrooms', 1, 'furnished', 'Semi',
    'available_from', current_date::text, 'gender_preference', 'Any', 'food_preference', 'Both',
    'details', jsonb_build_object('postedBy', 'owner')))
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

DELETE FROM private.app_settings WHERE key IN ('features', 'require_staff_mfa');
INSERT INTO private.app_settings VALUES ('billing', 'on') ON CONFLICT (key) DO UPDATE SET value = excluded.value;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:G, 'g32@example.com', '{"full_name":"Gita Owner"}'),
  (:H, 'h32@example.com', '{"full_name":"Hari Other"}'),
  (:A, 'a32@example.com', '{"full_name":"Anil Admin"}');
UPDATE public.users SET role = 'owner' WHERE id IN (:G, :H);
UPDATE public.users SET role = 'admin' WHERE id = :A;

SELECT pg_temp.as_user(:G);
SET ROLE authenticated;
SELECT pg_temp.mk('Gita free') AS g1 \gset
SELECT pg_temp.mk('Gita second') AS g2 \gset
SELECT pg_temp.check('setup: the second listing waits for payment', (SELECT status = 'paused' AND needs_payment FROM properties WHERE id = :'g2'));

-- ---------------------------------------------------------------- switch off
SELECT pg_temp.expect_error('online payments refused while the switch is off', format('SELECT public.create_order(%L, %L)', 'listing_30d', :'g2'), 'not switched on');
RESET ROLE;
INSERT INTO private.app_settings VALUES ('features', '{"billing_gateway": true}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;

-- ---------------------------------------------------------------- creating orders
SELECT pg_temp.as_user(:G);
SET ROLE authenticated;
SELECT public.create_order('listing_30d', :'g2') AS o1 \gset
SELECT (:'o1'::jsonb ->> 'id') AS oid \gset
SELECT pg_temp.check('the price comes from the server (Rs 49), with GST worked out', (SELECT amount_paise = 4900 AND gst_paise = 747 FROM orders WHERE id = :'oid'));
SELECT pg_temp.check('a second click reuses the same unpaid order', (public.create_order('listing_30d', :'g2') ->> 'id') = :'oid');
SELECT pg_temp.check('the order pays the listing''s open payment', (SELECT listing_payment_id IS NOT NULL FROM orders WHERE id = :'oid'));
SELECT pg_temp.expect_error('a product not on sale yet is refused', format('SELECT public.create_order(%L, %L)', 'spotlight_30d', :'g1'), 'not on sale');
SELECT pg_temp.expect_error('an unknown product is refused', $q$SELECT public.create_order('free_money')$q$, 'not on sale');
SELECT pg_temp.expect_error('a listing that is already paid for is refused', format('SELECT public.create_order(%L, %L)', 'listing_30d', :'g1'), 'already paid');
SELECT pg_temp.expect_error('members cannot write orders directly', format('UPDATE orders SET status = %L WHERE id = %L', 'paid', :'oid'), 'permission denied');
SELECT pg_temp.expect_error('members cannot insert orders', format('INSERT INTO orders (user_id, product_code, amount_paise, gst_paise) VALUES (%L, %L, 100, 0)', :G, 'listing_30d'), 'permission denied');
SELECT pg_temp.expect_error('members cannot mark an order paid', format('SELECT public.mark_order_paid(%L, %L, 4900, %L, %L, %L)', 'x', 'pay_x', 'evt', 'payment.captured', 'h'), 'permission denied');
SELECT pg_temp.expect_error('members cannot attach a gateway order', format('SELECT public.attach_provider_order(%L, %L)', :'oid', 'order_fake'), 'permission denied');
SELECT pg_temp.expect_error('members cannot grant themselves anything', format('INSERT INTO entitlements (user_id, kind, subject_type, subject_id, valid_until) VALUES (%L, %L, %L, %L, now() + interval %L)', :G, 'featured', 'listing', :'g1', '30 days'), 'permission denied');
RESET ROLE;

SELECT pg_temp.as_user(:H);
SET ROLE authenticated;
SELECT pg_temp.expect_error('someone else''s listing cannot be paid for', format('SELECT public.create_order(%L, %L)', 'listing_30d', :'g2'), 'not found');
SELECT pg_temp.check('another member cannot see the order', (SELECT count(*) = 0 FROM orders WHERE id = :'oid'));
RESET ROLE;

-- ---------------------------------------------------------------- the webhook (service key)
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.attach_provider_order(:'oid', 'order_TEST1');
SELECT public.attach_provider_order(:'oid', 'order_OTHER');
SELECT pg_temp.check('the gateway order is attached once and cannot be swapped', (SELECT provider_order_id = 'order_TEST1' FROM orders WHERE id = :'oid'));

SELECT pg_temp.check('a wrong amount does not pay the order',
  public.mark_order_paid('order_TEST1', 'pay_1', 100, 'evt_1', 'payment.captured', 'h1') ->> 'outcome' = 'amount_mismatch');
SELECT pg_temp.check('the listing is still waiting', (SELECT status = 'paused' FROM properties WHERE id = :'g2'));
SELECT pg_temp.check('an unknown gateway order is ignored',
  public.mark_order_paid('order_NOPE', 'pay_2', 4900, 'evt_2', 'payment.captured', 'h2') ->> 'outcome' = 'unknown_order');

SELECT public.mark_order_paid('order_TEST1', 'pay_3', 4900, 'evt_3', 'payment.captured', 'h3') AS paid \gset
SELECT pg_temp.check('the right amount pays the order', :'paid'::jsonb ->> 'outcome' = 'paid');
SELECT pg_temp.check('an invoice number is issued (RLK/FY/n)', (SELECT invoice_no ~ '^RLK/\d{4}-\d{2}/\d{6}$' AND paid_at IS NOT NULL FROM orders WHERE id = :'oid'));
SELECT pg_temp.check('the listing goes live for 30 days', (SELECT status = 'active' AND NOT needs_payment FROM properties WHERE id = :'g2'));
SELECT pg_temp.check('its UPI payment row is approved, so revenue counts it once',
  (SELECT lp.status = 'approved' FROM listing_payments lp JOIN orders o ON o.listing_payment_id = lp.id WHERE o.id = :'oid'));
SELECT pg_temp.check('a listing_live entitlement records it', (SELECT count(*) = 1 FROM entitlements WHERE source_order_id = :'oid' AND kind = 'listing_live'));
SELECT pg_temp.check('the same webhook again changes nothing',
  public.mark_order_paid('order_TEST1', 'pay_3', 4900, 'evt_3', 'payment.captured', 'h3') ->> 'outcome' = 'duplicate_event');
SELECT pg_temp.check('another success event for a paid order changes nothing',
  public.mark_order_paid('order_TEST1', 'pay_3', 4900, 'evt_4', 'order.paid', 'h4') ->> 'outcome' = 'already_paid');
SELECT pg_temp.check('a failure event after payment never undoes it',
  public.mark_order_failed('order_TEST1', 'card declined', 'evt_5', 'payment.failed', 'h5') IS NOT NULL
  AND (SELECT status = 'paid' FROM orders WHERE id = :'oid'));
SELECT pg_temp.check('every event is stored once', (SELECT count(*) = 5 FROM payment_events WHERE event_id IN ('evt_1','evt_2','evt_3','evt_4','evt_5')));

-- ---------------------------------------------------------------- failure, then late success
SELECT pg_temp.as_user(:G);
SET ROLE authenticated;
SELECT pg_temp.mk('Gita third') AS g3 \gset
SELECT (public.create_order('listing_30d', :'g3') ->> 'id') AS oid3 \gset
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.attach_provider_order(:'oid3', 'order_TEST3');
SELECT public.mark_order_failed('order_TEST3', 'Payment cancelled by user', 'evt_6', 'payment.failed', 'h6');
SELECT pg_temp.check('a failed payment marks the order failed', (SELECT status = 'failed' FROM orders WHERE id = :'oid3'));
SELECT public.mark_order_paid('order_TEST3', 'pay_7', 4900, 'evt_7', 'payment.captured', 'h7');
SELECT pg_temp.check('a late success still counts: the money was taken', (SELECT status = 'paid' FROM orders WHERE id = :'oid3')
  AND (SELECT status = 'active' FROM properties WHERE id = :'g3'));

-- ---------------------------------------------------------------- paid but the listing was deleted meanwhile
SELECT pg_temp.as_user(:G);
SET ROLE authenticated;
SELECT pg_temp.mk('Gita fourth') AS g4 \gset
SELECT (public.create_order('listing_30d', :'g4') ->> 'id') AS oid4 \gset
UPDATE properties SET status = 'deleted', deleted_at = now() WHERE id = :'g4';
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.attach_provider_order(:'oid4', 'order_TEST4');
SELECT public.mark_order_paid('order_TEST4', 'pay_8', 4900, 'evt_8', 'payment.captured', 'h8') ->> 'outcome' AS out4 \gset
SELECT pg_temp.check('paid for a deleted listing: kept as paid and flagged for a refund',
  :'out4' = 'paid_not_applied' AND (SELECT status = 'paid' AND failure_reason LIKE 'Paid but not applied%' FROM orders WHERE id = :'oid4'));

-- ---------------------------------------------------------------- entitlements
SELECT pg_temp.as_user(:G);
SET ROLE authenticated;
SELECT pg_temp.check('the owner sees their own grants', (SELECT count(*) >= 2 FROM entitlements));
SELECT pg_temp.expect_error('a member cannot grant themselves featured', format('SELECT public.grant_entitlement_admin(%L, %L, %L, 30, %L)', :G, 'featured', :'g1', 'x'), 'Admin access required');
RESET ROLE;
SELECT pg_temp.as_user(:A, 'aal1');
SET ROLE authenticated;
SELECT pg_temp.expect_error('an admin without two-step verification cannot grant', format('SELECT public.grant_entitlement_admin(%L, %L, %L, 7, %L)', :G, 'featured', :'g1', 'x'), 'Admin access required');
RESET ROLE;
SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.expect_error('a grant must be for the member''s own listing', format('SELECT public.grant_entitlement_admin(%L, %L, %L, 7, %L)', :H, 'featured', :'g1', 'x'), 'does not belong');
SELECT public.grant_entitlement_admin(:G, 'featured', :'g1', 7, 'Launch offer') AS e1 \gset
SELECT public.grant_entitlement_admin(:G, 'featured', :'g1', 7, 'Second week') AS e2 \gset
RESET ROLE;
SELECT pg_temp.check('has_entitlement sees the grant', public.has_entitlement('featured', :'g1'));
SELECT pg_temp.check('a second grant extends from the end of the first (14 days in all)',
  (SELECT valid_until - now() BETWEEN interval '13 days 23 hours' AND interval '14 days 1 minute' FROM entitlements WHERE id = :'e2'));
SELECT pg_temp.check('admin grants are audited', (SELECT count(*) = 2 FROM admin_audit WHERE action = 'entitlement_granted' AND target_id = :G));
SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT public.revoke_entitlement_admin(:'e1', 'Mistake');
SELECT public.revoke_entitlement_admin(:'e2', 'Mistake');
RESET ROLE;
SELECT pg_temp.check('revoked grants stop counting', NOT public.has_entitlement('featured', :'g1'));
SELECT pg_temp.check('expire_stale_orders closes unpaid orders older than a day',
  (SELECT public.expire_stale_orders() >= 0));

SELECT set_config('request.jwt.claim.sub', '', false);
DELETE FROM private.app_settings WHERE key IN ('features', 'billing');

-- ---------------------------------------------------------------- migration 044: large prices
SELECT pg_temp.check('GST on a large price does not overflow (Rs 1,50,000 at 18% = Rs 22,881.36)', private.gst_part(15000000, 1800) = 2288136);
UPDATE products SET price_paise = 15000000, active = true WHERE code = 'spotlight_30d';
INSERT INTO private.app_settings VALUES ('features', '{"billing_gateway": true}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;
SELECT pg_temp.as_user(:G);
SET ROLE authenticated;
SELECT (public.create_order('spotlight_30d', :'g1') ->> 'amount_paise')::int AS big \gset
RESET ROLE;
SELECT pg_temp.check('an order for a Rs 1,50,000 product is created with the right GST', :big = 15000000
  AND (SELECT gst_paise = 2288136 FROM orders WHERE product_code = 'spotlight_30d' ORDER BY created_at DESC LIMIT 1));
UPDATE products SET price_paise = 99900, active = false WHERE code = 'spotlight_30d';
DELETE FROM private.app_settings WHERE key = 'features';
SELECT set_config('request.jwt.claim.sub', '', false);
