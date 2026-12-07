-- Tests for migration 036: furnished monthly stays.
\set ON_ERROR_STOP 1
\set O '''99999999-0000-0000-0000-000000000361'''
\set T '''99999999-0000-0000-0000-000000000362'''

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
    'title', title, 'description', 'x', 'monthly_rent', 18000, 'security_deposit', 18000, 'property_type', 'Apartment',
    'address', 'Test road', 'locality', 'Infocity', 'city', 'Gandhinagar', 'bedrooms', 1, 'bathrooms', 1, 'furnished', 'Full',
    'available_from', current_date::text, 'gender_preference', 'Any', 'food_preference', 'Both',
    'details', jsonb_build_object('postedBy', 'owner')))
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

DELETE FROM private.app_settings WHERE key IN ('features', 'billing');
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:O, 'o36@example.com', '{"full_name":"Om Owner"}'),
  (:T, 't36@example.com', '{"full_name":"Tara Tenant"}');
UPDATE public.users SET role = 'owner' WHERE id = :O;

SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.mk('Stay flat') AS pid \gset
SELECT pg_temp.expect_error('stay terms are refused while the switch is off',
  format('INSERT INTO stay_terms (property_id, monthly_price) VALUES (%L, 25000)', :'pid'), 'row-level security');
RESET ROLE;
INSERT INTO private.app_settings VALUES ('features', '{"stays": true}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;

SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
INSERT INTO stay_terms (property_id, monthly_price, includes, wifi_mbps, power_backup, housekeeping, min_months, gst_invoice, foreign_guests_ok)
VALUES (:'pid', 25000, ARRAY['electricity','wifi','housekeeping'], 100, true, 'weekly', 1, true, true);
SELECT pg_temp.check('the owner offers the listing as a furnished monthly stay', (SELECT monthly_price = 25000 AND housekeeping = 'weekly' FROM stay_terms WHERE property_id = :'pid'));
UPDATE stay_terms SET monthly_price = 27000 WHERE property_id = :'pid';
SELECT pg_temp.check('and can change the terms', (SELECT monthly_price = 27000 FROM stay_terms WHERE property_id = :'pid'));
SELECT pg_temp.expect_error('stays shorter than a month are refused (nightly stays need homestay registration)',
  format('UPDATE stay_terms SET min_months = 0 WHERE property_id = %L', :'pid'), 'min_months');
SELECT pg_temp.expect_error('an unknown "included" item is refused',
  format('UPDATE stay_terms SET includes = ARRAY[%L] WHERE property_id = %L', 'jacuzzi', :'pid'), 'includes');
SELECT pg_temp.expect_error('maximum stay cannot be shorter than the minimum',
  format('UPDATE stay_terms SET min_months = 6, max_months = 3 WHERE property_id = %L', :'pid'), 'check');
RESET ROLE;

SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.check('a member sees the stay terms of a live listing', (SELECT count(*) = 1 FROM stay_terms WHERE property_id = :'pid'));
SELECT pg_temp.expect_error('another member cannot add stay terms to someone else''s listing',
  format('INSERT INTO stay_terms (property_id, monthly_price) VALUES (%L, 1000)', :'pid'), NULL);
UPDATE stay_terms SET monthly_price = 1000 WHERE property_id = :'pid';
DELETE FROM stay_terms WHERE property_id = :'pid';
RESET ROLE;
SELECT pg_temp.check('another member cannot change or remove them', (SELECT monthly_price = 27000 FROM stay_terms WHERE property_id = :'pid'));

SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
UPDATE properties SET status = 'paused' WHERE id = :'pid';
RESET ROLE;
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.check('when the listing is paused, its stay terms are hidden too', (SELECT count(*) = 0 FROM stay_terms WHERE property_id = :'pid'));
RESET ROLE;

SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
DELETE FROM stay_terms WHERE property_id = :'pid';
SELECT pg_temp.check('the owner can stop offering it as a stay', (SELECT count(*) = 0 FROM stay_terms WHERE property_id = :'pid'));
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
DELETE FROM private.app_settings WHERE key = 'features';
