-- Tests for migration 025 (paid listings). Run after launch_test. Billing is switched ON here.
-- Every attack is tried the way someone holding the public API key could: direct inserts, PATCHes and RPCs.
\set ON_ERROR_STOP 1
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set C '''cccccccc-0000-0000-0000-000000000003'''
\set D '''dddddddd-0000-0000-0000-000000000004'''
\set E '''eeeeeeee-0000-0000-0000-000000000005'''
\set F '''ffffffff-0000-0000-0000-000000000006'''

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
-- A listing through the real create_property function, as whoever is signed in.
CREATE OR REPLACE FUNCTION pg_temp.mk(title text, posted text DEFAULT 'owner') RETURNS uuid
LANGUAGE sql AS $$
  SELECT public.create_property(jsonb_build_object(
    'title', title, 'description', 'Payment tests', 'monthly_rent', 9000, 'security_deposit', 9000, 'property_type', 'Apartment',
    'address', 'Test road', 'city', 'Ahmedabad', 'bedrooms', 1, 'bathrooms', 1, 'furnished', 'Semi',
    'available_from', current_date::text, 'gender_preference', 'Any', 'food_preference', 'Both',
    'details', jsonb_build_object('postedBy', posted)))
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION pg_temp.as_user(u uuid, aal text DEFAULT 'aal2') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', u::text, false), set_config('request.jwt.claim.aal', aal, false) $$;
GRANT EXECUTE ON FUNCTION pg_temp.as_user(uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------- setup
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:D, 'd@example.com', '{"full_name":"Dhruv Owner"}'),
  (:E, 'e@example.com', '{"full_name":"Esha Tenant"}'),
  (:F, 'f@example.com', '{"full_name":"Farhan New"}');
DELETE FROM private.app_settings WHERE key = 'require_staff_mfa';   -- production default: two-step verification ON
INSERT INTO private.app_settings VALUES ('billing', 'on'), ('upi_id', 'relok@testbank'), ('upi_payee_name', 'Relok Test')
  ON CONFLICT (key) DO UPDATE SET value = excluded.value;
SELECT set_config('request.jwt.claim.sub', '', false) \gset

-- ===================================================================== the free first listing
SET ROLE authenticated;
SELECT pg_temp.as_user(:D);
SELECT pg_temp.mk('Dhruv first') AS d1 \gset
SELECT pg_temp.check('first owner listing is live and free',
  (SELECT status = 'active' AND NOT needs_payment AND posted_kind = 'owner' FROM properties WHERE id = :'d1'));
SELECT pg_temp.mk('Dhruv second') AS d2 \gset
SELECT pg_temp.check('the second owner listing is saved but NOT live: it waits for payment',
  (SELECT status = 'paused' AND needs_payment FROM properties WHERE id = :'d2'));
SELECT (public.my_billing() ->> 'free_slot_available')::boolean AS d_free \gset
SELECT pg_temp.check('my_billing: the free slot is used up', NOT :'d_free'::boolean);

-- ===================================================================== bypass attempts through the public API
-- direct INSERT, claiming everything: active, "not needing payment", posted by a tenant, confirmed in the future
INSERT INTO properties (owner_id, title, description, monthly_rent, security_deposit, property_type, address, city, bedrooms, bathrooms, furnished,
                        available_from, gender_preference, food_preference, status, needs_payment, posted_kind, last_confirmed_at, filled_at, details)
VALUES (:D, 'Forged third', 'x', 9000, 9000, 'Apartment', 'Road', 'Ahmedabad', 1, 1, 'Semi', current_date, 'Any', 'Both',
        'active', false, 'tenant', now() + interval '400 days', now(), '{}'::jsonb);
SELECT pg_temp.check('direct INSERT: status, needs_payment, posted_kind and dates are set by the server, not the client',
  (SELECT status = 'paused' AND needs_payment AND posted_kind = 'owner' AND last_confirmed_at < now() + interval '1 minute' AND filled_at IS NULL
   FROM properties WHERE title = 'Forged third'));
SELECT id AS d3 FROM properties WHERE title = 'Forged third' \gset

SELECT pg_temp.expect_error('direct PATCH: an owner cannot set a waiting listing to active',
  format('UPDATE properties SET status = %L WHERE id = %L', 'active', :'d2'), 'needs a payment');
