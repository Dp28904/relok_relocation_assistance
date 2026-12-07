-- Tests for migration 042: vendors and move-in service bookings.
\set ON_ERROR_STOP 1
\set S '''99999999-0000-0000-0000-000000000421'''
\set M '''99999999-0000-0000-0000-000000000422'''
\set X '''99999999-0000-0000-0000-000000000423'''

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
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

DELETE FROM private.app_settings WHERE key IN ('features', 'require_staff_mfa');
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:S, 's42@example.com', '{"full_name":"Sana Staff"}'), (:M, 'm42@example.com', '{"full_name":"Mona Member"}'), (:X, 'x42@example.com', '{"full_name":"Xavi"}');
UPDATE public.users SET is_moderator = true WHERE id = :S;

SELECT pg_temp.as_user(:M);
SET ROLE authenticated;
SELECT pg_temp.expect_error('members cannot add vendors', $q$SELECT public.staff_save_vendor(NULL, '{"name":"Fake","category":"movers"}')$q$, 'Staff access required');
RESET ROLE;
SELECT pg_temp.as_user(:S, 'aal2');
SET ROLE authenticated;
SELECT public.staff_save_vendor(NULL, '{"name":"Shree Packers","category":"movers","description":"Local and intercity moves","price_from":4500,"price_unit":"per move","commission_pct":12,"contact_phone":"+91 98765 11111","contact_email":"Ops@Shree.example"}') AS vid \gset
RESET ROLE;

SELECT pg_temp.as_user(:M);
SET ROLE authenticated;
SELECT pg_temp.check('members see the vendor listing', (SELECT name = 'Shree Packers' AND price_from = 4500 FROM vendors WHERE id = :'vid'));
SELECT pg_temp.expect_error('but never the vendor phone', 'SELECT contact_phone FROM vendors', 'permission denied');
SELECT pg_temp.expect_error('bookings refused while the switch is off', format('SELECT public.request_service(%L, current_date + 3, %L)', :'vid', 'x'), 'not open yet');
RESET ROLE;
INSERT INTO private.app_settings VALUES ('features', '{"movein": true}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;

SELECT pg_temp.as_user(:M);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a date in the past is refused', format('SELECT public.request_service(%L, current_date - 1, %L)', :'vid', 'x'), 'next 4 months');
SELECT public.request_service(:'vid', current_date + 5, '1BHK from Ahmedabad to Sector 21') AS bid \gset
SELECT pg_temp.check('the member requests a booking', (SELECT status = 'requested' AND category = 'movers' FROM service_bookings WHERE id = :'bid'));
SELECT pg_temp.check('no vendor contact before Relok confirms', (SELECT count(*) = 0 FROM public.booking_vendor_contact(:'bid')));
SELECT pg_temp.expect_error('members cannot confirm their own booking', format('SELECT public.staff_update_booking(%L, %L, 100)', :'bid', 'confirmed'), 'Staff access required');
SELECT pg_temp.expect_error('members cannot write bookings directly', format('UPDATE service_bookings SET status = %L', 'completed'), 'permission denied');
RESET ROLE;
SELECT pg_temp.as_user(:X);
SET ROLE authenticated;
SELECT pg_temp.check('another member sees no bookings', (SELECT count(*) = 0 FROM service_bookings));
SELECT pg_temp.check('or the contact', (SELECT count(*) = 0 FROM public.booking_vendor_contact(:'bid')));
RESET ROLE;

SELECT pg_temp.as_user(:S, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.expect_error('confirming needs a quote', format('SELECT public.staff_update_booking(%L, %L)', :'bid', 'confirmed'), 'quote');
SELECT public.staff_update_booking(:'bid', 'confirmed', 6000, NULL, 'Saturday 9 am');
RESET ROLE;
SELECT pg_temp.as_user(:M);
SET ROLE authenticated;
SELECT pg_temp.check('once confirmed, the member gets the vendor contact', (SELECT phone = '+91 98765 11111' AND email = 'ops@shree.example' FROM public.booking_vendor_contact(:'bid')));
RESET ROLE;
SELECT pg_temp.as_user(:S, 'aal2');
SET ROLE authenticated;
SELECT public.staff_update_booking(:'bid', 'completed', NULL, 5500);
SELECT pg_temp.expect_error('a completed booking stays completed', format('SELECT public.staff_update_booking(%L, %L)', :'bid', 'cancelled'), 'stays completed');
SELECT pg_temp.check('staff list shows it', (SELECT count(*) = 1 FROM public.staff_list_bookings('completed') WHERE id = :'bid'));
RESET ROLE;
SELECT pg_temp.check('completing fixes the commission: 12% of Rs 5,500 = Rs 660', (SELECT final_amount = 5500 AND commission_paise = 66000 FROM service_bookings WHERE id = :'bid'));

SELECT pg_temp.as_user(:S, 'aal2');
SET ROLE authenticated;
SELECT public.staff_save_vendor(:'vid', '{"commission_pct": 20}');
RESET ROLE;
SELECT pg_temp.check('changing the vendor rate later does not change past commission', (SELECT commission_paise = 66000 FROM service_bookings WHERE id = :'bid'));

SELECT pg_temp.as_user(:M);
SET ROLE authenticated;
SELECT public.request_service(:'vid', current_date + 9, 'Second move') AS bid2 \gset
SELECT public.cancel_service(:'bid2');
SELECT pg_temp.check('the member can cancel a request', (SELECT status = 'cancelled' FROM service_bookings WHERE id = :'bid2'));
RESET ROLE;
SELECT pg_temp.as_user(:S, 'aal2');
SET ROLE authenticated;
SELECT public.staff_save_vendor(:'vid', '{"active": false}');
RESET ROLE;
SELECT pg_temp.as_user(:M);
SET ROLE authenticated;
SELECT pg_temp.check('an inactive vendor disappears for members', (SELECT count(*) = 0 FROM vendors WHERE id = :'vid'));
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
DELETE FROM private.app_settings WHERE key = 'features';
