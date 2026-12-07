-- Tests for migration 039: police registration, handover records, renewals and reminders.
\set ON_ERROR_STOP 1
\set O '''99999999-0000-0000-0000-000000000391'''
\set T '''99999999-0000-0000-0000-000000000392'''
\set X '''99999999-0000-0000-0000-000000000393'''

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
CREATE OR REPLACE FUNCTION pg_temp.as_user(u uuid) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', u::text, false) $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

DELETE FROM private.app_settings WHERE key IN ('features', 'billing');
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:O, 'o39@example.com', '{"full_name":"Om Owner"}'), (:T, 't39@example.com', '{"full_name":"Tara Tenant"}'), (:X, 'x39@example.com', '{"full_name":"Xavi"}');
UPDATE public.users SET role = 'owner' WHERE id = :O;
SELECT set_config('request.jwt.claim.sub', '', false);

-- A signed agreement, built directly (the path to "signed" is tested in agreements_test).
INSERT INTO properties (owner_id, title, description, monthly_rent, security_deposit, property_type, address, locality, city, bedrooms, bathrooms, furnished, available_from, gender_preference, food_preference)
VALUES (:O, 'After flat', 'x', 10000, 20000, 'Apartment', 'A-1', 'Sector 21', 'Gandhinagar', 1, 1, 'Full', current_date, 'Any', 'Both');
SELECT id AS pid FROM properties WHERE title = 'After flat' \gset
INSERT INTO agreements (property_id, owner_id, tenant_id, created_by, status, terms, terms_hash, signed_at)
VALUES (:'pid', :O, :T, :T, 'signing',
        jsonb_build_object('rent', 10000, 'deposit', 20000, 'start_date', (current_date - 320)::text, 'months', 11, 'escalation_pct', 5), 'h', now() - interval '10 days')
RETURNING id AS aid \gset
INSERT INTO agreement_parties (agreement_id, role, user_id) VALUES (:'aid', 'owner', :O), (:'aid', 'tenant', :T);
UPDATE agreements SET status = 'signed' WHERE id = :'aid';
SELECT pg_temp.check('signing creates the police registration task', (SELECT status = 'todo' FROM police_registrations WHERE agreement_id = :'aid'));

-- ---------------------------------------------------------------- police
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.check('the tenant can see it', (SELECT count(*) = 1 FROM police_registrations WHERE agreement_id = :'aid'));
SELECT pg_temp.expect_error('only the owner records it', format('SELECT public.set_police_status(%L, %L, %L)', :'aid', 'submitted', 'APP1'), 'Only the owner');
RESET ROLE;
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.expect_error('submitted needs the portal reference', format('SELECT public.set_police_status(%L, %L)', :'aid', 'submitted'), 'application or acknowledgement number');
SELECT public.set_police_status(:'aid', 'submitted', 'GJ-APP-12345');
SELECT pg_temp.check('the owner records the submission', (SELECT status = 'submitted' AND reference = 'GJ-APP-12345' AND submitted_at IS NOT NULL FROM police_registrations WHERE agreement_id = :'aid'));
RESET ROLE;
SELECT pg_temp.as_user(:X);
SET ROLE authenticated;
SELECT pg_temp.check('a stranger sees nothing', (SELECT count(*) = 0 FROM police_registrations WHERE agreement_id = :'aid'));
RESET ROLE;

-- ---------------------------------------------------------------- handover
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.expect_error('readings must be numbers', format('SELECT public.save_handover_report(%L, %L, %L, %L, NULL)', :'aid', 'move_in', '{"electricity": "lots"}', 'x'), 'as numbers');
SELECT pg_temp.expect_error('photos must be in this agreement''s folder', format('SELECT public.save_handover_report(%L, %L, %L, NULL, ARRAY[%L])', :'aid', 'move_in', '{}', 'someone-else/x.jpg'), 'Invalid photo');
SELECT public.save_handover_report(:'aid', 'move_in', '{"electricity": 12345, "water": 678}', 'Walls freshly painted. One kitchen tile cracked.',
  ARRAY[:'aid' || '/11111111-1111-1111-1111-111111111111.jpg']) AS rid \gset
SELECT pg_temp.expect_error('the writer cannot confirm their own record', format('SELECT public.confirm_handover_report(%L)', :'rid'), 'other side confirms');
RESET ROLE;
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT public.confirm_handover_report(:'rid');
SELECT pg_temp.check('the owner confirms the move-in record', (SELECT confirmed_by = :O FROM handover_reports WHERE id = :'rid'));
SELECT pg_temp.expect_error('a confirmed record cannot be changed', format('SELECT public.save_handover_report(%L, %L, %L, %L, NULL)', :'aid', 'move_in', '{}', 'changed'), 'cannot be changed');
SELECT pg_temp.check('the owner can upload photos to the agreement folder', public.handover_folder_ok(:'aid' || '/x.jpg'));
RESET ROLE;
SELECT pg_temp.as_user(:X);
SET ROLE authenticated;
SELECT pg_temp.check('a stranger cannot use the folder', NOT public.handover_folder_ok(:'aid' || '/x.jpg'));
SELECT pg_temp.check('or read the record', (SELECT count(*) = 0 FROM handover_reports WHERE agreement_id = :'aid'));
RESET ROLE;
SET ROLE anon;
SELECT pg_temp.expect_error('signed out: the folder check is not callable', format('SELECT public.handover_folder_ok(%L)', :'aid' || '/x.jpg'), 'permission denied');
RESET ROLE;

-- ---------------------------------------------------------------- reminders and renewal
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.run_agreement_reminders() AS rem \gset
SELECT pg_temp.check('the agreement ending within 30 days gets one renewal reminder to both', jsonb_array_length(:'rem'::jsonb -> 'renewals') = 1
  AND jsonb_array_length(:'rem'::jsonb -> 'renewals' -> 0 -> 'emails') = 2);
SELECT public.run_agreement_reminders() AS rem2 \gset
SELECT pg_temp.check('and not twice', jsonb_array_length(:'rem2'::jsonb -> 'renewals') = 0);
UPDATE police_registrations SET status = 'todo', reference = NULL, reminded_at = NULL WHERE agreement_id = :'aid';
SELECT public.run_agreement_reminders() AS rem3 \gset
SELECT pg_temp.check('a police registration still to do after a week is reminded', jsonb_array_length(:'rem3'::jsonb -> 'police') = 1);

SELECT pg_temp.as_user(:X);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a stranger cannot renew it', format('SELECT public.renew_agreement(%L)', :'aid'), 'not found');
RESET ROLE;
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT public.renew_agreement(:'aid') AS nid \gset
SELECT pg_temp.check('the tenant starts the renewal: same terms, from the day after, rent +5%',
  (SELECT status = 'draft' AND renewed_from = :'aid' AND (terms ->> 'rent')::int = 10500
          AND (terms ->> 'start_date')::date = (current_date - 320 + interval '11 months')::date FROM agreements WHERE id = :'nid'));
SELECT pg_temp.expect_error('only one renewal at a time', format('SELECT public.renew_agreement(%L)', :'aid'), 'already been started');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