SELECT pg_temp.expect_error('set_listing_lifecycle(renew) cannot be used to skip the payment',
  format('SELECT public.set_listing_lifecycle(%L, %L)', :'d2', 'renew'), 'needs a payment');
SELECT pg_temp.expect_error('restore_property cannot be called through the API', format('SELECT public.restore_property(%L)', :'d2'), 'permission denied');
SELECT pg_temp.expect_error('an owner cannot change the server-owned columns directly (needs_payment)',
  format('UPDATE properties SET needs_payment = false WHERE id = %L', :'d2'), 'permission denied');
SELECT pg_temp.expect_error('...nor posted_kind', format('UPDATE properties SET posted_kind = %L WHERE id = %L', 'tenant', :'d2'), 'permission denied');
SELECT pg_temp.expect_error('...nor last_confirmed_at', format('UPDATE properties SET last_confirmed_at = now() WHERE id = %L', :'d2'), 'permission denied');
SELECT pg_temp.expect_error('a listing cannot be relabelled as posted by a tenant to dodge the fee',
  format('UPDATE properties SET details = jsonb_set(details, %L, %L) WHERE id = %L', '{postedBy}', '"tenant"', :'d1'), 'cannot be changed');
-- an owner cannot post as a tenant to get the free lane
SELECT pg_temp.expect_error('an owner cannot use the free "I live here" lane', 'SELECT pg_temp.mk(''Sneaky'', ''tenant'')', 'as an owner');

-- ===================================================================== delete and repost does not give a second free listing
SELECT pg_temp.as_user(:E);
SELECT pg_temp.mk('Esha owner first') AS e1 \gset
SELECT pg_temp.check('another owner: their first listing is free too', (SELECT status = 'active' FROM properties WHERE id = :'e1'));
UPDATE properties SET status = 'deleted', deleted_at = now() WHERE id = :'e1';
SELECT pg_temp.mk('Esha repost') AS e2 \gset
SELECT pg_temp.check('deleting the free listing and posting again does NOT give a second free one',
  (SELECT status = 'paused' AND needs_payment FROM properties WHERE id = :'e2'));
SELECT pg_temp.expect_error('a deleted listing cannot be brought back for free',
  format('UPDATE properties SET status = %L, deleted_at = NULL WHERE id = %L', 'active', :'e1'), 'needs a payment');

-- ===================================================================== tenants who post where they live
SELECT pg_temp.as_user(:F);
SELECT pg_temp.mk('Farhan lives here', 'tenant') AS f1 \gset
SELECT pg_temp.check('a tenant listing where they live is live, free, and not billable', (SELECT status = 'active' AND NOT needs_payment AND posted_kind = 'tenant' FROM properties WHERE id = :'f1'));
SELECT pg_temp.expect_error('...but only one at a time', 'SELECT pg_temp.mk(''Farhan another'', ''tenant'')', 'one "I live here"');
SELECT pg_temp.expect_error('a tenant listing cannot be relabelled as an owner one (or the reverse)',
  format('UPDATE properties SET details = jsonb_set(details, %L, %L) WHERE id = %L', '{postedBy}', '"owner"', :'f1'), 'cannot be changed');
UPDATE properties SET status = 'paused' WHERE id = :'f1';
UPDATE properties SET status = 'active' WHERE id = :'f1';
SELECT pg_temp.check('...which restarts their free 30 days as before (tenant listings keep the free confirm)',
  (SELECT status = 'active' AND last_confirmed_at > now() - interval '1 minute' FROM properties WHERE id = :'f1'));
UPDATE properties SET status = 'deleted', deleted_at = now() WHERE id = :'f1';
SELECT pg_temp.mk('Farhan new home', 'tenant') AS f2 \gset
SELECT pg_temp.check('after deleting it a tenant can list the next place', (SELECT status = 'active' FROM properties WHERE id = :'f2'));
SELECT pg_temp.check('my_billing: a brand-new member still has their free slot', (public.my_billing() ->> 'free_slot_available')::boolean);
RESET ROLE;

-- ===================================================================== pause / resume cannot be used to renew
SELECT pg_temp.as_user(:D) \gset
SET ROLE authenticated;
UPDATE properties SET status = 'paused' WHERE id = :'d1';
SET ROLE postgres;
SELECT set_config('request.jwt.claim.sub', '', false) \gset
UPDATE properties SET last_confirmed_at = now() - interval '20 days' WHERE id = :'d1';
SET ROLE authenticated;
SELECT pg_temp.as_user(:D);
UPDATE properties SET status = 'active' WHERE id = :'d1';
SELECT pg_temp.check('resuming inside the period works, and does NOT restart the clock (no free renewal)',
  (SELECT status = 'active' AND last_confirmed_at < now() - interval '19 days' FROM properties WHERE id = :'d1'));
