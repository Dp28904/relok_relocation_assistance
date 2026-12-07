-- Tests for migration 029: the exact address and position are private.
\set ON_ERROR_STOP 1
\set O '''99999999-0000-0000-0000-000000000291'''
\set T '''99999999-0000-0000-0000-000000000292'''
\set M '''99999999-0000-0000-0000-000000000293'''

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

DELETE FROM private.app_settings WHERE key = 'require_staff_mfa';
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:O, 'o29@example.com', '{"full_name":"Om Owner"}'),
  (:T, 't29@example.com', '{"full_name":"Tara Tenant"}'),
  (:M, 'm29@example.com', '{"full_name":"Mira Moderator"}');
UPDATE public.users SET role = 'owner' WHERE id = :O;
UPDATE public.users SET is_moderator = true WHERE id = :M;
SELECT set_config('request.jwt.claim.sub', '', false);

INSERT INTO properties (owner_id, title, description, monthly_rent, security_deposit, property_type, address, locality, city,
                        latitude, longitude, bedrooms, bathrooms, furnished, available_from, gender_preference, food_preference)
VALUES (:O, 'Location test flat', 'x', 12000, 12000, 'Apartment', 'B-14, Shanti Residency, Sector 21', 'Sector 21', 'Gandhinagar',
        23.2316, 72.6645, 2, 2, 'Full', current_date, 'Any', 'Both');
UPDATE properties SET status = 'active' WHERE title = 'Location test flat';
SELECT id AS pid FROM properties WHERE title = 'Location test flat' \gset

-- ---------------------------------------------------------------- approximate position
SELECT pg_temp.check('the approximate position is filled in',
  (SELECT approx_lat IS NOT NULL AND approx_lng IS NOT NULL FROM properties WHERE id = :'pid'));
SELECT pg_temp.check('it is 150-400 m from the real spot',
  (SELECT sqrt(power((approx_lat - latitude) * 111320, 2) + power((approx_lng - longitude) * 111320 * cos(radians(latitude)), 2))
          BETWEEN 140 AND 410 FROM properties WHERE id = :'pid'));
SELECT approx_lat AS a1 FROM properties WHERE id = :'pid' \gset
UPDATE properties SET title = 'Location test flat' WHERE id = :'pid';
SELECT pg_temp.check('saving again does not move it (no averaging back to the real spot)', (SELECT approx_lat = :a1 FROM properties WHERE id = :'pid'));
UPDATE properties SET approx_lat = latitude, approx_lng = longitude WHERE id = :'pid';
SELECT pg_temp.check('it cannot be set to the real spot by hand', (SELECT approx_lat = :a1 FROM properties WHERE id = :'pid'));

-- ---------------------------------------------------------------- another member
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.check('a member can still see the listing, area and approximate position',
  (SELECT title = 'Location test flat' AND locality = 'Sector 21' AND approx_lat IS NOT NULL FROM properties WHERE id = :'pid'));
SELECT pg_temp.expect_error('a member cannot read the exact address', format('SELECT address FROM properties WHERE id = %L', :'pid'), 'permission denied');
SELECT pg_temp.expect_error('nor the exact latitude', format('SELECT latitude FROM properties WHERE id = %L', :'pid'), 'permission denied');
SELECT pg_temp.expect_error('nor search by it', $q$SELECT id FROM properties WHERE address ILIKE '%Shanti%'$q$, 'permission denied');
SELECT pg_temp.expect_error('nor select every column', format('SELECT * FROM properties WHERE id = %L', :'pid'), 'permission denied');
SELECT pg_temp.check('listing_location() gives a member nothing', (SELECT count(*) = 0 FROM public.listing_location(:'pid')));
SELECT pg_temp.expect_error('a member cannot read the reveal log as a list of who looked', 'SELECT * FROM address_reveals WHERE viewer_id IS NOT NULL LIMIT 0; SELECT 1/(SELECT count(*) FROM address_reveals)::int', 'division by zero');
RESET ROLE;

SET ROLE anon;
SELECT pg_temp.expect_error('signed out: listing_location() is refused', format('SELECT * FROM public.listing_location(%L)', :'pid'), 'permission denied');
RESET ROLE;

-- ---------------------------------------------------------------- owner
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.check('the owner gets the exact address and position',
  (SELECT address = 'B-14, Shanti Residency, Sector 21' AND latitude = 23.2316 FROM public.listing_location(:'pid')));
UPDATE properties SET address = 'B-15, Shanti Residency, Sector 21' WHERE id = :'pid';
SELECT pg_temp.check('the owner can still change the address', (SELECT address = 'B-15, Shanti Residency, Sector 21' FROM public.listing_location(:'pid')));
RESET ROLE;
SELECT pg_temp.check('owner reads are not logged', (SELECT count(*) = 0 FROM address_reveals WHERE property_id = :'pid'));

-- ---------------------------------------------------------------- staff
SELECT pg_temp.as_user(:M, 'aal1');
SET ROLE authenticated;
SELECT pg_temp.check('a moderator without two-step verification gets nothing', (SELECT count(*) = 0 FROM public.listing_location(:'pid')));
RESET ROLE;
SELECT pg_temp.as_user(:M, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.check('a moderator with two-step verification gets the address', (SELECT count(*) = 1 FROM public.listing_location(:'pid')));
SELECT pg_temp.check('staff can read the reveal log', (SELECT count(*) >= 1 FROM address_reveals WHERE property_id = :'pid'));
RESET ROLE;
SELECT pg_temp.check('the staff read is logged with who and why',
  (SELECT count(*) = 1 FROM address_reveals WHERE property_id = :'pid' AND viewer_id = :M AND reason = 'staff'));

-- ---------------------------------------------------------------- deleted listing
UPDATE properties SET status = 'deleted', deleted_at = now() WHERE id = :'pid';
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.check('a deleted listing gives nothing, even to the owner', (SELECT count(*) = 0 FROM public.listing_location(:'pid')));
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
