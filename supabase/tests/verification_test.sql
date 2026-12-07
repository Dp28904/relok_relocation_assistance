-- Tests for migration 045: identity, ownership and broker checks.
\set ON_ERROR_STOP 1
\set O '''99999999-0000-0000-0000-000000000451'''
\set T '''99999999-0000-0000-0000-000000000452'''
\set S '''99999999-0000-0000-0000-000000000453'''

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

DELETE FROM private.app_settings WHERE key IN ('features', 'require_staff_mfa', 'billing');
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:O, 'o45@example.com', '{"full_name":"Om Prakash Owner"}'), (:T, 't45@example.com', '{"full_name":"Tara Tenant"}'), (:S, 's45@example.com', '{"full_name":"Sana Staff"}');
UPDATE public.users SET role = 'owner' WHERE id = :O;
UPDATE public.users SET is_moderator = true WHERE id = :S;
SELECT set_config('request.jwt.claim.sub', '', false);
INSERT INTO properties (owner_id, title, description, monthly_rent, security_deposit, property_type, address, locality, city, bedrooms, bathrooms, furnished, available_from, gender_preference, food_preference)
VALUES (:O, 'Verify flat', 'x', 10000, 10000, 'Apartment', 'A-1', 'Sector 21', 'Gandhinagar', 1, 1, 'Full', current_date, 'Any', 'Both');
SELECT id AS pid FROM properties WHERE title = 'Verify flat' \gset

-- ---------------------------------------------------------------- identity (service key, after the provider)
SELECT public.record_identity_result(:T, 'stub', 'ref1', 'TARA  TENANT', '1234') AS r1 \gset
SELECT pg_temp.check('a matching name is approved automatically, keeping only the last 4 digits',
  (:'r1'::jsonb ->> 'status') = 'approved' AND (SELECT masked_id_last4 = '1234' AND name_match FROM verifications WHERE user_id = :T AND kind = 'identity'));
SELECT pg_temp.check('the identity badge shows', public.is_verified(:T, 'identity'));
SELECT public.record_identity_result(:O, 'stub', 'ref2', 'Someone Else', '9999') AS r2 \gset
SELECT pg_temp.check('a different name waits for staff', (:'r2'::jsonb ->> 'status') = 'pending' AND NOT public.is_verified(:O, 'identity'));
SELECT pg_temp.expect_error('a provider result with a full Aadhaar number keeps nothing but 4 digits',
  format('SELECT 1/(SELECT count(*) FROM verifications WHERE masked_id_last4 !~ %L)::int', '^[0-9]{4}$'), 'division by zero');
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.expect_error('members cannot record their own identity result', format('SELECT public.record_identity_result(%L, %L, %L, %L, %L)', :T, 'stub', 'x', 'x', '0000'), 'permission denied');
SELECT pg_temp.expect_error('or write verifications', format('UPDATE verifications SET status = %L', 'approved'), 'permission denied');
RESET ROLE;

-- ---------------------------------------------------------------- ownership
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.expect_error('checks refused while the switch is off', format('SELECT public.start_document_check(%L, %L, %L)', 'ownership', 'property_tax', :'pid'), 'not open yet');
RESET ROLE;
INSERT INTO private.app_settings VALUES ('features', '{"verification": true}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.expect_error('only the listing owner can claim ownership', format('SELECT public.start_document_check(%L, %L, %L)', 'ownership', 'property_tax', :'pid'), 'Listing not found');
RESET ROLE;
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT public.start_document_check('ownership', 'property_tax', :'pid') AS vid \gset
SELECT pg_temp.check('a second start reuses the open check', public.start_document_check('ownership', 'electricity_bill', :'pid') = :'vid'::uuid);
SELECT pg_temp.check('the owner may upload into their own folder for this check', public.verification_folder_ok(:O || '/' || :'vid' || '/x.pdf'));
SELECT pg_temp.check('but not into someone else''s', NOT public.verification_folder_ok(:T || '/' || :'vid' || '/x.pdf'));
SELECT pg_temp.expect_error('a file outside the check folder is refused', format('SELECT public.attach_verification_document(%L, %L)', :'vid', 'elsewhere/file.pdf'), 'Invalid file');
SELECT public.attach_verification_document(:'vid', :O || '/' || :'vid' || '/11111111-1111-1111-1111-111111111111.pdf');
SELECT pg_temp.check('the owner sees their check', (SELECT count(*) = 1 FROM verifications WHERE kind = 'ownership'));
SELECT pg_temp.expect_error('the owner cannot open the staff queue', 'SELECT * FROM public.staff_verification_queue()', 'Staff access required');
RESET ROLE;
SELECT pg_temp.check('not verified yet', NOT public.listing_owner_verified(:'pid'));

SELECT pg_temp.as_user(:S, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.check('staff see it in the queue with its file', (SELECT jsonb_array_length(documents) = 1 FROM public.staff_verification_queue() WHERE id = :'vid'));
SELECT public.staff_open_verification_document((SELECT id FROM verification_documents WHERE verification_id = :'vid'));
SELECT pg_temp.expect_error('rejecting needs a reason', format('SELECT public.staff_decide_verification(%L, false)', :'vid'), 'Say why');
SELECT public.staff_decide_verification(:'vid', true);
RESET ROLE;
SELECT pg_temp.check('opening the document was logged', (SELECT count(*) = 1 FROM verification_events WHERE verification_id = :'vid' AND event = 'document_opened' AND actor_id = :S));
SELECT pg_temp.check('approved: the listing shows "Owner verified"', public.listing_owner_verified(:'pid'));
SELECT pg_temp.check('the document is scheduled for deletion in 90 days', (SELECT delete_after BETWEEN now() + interval '89 days' AND now() + interval '91 days' FROM verification_documents WHERE verification_id = :'vid'));

-- Staff cannot approve their own check.
INSERT INTO verifications (user_id, kind, provider, doc_type) VALUES (:S, 'broker', 'manual', 'pan') RETURNING id AS own \gset
SELECT pg_temp.as_user(:S, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.expect_error('staff cannot decide their own check', format('SELECT public.staff_decide_verification(%L, true)', :'own'), 'your own check');
RESET ROLE;

-- Purge.
UPDATE verification_documents SET delete_after = now() - interval '1 minute' WHERE verification_id = :'vid';
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.purge_verification_documents() AS purged \gset
SELECT pg_temp.check('the daily job returns the files to delete and marks them deleted', :'purged' LIKE '%' || :'vid' || '%'
  AND (SELECT deleted_at IS NOT NULL FROM verification_documents WHERE verification_id = :'vid'));
SELECT pg_temp.check('the decision is kept after the file is gone', public.listing_owner_verified(:'pid'));
DELETE FROM private.app_settings WHERE key = 'features';