UPDATE properties SET status = 'paused' WHERE id = :'d1';
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false) \gset
UPDATE properties SET last_confirmed_at = now() - interval '31 days' WHERE id = :'d1';
SET ROLE authenticated;
SELECT pg_temp.as_user(:D);
SELECT pg_temp.expect_error('after the period, resuming needs a payment', format('UPDATE properties SET status = %L WHERE id = %L', 'active', :'d1'), 'needs a payment');
SELECT pg_temp.expect_error('...also through set_listing_lifecycle', format('SELECT public.set_listing_lifecycle(%L, %L)', :'d1', 'renew'), 'needs a payment');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false) \gset
UPDATE properties SET last_confirmed_at = now() - interval '2 days' WHERE id = :'d1';   -- put it back inside its period

-- ===================================================================== payments: owner side
SET ROLE authenticated;
SELECT pg_temp.as_user(:D);
SELECT (public.start_listing_payment(:'d2')) AS p1 \gset
SELECT pg_temp.check('start: a reference, the amount (Rs 49) and a pending state',
  (:'p1'::jsonb ->> 'reference') ~ '^RLK-[0-9A-F]{8}$' AND (:'p1'::jsonb ->> 'amount_paise')::int = 4900 AND (:'p1'::jsonb ->> 'status') = 'pending');
SELECT :'p1'::jsonb ->> 'id' AS pid1 \gset
SELECT pg_temp.check('start is idempotent: asking again returns the same payment', (public.start_listing_payment(:'d2') ->> 'id') = :'pid1');
SELECT pg_temp.expect_error('a free (not yet due) listing cannot be paid for', format('SELECT public.start_listing_payment(%L)', :'d1'), 'already paid until');
SELECT pg_temp.as_user(:E);
SELECT pg_temp.expect_error('start for someone else''s listing is refused', format('SELECT public.start_listing_payment(%L)', :'d2'), 'Listing not found');
SELECT pg_temp.expect_error('submit on someone else''s payment is refused', format('SELECT public.submit_listing_payment(%L, %L)', :'pid1', '123456789012'), 'no longer be changed');
SELECT pg_temp.as_user(:F);
SELECT pg_temp.expect_error('a tenant listing is free: nothing to pay', format('SELECT public.start_listing_payment(%L)', :'f2'), 'is free');
SELECT pg_temp.as_user(:D);
SELECT pg_temp.expect_error('UTR: too short', format('SELECT public.submit_listing_payment(%L, %L)', :'pid1', '12345'), '12-digit');
SELECT pg_temp.expect_error('UTR: letters', format('SELECT public.submit_listing_payment(%L, %L)', :'pid1', '12345678901A'), '12-digit');
SELECT pg_temp.expect_error('UTR: SQL-looking input', format('SELECT public.submit_listing_payment(%L, %L)', :'pid1', '1; drop table x;'), '12-digit');
SELECT public.submit_listing_payment(:'pid1', ' 1234 5678 9012 ');
SELECT pg_temp.check('submit: spaces are ignored and the payment is now waiting for the admin',
  (SELECT status = 'submitted' AND utr = '123456789012' FROM listing_payments WHERE id = :'pid1'));
