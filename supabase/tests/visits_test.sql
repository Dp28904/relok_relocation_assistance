-- Tests for migration 037: visits and the address window.
\set ON_ERROR_STOP 1
\set O '''99999999-0000-0000-0000-000000000371'''
\set T '''99999999-0000-0000-0000-000000000372'''
\set X '''99999999-0000-0000-0000-000000000373'''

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
CREATE OR REPLACE FUNCTION pg_temp.as_user(u uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', u::text, false) $$;
CREATE OR REPLACE FUNCTION pg_temp.mk(title text) RETURNS uuid LANGUAGE sql AS $$
  SELECT public.create_property(jsonb_build_object(
    'title', title, 'description', 'x', 'monthly_rent', 9000, 'security_deposit', 9000, 'property_type', 'Apartment',
    'address', 'B-14 Visit Residency', 'locality', 'Sector 21', 'city', 'Gandhinagar', 'bedrooms', 1, 'bathrooms', 1, 'furnished', 'Full',
    'available_from', current_date::text, 'gender_preference', 'Any', 'food_preference', 'Both',
    'details', jsonb_build_object('postedBy', 'owner')))
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

DELETE FROM private.app_settings WHERE key IN ('features', 'billing');
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:O, 'o37@example.com', '{"full_name":"Om Owner"}'),
  (:T, 't37@example.com', '{"full_name":"Tara Tenant"}'),
  (:X, 'x37@example.com', '{"full_name":"Xavi Other"}');
UPDATE public.users SET role = 'owner' WHERE id = :O;

SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.mk('Visit flat') AS pid \gset
RESET ROLE;

SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.expect_error('visits refused while the switch is off',
  format('SELECT public.request_visit(%L, %L, ARRAY[now() + interval %L])', :'pid', 'in_person', '1 day'), 'not open yet');
RESET ROLE;
INSERT INTO private.app_settings VALUES ('features', '{"visits": true}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;

SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a time less than 2 hours away is refused',
  format('SELECT public.request_visit(%L, %L, ARRAY[now() + interval %L])', :'pid', 'in_person', '30 minutes'), '2 hours');
SELECT pg_temp.expect_error('more than three times is refused',
  format('SELECT public.request_visit(%L, %L, ARRAY[now()+interval %L, now()+interval %L, now()+interval %L, now()+interval %L])', :'pid', 'in_person', '1 day', '2 days', '3 days', '4 days'), 'one to three');
SELECT (public.request_visit(:'pid', 'in_person', ARRAY[now() + interval '2 hours 5 minutes', now() + interval '2 days'], 'Evening is best') ->> 'id') AS vid \gset
SELECT pg_temp.check('the tenant asks for a visit with two times', (SELECT status = 'requested' AND cardinality(proposed_times) = 2 FROM visits WHERE id = :'vid'));
SELECT pg_temp.expect_error('a second open visit for the same place is refused',
  format('SELECT public.request_visit(%L, %L, ARRAY[now() + interval %L])', :'pid', 'video', '3 days'), 'already have a visit');
SELECT pg_temp.check('before confirmation, no address', (SELECT count(*) = 0 FROM public.listing_location(:'pid')));
SELECT pg_temp.expect_error('the tenant cannot confirm their own visit',
  format('SELECT public.respond_visit(%L, true, (SELECT proposed_times[1] FROM visits WHERE id = %L))', :'vid', :'vid'), 'not found');
SELECT pg_temp.expect_error('members cannot write visits directly', format('UPDATE visits SET status = %L WHERE id = %L', 'confirmed', :'vid'), 'permission denied');
RESET ROLE;

SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.expect_error('the owner cannot book their own place',
  format('SELECT public.request_visit(%L, %L, ARRAY[now() + interval %L])', :'pid', 'in_person', '1 day'), 'own listing');
SELECT pg_temp.expect_error('the host must pick one of the suggested times',
  format('SELECT public.respond_visit(%L, true, now() + interval %L)', :'vid', '5 days'), 'Pick one');
SELECT public.respond_visit(:'vid', true, (SELECT proposed_times[1] FROM visits WHERE id = :'vid'), 'Ring bell 2');
SELECT pg_temp.check('the host confirms the earliest time', (SELECT status = 'confirmed' AND starts_at = proposed_times[1] FROM visits WHERE id = :'vid'));
SELECT pg_temp.expect_error('the visit cannot be marked done before it happens', format('SELECT public.mark_visit(%L, %L)', :'vid', 'done'), 'not happened yet');
RESET ROLE;

SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.check('within 3 hours of the visit, the tenant gets the address',
  (SELECT address = 'B-14 Visit Residency' FROM public.listing_location(:'pid')));
RESET ROLE;
SELECT pg_temp.check('and the reveal is logged as a visit', (SELECT count(*) = 1 FROM address_reveals WHERE property_id = :'pid' AND viewer_id = :T AND reason = 'visit'));

SELECT pg_temp.as_user(:X);
SET ROLE authenticated;
SELECT pg_temp.check('someone else still gets nothing', (SELECT count(*) = 0 FROM public.listing_location(:'pid')));
SELECT pg_temp.check('and cannot see the visit', (SELECT count(*) = 0 FROM visits WHERE id = :'vid'));
SELECT pg_temp.expect_error('and cannot cancel it', format('SELECT public.cancel_visit(%L)', :'vid'), 'not found');
RESET ROLE;

-- The window closes 24 hours after the slot.
UPDATE visits SET starts_at = now() - interval '25 hours', proposed_times = ARRAY[now() - interval '25 hours'] WHERE id = :'vid';
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.check('25 hours after the visit, the address is closed again', (SELECT count(*) = 0 FROM public.listing_location(:'pid')));
SELECT pg_temp.check('my_visits shows the tenant their visit', (SELECT count(*) = 1 AND bool_and(role = 'tenant' AND other_name = 'Om') FROM public.my_visits()));
RESET ROLE;
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT public.mark_visit(:'vid', 'done');
SELECT pg_temp.check('the host marks it done afterwards', (SELECT status = 'done' FROM visits WHERE id = :'vid'));
RESET ROLE;

-- Video visits need a link; declining and cancelling.
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT (public.request_visit(:'pid', 'video', ARRAY[now() + interval '1 day']) ->> 'id') AS vid2 \gset
RESET ROLE;
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a video visit needs a https link', format('SELECT public.respond_visit(%L, true, (SELECT proposed_times[1] FROM visits WHERE id = %L), NULL, %L)', :'vid2', :'vid2', 'zoom.us/x'), 'video call link');
SELECT public.respond_visit(:'vid2', true, (SELECT proposed_times[1] FROM visits WHERE id = :'vid2'), NULL, 'https://meet.example.com/abc');
RESET ROLE;
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.check('a video visit never opens the address', (SELECT count(*) = 0 FROM public.listing_location(:'pid')));
SELECT pg_temp.check('the tenant sees the video link once confirmed', (SELECT video_link = 'https://meet.example.com/abc' FROM public.my_visits() WHERE id = :'vid2'));
SELECT public.cancel_visit(:'vid2', 'Found a place');
SELECT pg_temp.check('the tenant can cancel', (SELECT status = 'cancelled' AND cancelled_by = :T FROM visits WHERE id = :'vid2'));
RESET ROLE;

-- The cap on open visits.
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.mk('Cap 1') AS c1 \gset
SELECT pg_temp.mk('Cap 2') AS c2 \gset
SELECT pg_temp.mk('Cap 3') AS c3 \gset
SELECT pg_temp.mk('Cap 4') AS c4 \gset
SELECT pg_temp.mk('Cap 5') AS c5 \gset
SELECT pg_temp.mk('Cap 6') AS c6 \gset
RESET ROLE;
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT public.request_visit(:'c1', 'in_person', ARRAY[now() + interval '1 day']);
SELECT public.request_visit(:'c2', 'in_person', ARRAY[now() + interval '1 day']);
SELECT public.request_visit(:'c3', 'in_person', ARRAY[now() + interval '1 day']);
SELECT public.request_visit(:'c4', 'in_person', ARRAY[now() + interval '1 day']);
SELECT public.request_visit(:'c5', 'in_person', ARRAY[now() + interval '1 day']);
SELECT pg_temp.expect_error('a sixth open visit is refused (stops address harvesting)',
  format('SELECT public.request_visit(%L, %L, ARRAY[now() + interval %L])', :'c6', 'in_person', '1 day'), '5 visits open');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
DELETE FROM private.app_settings WHERE key = 'features';
