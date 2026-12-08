-- Tests for migration 049: Aadhaar for everyone, PAN for owners and brokers, DigiLocker or a manual check.
\set ON_ERROR_STOP 1
\set O '''99999999-0000-0000-0000-000000000491'''
\set T '''99999999-0000-0000-0000-000000000492'''
\set S '''99999999-0000-0000-0000-000000000493'''
\set B '''99999999-0000-0000-0000-000000000494'''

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
  (:O, 'o49@example.com', '{"full_name":"Olga Owner"}'), (:T, 't49@example.com', '{"full_name":"Tina Tenant"}'),
  (:S, 's49@example.com', '{"full_name":"Sam Staff"}'), (:B, 'b49@example.com', '{"full_name":"Bina Broker"}');
UPDATE public.users SET role = 'owner' WHERE id = :O;
UPDATE public.users SET role = 'broker' WHERE id = :B;
UPDATE public.users SET is_moderator = true WHERE id = :S;
SELECT set_config('request.jwt.claim.sub', '', false);
INSERT INTO private.app_settings VALUES ('features', '{"verification": true}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;

-- ---------------------------------------------------------------- DigiLocker / stand-in (server only)
SELECT public.record_identity_result(:O, 'stub', 'p1', 'Olga Owner', 'abc1234f', 'pan') AS r1 \gset
SELECT pg_temp.check('a PAN result is stored as kind pan, keeping nothing of a malformed number',
  (:'r1'::jsonb ->> 'status') = 'approved' AND (SELECT masked_id_last4 IS NULL FROM verifications WHERE user_id = :O AND kind = 'pan'));
SELECT public.record_identity_result(:B, 'stub', 'p2', 'Bina Broker', '234f', 'pan') AS r2 \gset
SELECT pg_temp.check('a PAN keeps its last 4 characters, in capitals', (SELECT masked_id_last4 = '234F' FROM verifications WHERE user_id = :B AND kind = 'pan'));
SELECT pg_temp.check('the PAN badge shows', public.is_verified(:B, 'pan') AND NOT public.is_verified(:B, 'identity'));
SELECT pg_temp.expect_error('an unknown kind is refused', format('SELECT public.record_identity_result(%L, %L, %L, %L, %L, %L)', :T, 'stub', 'x', 'Tina Tenant', '1234', 'ownership'), 'Unknown check');
SELECT pg_temp.check('the new signature stays closed to members and visitors',
  NOT has_function_privilege('authenticated', 'public.record_identity_result(uuid,text,text,text,text,text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.record_identity_result(uuid,text,text,text,text,text)', 'EXECUTE'));

-- ---------------------------------------------------------------- manual checks
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a tenant is not asked for a PAN', format('SELECT public.start_document_check(%L, %L)', 'pan', 'pan'), 'owners and brokers only');
SELECT pg_temp.expect_error('Aadhaar takes the masked Aadhaar only', format('SELECT public.start_document_check(%L, %L)', 'identity', 'pan'), 'masked Aadhaar');
SELECT public.start_document_check('identity', 'aadhaar') AS aid \gset
SELECT pg_temp.check('any member can start a manual Aadhaar check', (SELECT kind = 'identity' AND provider = 'manual' AND doc_type = 'aadhaar' AND status = 'pending' FROM verifications WHERE id = :'aid'));
RESET ROLE;

SELECT pg_temp.as_user(:S, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.expect_error('a manual Aadhaar check cannot be approved without a file', format('SELECT public.staff_decide_verification(%L, true)', :'aid'), 'no document');
RESET ROLE;
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT public.attach_verification_document(:'aid', :T || '/' || :'aid' || '/22222222-2222-2222-2222-222222222222.jpg');
RESET ROLE;
SELECT pg_temp.as_user(:S, 'aal2');
SET ROLE authenticated;
SELECT public.staff_decide_verification(:'aid', true);
RESET ROLE;
SELECT pg_temp.check('approved by staff: the Aadhaar badge shows', public.is_verified(:T, 'identity'));
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a verified Aadhaar is not checked again', format('SELECT public.start_document_check(%L, %L)', 'identity', 'aadhaar'), 'already verified');
RESET ROLE;

SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a verified PAN is not checked again', format('SELECT public.start_document_check(%L, %L)', 'pan', 'pan'), 'already verified');
SELECT public.start_document_check('identity', 'aadhaar') AS oid \gset
SELECT pg_temp.check('owners start a manual Aadhaar check too', (SELECT kind = 'identity' FROM verifications WHERE id = :'oid'));
RESET ROLE;
SELECT pg_temp.check('a PAN ending in a letter is a valid masked value', (SELECT count(*) = 0 FROM verifications WHERE masked_id_last4 !~ '^[0-9A-Z]{4}$'));

DELETE FROM private.app_settings WHERE key = 'features';