SELECT pg_temp.expect_error('the owner cannot change a submitted payment', format('SELECT public.submit_listing_payment(%L, %L)', :'pid1', '999999999999'), 'no longer be changed');
SELECT pg_temp.expect_error('...or cancel it', format('SELECT public.cancel_listing_payment(%L)', :'pid1'), 'no longer be cancelled');
SELECT (public.start_listing_payment(:'d3')) ->> 'id' AS pid2 \gset
SELECT pg_temp.expect_error('the same UTR cannot pay for two listings', format('SELECT public.submit_listing_payment(%L, %L)', :'pid2', '123456789012'), 'already used');
SELECT pg_temp.check('the owner sees their own payments', (SELECT count(*) FROM listing_payments) = 2);
SELECT pg_temp.expect_error('an owner cannot approve their own payment (direct UPDATE)', format('UPDATE listing_payments SET status = %L WHERE id = %L', 'approved', :'pid1'), 'permission denied');
SELECT pg_temp.expect_error('...nor write a payment', format('INSERT INTO listing_payments (owner_id, property_id, amount_paise, reference, status) VALUES (%L, %L, 4900, %L, %L)', :D, :'d2', 'RLK-FORGED00', 'approved'), 'permission denied');
SELECT pg_temp.expect_error('...nor through the approve function', format('SELECT public.approve_listing_payment(%L)', :'pid1'), 'Admin access required');
SELECT pg_temp.as_user(:E);
SELECT pg_temp.check('another member sees none of those payments', (SELECT count(*) FROM listing_payments) = 0);
SELECT (public.start_listing_payment(:'e2')) ->> 'id' AS pid_e \gset
SELECT public.cancel_listing_payment(:'pid_e');
SELECT pg_temp.check('an unsubmitted payment can be cancelled', (SELECT status = 'cancelled' FROM listing_payments WHERE id = :'pid_e'));
RESET ROLE;

-- ===================================================================== payments: admin side
SET ROLE authenticated;
SELECT pg_temp.as_user(:B, 'aal2');
SELECT pg_temp.expect_error('a normal member cannot list payments', 'SELECT * FROM public.list_listing_payments()', 'Admin access required');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false) \gset
UPDATE users SET is_moderator = true WHERE id = :B;
SET ROLE authenticated;
SELECT pg_temp.as_user(:B, 'aal2');
SELECT pg_temp.expect_error('a moderator cannot approve payments (money is admin only)', format('SELECT public.approve_listing_payment(%L)', :'pid1'), 'Admin access required');
SELECT pg_temp.expect_error('...nor reject', format('SELECT public.reject_listing_payment(%L)', :'pid1'), 'Admin access required');
SELECT pg_temp.expect_error('...nor import a statement', 'SELECT public.approve_payments_by_utr(''[]''::jsonb)', 'Admin access required');
SELECT pg_temp.as_user(:C, 'aal1');
SELECT pg_temp.expect_error('an admin with only a password cannot approve (two-step verification)', format('SELECT public.approve_listing_payment(%L)', :'pid1'), 'Admin access required');
SELECT pg_temp.as_user(:C, 'aal2');
SELECT pg_temp.check('admin: sees the payment waiting, with owner and listing', (SELECT count(*) = 1 AND bool_and(owner_email = 'd@example.com' AND property_title = 'Dhruv second') FROM public.list_listing_payments('submitted')));
SELECT pg_temp.expect_error('admin: a bad status filter is refused', 'SELECT * FROM public.list_listing_payments(''wizard'')', 'Invalid status');
SELECT public.approve_listing_payment(:'pid1', 'Seen in bank at 10:42');
SELECT pg_temp.check('approve: the listing is live with a fresh period and no longer needs payment',
  (SELECT status = 'active' AND NOT needs_payment AND last_confirmed_at > now() - interval '1 minute' AND auto_paused_at IS NULL FROM properties WHERE id = :'d2'));
SELECT pg_temp.check('approve: the payment is recorded with who and when', (SELECT status = 'approved' AND decided_by = :C AND decision_note = 'Seen in bank at 10:42' FROM listing_payments WHERE id = :'pid1'));
SELECT pg_temp.expect_error('approve twice: the second approval is refused (no double credit)', format('SELECT public.approve_listing_payment(%L)', :'pid1'), 'already approved');
SELECT pg_temp.expect_error('reject after approve is refused', format('SELECT public.reject_listing_payment(%L)', :'pid1'), 'already approved');
SELECT pg_temp.expect_error('approve: an unknown payment', 'SELECT public.approve_listing_payment(gen_random_uuid())', 'not found');
-- reject path
SELECT public.reject_listing_payment(:'pid2', 'UTR not found in the bank statement');
SELECT pg_temp.check('reject: recorded, and the listing stays unpaid', (SELECT status = 'rejected' FROM listing_payments WHERE id = :'pid2') AND (SELECT needs_payment AND status = 'paused' FROM properties WHERE id = :'d3'));
RESET ROLE;

