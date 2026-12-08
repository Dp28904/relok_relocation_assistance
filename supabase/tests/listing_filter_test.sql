-- Tests for migration 048: contact details are hidden in listing and profile text, even through direct API calls.
\set ON_ERROR_STOP 1
\set O '''99999999-0000-0000-0000-000000000481'''

CREATE OR REPLACE FUNCTION pg_temp.check(label text, ok boolean) RETURNS void
LANGUAGE plpgsql AS $$ BEGIN RAISE NOTICE '%  %', CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, label; END $$;
CREATE OR REPLACE FUNCTION pg_temp.as_user(u uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', u::text, false) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES (:O, 'o48@example.com', '{"full_name":"Om Owner"}');
UPDATE public.users SET role = 'owner' WHERE id = :O;

-- ---------------------------------------------------------------- jsonb helper
SELECT pg_temp.check('jsonb: strings at any depth are masked, other values kept',
  private.mask_contacts_jsonb('{"a":"call 9876543210","b":{"c":["mail x@y.com", 12000, true]},"d":null}'::jsonb)
  = '{"a":"call [contact hidden]","b":{"c":["mail [contact hidden]", 12000, true]},"d":null}'::jsonb);
SELECT pg_temp.check('jsonb: empty object and array survive',
  private.mask_contacts_jsonb('{"a":{},"b":[]}'::jsonb) = '{"a":{},"b":[]}'::jsonb);

-- ---------------------------------------------------------------- listings, as the owner through the API
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
INSERT INTO properties (owner_id, title, description, monthly_rent, security_deposit, property_type, address, locality, city,
                        bedrooms, bathrooms, furnished, available_from, gender_preference, food_preference, details)
VALUES (:O, 'Flat 48 call 98765 43210', 'Rent 12000, deposit 15000. WhatsApp wa.me/919876543210 or nine eight seven six five four three two one zero',
        12000, 12000, 'Apartment', 'B-14 Sector 21', 'Sector 21', 'Gandhinagar', 2, 2, 'Full', current_date, 'Any', 'Both',
        '{"postedBy":"owner","landlordNote":"Mail me at om@example.com","floor":"3rd"}');
RESET ROLE;
SELECT id AS pid, title, description, details FROM properties WHERE owner_id = :O \gset

SELECT pg_temp.check('insert: number in the title hidden', :'title' = 'Flat 48 call [contact hidden]');
SELECT pg_temp.check('insert: link and spelled-out number hidden, rents kept',
  :'description' = 'Rent 12000, deposit 15000. WhatsApp [contact hidden] or [contact hidden]');
SELECT pg_temp.check('insert: email inside details hidden, other details kept',
  (:'details'::jsonb ->> 'landlordNote') = 'Mail me at [contact hidden]' AND (:'details'::jsonb ->> 'floor') = '3rd'
  AND (:'details'::jsonb ->> 'postedBy') = 'owner');

SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
UPDATE properties SET description = 'Changed: ring +91 98765-43210' WHERE id = :'pid';
RESET ROLE;
SELECT pg_temp.check('update: number added later is hidden',
  (SELECT description FROM properties WHERE id = :'pid') = 'Changed: ring [contact hidden]');

-- A long title stays within the 200-character limit after masking.
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
UPDATE properties SET title = repeat('a', 189) || ' 9876543210' WHERE id = :'pid';
RESET ROLE;
SELECT pg_temp.check('update: masked title kept within 200 characters',
  (SELECT char_length(title) FROM properties WHERE id = :'pid') = 200);

-- ---------------------------------------------------------------- profiles
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
UPDATE profiles SET bio = 'Owner. Call 9876543210 anytime', occupation = 'Broker 9123456789' WHERE user_id = :O;
RESET ROLE;
SELECT pg_temp.check('profile: number in bio hidden',
  (SELECT bio FROM profiles WHERE user_id = :O) = 'Owner. Call [contact hidden] anytime');
SELECT pg_temp.check('profile: number in occupation hidden',
  (SELECT occupation FROM profiles WHERE user_id = :O) = 'Broker [contact hidden]');
SELECT pg_temp.check('profile: ordinary text untouched',
  (SELECT full_name FROM profiles WHERE user_id = :O) = 'Om Owner');

SELECT set_config('request.jwt.claim.sub', '', false);