-- a paid listing: pausing and resuming keeps the end date
SELECT set_config('request.jwt.claim.sub', '', false) \gset
UPDATE properties SET last_confirmed_at = now() - interval '10 days' WHERE id = :'d2';
SET ROLE authenticated;
SELECT pg_temp.as_user(:D);
UPDATE properties SET status = 'paused' WHERE id = :'d2';
UPDATE properties SET status = 'active' WHERE id = :'d2';
SELECT pg_temp.check('a paid listing: pause and resume is free and does not move the end date', (SELECT status = 'active' AND last_confirmed_at < now() - interval '9 days' FROM properties WHERE id = :'d2'));
-- the owner can try again after a rejection
SELECT (public.start_listing_payment(:'d3')) ->> 'id' AS pid3 \gset
SELECT pg_temp.check('after a rejection the owner can start a new payment', :'pid3' <> :'pid2');
SELECT public.submit_listing_payment(:'pid3', '555555555555');
RESET ROLE;

-- ===================================================================== approving for a deleted listing
SET ROLE authenticated;
SELECT pg_temp.as_user(:D);
SELECT pg_temp.mk('Dhruv doomed') AS d4 \gset
SELECT (public.start_listing_payment(:'d4')) ->> 'id' AS pid4 \gset
SELECT public.submit_listing_payment(:'pid4', '666666666666');
UPDATE properties SET status = 'deleted', deleted_at = now() WHERE id = :'d4';
SELECT pg_temp.as_user(:C, 'aal2');
SELECT pg_temp.expect_error('approve: a payment for a listing that was deleted is refused', format('SELECT public.approve_listing_payment(%L)', :'pid4'), 'was deleted');
SELECT public.reject_listing_payment(:'pid4', 'Listing deleted');
RESET ROLE;

-- ===================================================================== bank statement import
SET ROLE authenticated;
SELECT pg_temp.as_user(:D);
SELECT pg_temp.mk('Dhruv import 1') AS i1 \gset
SELECT pg_temp.mk('Dhruv import 2') AS i2 \gset
SELECT public.start_listing_payment(:'i1') ->> 'id' AS ip1 \gset
SELECT public.start_listing_payment(:'i2') ->> 'id' AS ip2 \gset
SELECT public.submit_listing_payment(:'ip1', '700000000001');
SELECT public.submit_listing_payment(:'ip2', '700000000002');
SELECT pg_temp.as_user(:C, 'aal2');
SELECT public.approve_payments_by_utr('[{"utr":"700000000001","amount_paise":4900},{"utr":"700000000002","amount_paise":3000},{"utr":"799999999999","amount_paise":4900}]'::jsonb) AS imp \gset
SELECT pg_temp.check('import: the exact UTR with the exact amount is approved', jsonb_array_length(:'imp'::jsonb -> 'approved') = 1 AND (SELECT status = 'active' FROM properties WHERE id = :'i1'));
SELECT pg_temp.check('import: a wrong amount is reported, NOT approved', jsonb_array_length(:'imp'::jsonb -> 'wrong_amount') = 1 AND (SELECT status = 'paused' AND needs_payment FROM properties WHERE id = :'i2'));
SELECT pg_temp.check('import: an unknown UTR is reported, nothing guessed', :'imp'::jsonb -> 'unmatched' = '["799999999999"]'::jsonb);
SELECT public.approve_payments_by_utr('[{"utr":"700000000001","amount_paise":4900}]'::jsonb) AS imp2 \gset
SELECT pg_temp.check('import twice: an already approved payment is not approved again', jsonb_array_length(:'imp2'::jsonb -> 'approved') = 0 AND jsonb_array_length(:'imp2'::jsonb -> 'not_open') = 1);
SELECT pg_temp.expect_error('import: a non-list is refused', 'SELECT public.approve_payments_by_utr(''{"a":1}''::jsonb)', 'up to 5,000');
RESET ROLE;

-- ===================================================================== the daily job
SELECT set_config('request.jwt.claim.sub', '', false) \gset
UPDATE properties SET last_confirmed_at = now() - interval '31 days' WHERE id IN (:'i1', (SELECT id FROM properties WHERE title = 'Farhan new home'));
SET ROLE service_role;
SELECT public.run_listing_freshness() AS job \gset
SELECT pg_temp.check('job: an owner listing that ran out asks for payment and is marked billable',
  (SELECT status = 'paused' AND needs_payment AND auto_paused_at IS NOT NULL FROM properties WHERE id = :'i1')
  AND (:'job'::jsonb -> 'expired') @> jsonb_build_array(jsonb_build_object('id', :'i1'::text, 'billable', true)));
SELECT pg_temp.check('job: a tenant listing that ran out is paused the old way (free confirm, not billable)',
  (SELECT status = 'paused' AND NOT needs_payment FROM properties WHERE title = 'Farhan new home')
  AND (:'job'::jsonb -> 'expired') @> jsonb_build_array(jsonb_build_object('title', 'Farhan new home', 'billable', false)));
RESET ROLE;
UPDATE listing_payments SET created_at = now() - interval '8 days' WHERE id = :'ip2' AND status = 'submitted';   -- submitted ones never lapse
INSERT INTO listing_payments (owner_id, property_id, amount_paise, reference, created_at)
  VALUES (:D, :'i1', 4900, 'RLK-OLDOLD01', now() - interval '8 days');
SET ROLE service_role;
SELECT public.run_listing_freshness();
SELECT pg_temp.check('job: an unpaid request older than a week lapses', (SELECT status = 'expired' FROM listing_payments WHERE reference = 'RLK-OLDOLD01'));
SELECT pg_temp.check('job: a submitted payment waiting for the admin never lapses, however old', (SELECT status = 'submitted' FROM listing_payments WHERE id = :'ip2'));
RESET ROLE;

-- ===================================================================== reporting
SET ROLE authenticated;
SELECT pg_temp.as_user(:C, 'aal2');
SELECT pg_temp.check('admin dashboard: revenue block with approved payments', (public.admin_dashboard() -> 'revenue' ->> 'approved_total_paise')::int >= 9800 AND (public.admin_dashboard() -> 'revenue' ->> 'enabled')::boolean);
SELECT pg_temp.check('admin dashboard: counts what is waiting', (public.admin_dashboard() -> 'revenue' ->> 'waiting')::int >= 1);
SELECT pg_temp.as_user(:D);
SELECT pg_temp.check('owner overview: billing settings, payment state and paid-until per place',
  (SELECT o -> 'summary' -> 'billing' ->> 'upi_id' = 'relok@testbank'
          AND (o -> 'summary' ->> 'awaiting_payment')::int >= 1
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(o -> 'places') pl WHERE pl ->> 'id' = :'d3' AND (pl ->> 'needs_payment')::boolean AND pl -> 'payment' ->> 'status' = 'submitted')
          AND EXISTS (SELECT 1 FROM jsonb_array_elements(o -> 'places') pl WHERE pl ->> 'id' = :'d2' AND pl ->> 'paid_until' IS NOT NULL)
   FROM (SELECT public.owner_overview() AS o) x));
RESET ROLE;

-- ===================================================================== billing OFF: today's behaviour, nothing blocked
UPDATE private.app_settings SET value = 'off' WHERE key = 'billing';
SET ROLE authenticated;
SELECT pg_temp.as_user(:D);
SELECT pg_temp.mk('Dhruv free while off') AS off1 \gset
SELECT pg_temp.check('billing off: any number of owner listings go live, as before', (SELECT status = 'active' AND NOT needs_payment FROM properties WHERE id = :'off1'));
UPDATE properties SET status = 'active' WHERE id = :'d3';
SELECT pg_temp.check('billing off: a listing that was waiting can be made live', (SELECT status = 'active' FROM properties WHERE id = :'d3'));
SELECT pg_temp.expect_error('billing off: payments cannot be started', format('SELECT public.start_listing_payment(%L)', :'d2'), 'not switched on');
SELECT pg_temp.check('billing off: my_billing says so', NOT (public.my_billing() ->> 'enabled')::boolean);
RESET ROLE;
UPDATE private.app_settings SET value = 'on' WHERE key = 'billing';

-- ===================================================================== a deleted account keeps its payment records
SELECT count(*) AS pay_before FROM listing_payments \gset
DELETE FROM auth.users WHERE id = :D;
SELECT pg_temp.check('deleting an account keeps the payment records (owner cleared, amount and UTR kept)',
  (SELECT count(*) FROM listing_payments) = :'pay_before'::int AND (SELECT count(*) FROM listing_payments WHERE owner_id IS NULL AND status = 'approved') >= 2);

-- ===================================================================== tidy
SELECT set_config('request.jwt.claim.sub', '', false) \gset
DELETE FROM private.app_settings WHERE key IN ('billing', 'upi_id', 'upi_payee_name');
UPDATE users SET is_moderator = false WHERE id = :B;
