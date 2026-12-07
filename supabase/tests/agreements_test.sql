-- Tests for migration 038: agreements from draft to signed.
\set ON_ERROR_STOP 1
\set O '''99999999-0000-0000-0000-000000000381'''
\set T '''99999999-0000-0000-0000-000000000382'''
\set X '''99999999-0000-0000-0000-000000000383'''
\set A '''99999999-0000-0000-0000-000000000384'''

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
    'title', title, 'description', 'x', 'monthly_rent', 12000, 'security_deposit', 24000, 'property_type', 'Apartment',
    'address', 'B-14 Deal Residency', 'locality', 'Sector 21', 'city', 'Gandhinagar', 'bedrooms', 1, 'bathrooms', 1, 'furnished', 'Full',
    'available_from', current_date::text, 'gender_preference', 'Any', 'food_preference', 'Both',
    'details', jsonb_build_object('postedBy', 'owner')))
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

DELETE FROM private.app_settings WHERE key IN ('features', 'billing', 'require_staff_mfa');
INSERT INTO private.app_settings VALUES ('features', '{"agreements": true, "visits": true, "billing_gateway": true}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:O, 'o38@example.com', '{"full_name":"Om Owner"}'), (:T, 't38@example.com', '{"full_name":"Tara Tenant"}'),
  (:X, 'x38@example.com', '{"full_name":"Xavi Stranger"}'), (:A, 'a38@example.com', '{"full_name":"Anu Admin"}');
UPDATE public.users SET role = 'owner' WHERE id = :O;
UPDATE public.users SET role = 'admin' WHERE id = :A;

SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.mk('Deal flat') AS pid \gset
RESET ROLE;

-- ---------------------------------------------------------------- starting
SELECT pg_temp.as_user(:X);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a stranger with no visit or chat cannot start one', format('SELECT public.start_agreement(%L)', :'pid'), 'after a visit or a chat');
RESET ROLE;
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT public.start_conversation(listing_id => :'pid');
SELECT public.start_agreement(:'pid') AS aid \gset
SELECT pg_temp.check('a draft agreement does not open the address', (SELECT count(*) = 0 FROM public.listing_location(:'pid')));
SELECT pg_temp.check('after a chat, the tenant starts an agreement filled in from the listing',
  (SELECT status = 'draft' AND (terms ->> 'rent')::int = 12000 AND (terms ->> 'deposit')::int = 24000 AND (terms ->> 'months')::int = 11 FROM agreements WHERE id = :'aid'));
SELECT pg_temp.expect_error('only one open agreement per place and tenant', format('SELECT public.start_agreement(%L)', :'pid'), 'already an open agreement');
SELECT pg_temp.expect_error('members cannot write agreements directly', format('UPDATE agreements SET status = %L WHERE id = %L', 'signed', :'aid'), 'permission denied');
RESET ROLE;
SELECT pg_temp.as_user(:X);
SET ROLE authenticated;
SELECT pg_temp.check('a stranger cannot see it', (SELECT count(*) = 0 FROM agreements WHERE id = :'aid'));
SELECT pg_temp.expect_error('or change it', format('SELECT public.update_agreement_terms(%L, %L)', :'aid', '{}'), 'not found');
RESET ROLE;

-- ---------------------------------------------------------------- terms
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.expect_error('more than 11 months is refused (needs registration)',
  format('SELECT public.update_agreement_terms(%L, (SELECT terms FROM agreements WHERE id = %L) || %L)', :'aid', :'aid', '{"months": 12}'), 'sub-registrar');
SELECT pg_temp.expect_error('an unknown term is refused',
  format('SELECT public.update_agreement_terms(%L, (SELECT terms FROM agreements WHERE id = %L) || %L)', :'aid', :'aid', '{"free_rent": true}'), 'Unknown term');
SELECT public.update_agreement_terms(:'aid', (SELECT terms FROM agreements WHERE id = :'aid') || '{"tenant_address": "12 Tenant Street, Surat", "owner_address": "7 Owner Road, Gandhinagar"}') AS h1 \gset
SELECT pg_temp.expect_error('accepting an old version is refused', format('SELECT public.accept_agreement_terms(%L, %L)', :'aid', 'oldhash'), 'terms changed');
SELECT public.accept_agreement_terms(:'aid', :'h1');
SELECT pg_temp.check('the tenant accepts; still a draft until the owner does', (SELECT status = 'draft' FROM agreements WHERE id = :'aid'));
RESET ROLE;
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT public.update_agreement_terms(:'aid', (SELECT terms FROM agreements WHERE id = :'aid') || '{"rent": 13000}') AS h2 \gset
RESET ROLE;
SELECT pg_temp.check('the owner changes the rent: the tenant''s acceptance is cleared',
  (SELECT accepted_hash IS NULL FROM agreement_parties WHERE agreement_id = :'aid' AND role = 'tenant'));
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT public.accept_agreement_terms(:'aid', :'h2');
RESET ROLE;
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT public.accept_agreement_terms(:'aid', :'h2') AS st \gset
SELECT pg_temp.check('both accept the same version: the terms lock', :'st' = 'terms_locked');
SELECT pg_temp.expect_error('locked terms cannot be edited', format('SELECT public.update_agreement_terms(%L, (SELECT terms FROM agreements WHERE id = %L) || %L)', :'aid', :'aid', '{"rent": 1000}'), 'locked');
SELECT pg_temp.expect_error('members cannot send it for signing themselves', format('SELECT public.esign_mark_sent(%L, %L, %L)', :'aid', 'stub', 'doc'), 'permission denied');

-- ---------------------------------------------------------------- fee
SELECT (public.create_agreement_order(:'aid', false) ->> 'id') AS ot \gset
SELECT pg_temp.check('the tenant''s share is Rs 249', (SELECT amount_paise = 24900 FROM orders WHERE id = :'ot'));
RESET ROLE;
SELECT pg_temp.as_user(:X);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a stranger cannot pay for it', format('SELECT public.create_agreement_order(%L, true)', :'aid'), 'not found');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.attach_provider_order(:'ot', 'order_AGR_T');
SELECT public.mark_order_paid('order_AGR_T', 'pay_AGR_T', 24900, 'evt_AGR_T', 'payment.captured', 'h');
SELECT pg_temp.check('one share paid: not ready yet', (SELECT status = 'terms_locked' FROM agreements WHERE id = :'aid'));
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT (public.create_agreement_order(:'aid', false) ->> 'id') AS oo \gset
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.attach_provider_order(:'oo', 'order_AGR_O');
SELECT public.mark_order_paid('order_AGR_O', 'pay_AGR_O', 24900, 'evt_AGR_O', 'payment.captured', 'h');
SELECT pg_temp.check('both shares paid: ready for signing', (SELECT status = 'ready' FROM agreements WHERE id = :'aid'));
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.check('once ready to sign, the tenant can read the premises address for the agreement',
  (SELECT address = 'B-14 Deal Residency' FROM public.listing_location(:'pid')));
RESET ROLE;
SELECT pg_temp.check('logged as an agreement reveal', (SELECT count(*) = 1 FROM address_reveals WHERE property_id = :'pid' AND viewer_id = :T AND reason = 'agreement'));

-- ---------------------------------------------------------------- signing (service key)
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.check('before signing, phone numbers are still hidden in their chat',
  (SELECT bool_and(contact_unlocked_at IS NULL) FROM conversations WHERE property_id = :'pid'));
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
SELECT public.esign_mark_sent(:'aid', 'stub', 'doc_AGR1');
SELECT pg_temp.check('sent for signing', (SELECT status = 'signing' FROM agreements WHERE id = :'aid'));
SELECT pg_temp.check('an unknown document is ignored', public.esign_record_signature('doc_NOPE', 'owner', 'x') ->> 'outcome' = 'unknown_document');
SELECT pg_temp.check('the owner signs', public.esign_record_signature('doc_AGR1', 'owner', 'sig_o') ->> 'outcome' = 'signed');
SELECT pg_temp.check('the same signature again changes nothing', public.esign_record_signature('doc_AGR1', 'owner', 'sig_o') ->> 'outcome' = 'signed');
SELECT pg_temp.check('the tenant signs: completed', public.esign_record_signature('doc_AGR1', 'tenant', 'sig_t') ->> 'outcome' = 'completed');
SELECT pg_temp.check('the agreement is signed', (SELECT status = 'signed' AND signed_at IS NOT NULL FROM agreements WHERE id = :'aid'));
SELECT pg_temp.check('and contact details now show in their chat', (SELECT bool_and(contact_unlocked_at IS NOT NULL) FROM conversations WHERE property_id = :'pid'));
SELECT pg_temp.check('every step is in the history', (SELECT count(*) >= 10 FROM agreement_events WHERE agreement_id = :'aid'));
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a signed agreement cannot be cancelled by a party', format('SELECT public.cancel_agreement(%L)', :'aid'), 'cannot be cancelled');
RESET ROLE;

-- ---------------------------------------------------------------- admin waiver
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.mk('Deal flat 2') AS pid2 \gset
RESET ROLE;
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT public.start_conversation(listing_id => :'pid2');
RESET ROLE;
SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT public.start_agreement(:'pid2', :T) AS aid2 \gset
SELECT public.update_agreement_terms(:'aid2', (SELECT terms FROM agreements WHERE id = :'aid2') || '{"tenant_address": "x", "owner_address": "y"}') AS h3 \gset
SELECT public.accept_agreement_terms(:'aid2', :'h3');
RESET ROLE;
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT public.accept_agreement_terms(:'aid2', :'h3');
RESET ROLE;
SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT public.admin_waive_agreement_fee(:'aid2', 'Paid by UPI, UTR 123456789012');
RESET ROLE;
SELECT pg_temp.check('an admin waiver makes it ready', (SELECT status = 'ready' AND fee_waived_by = :A FROM agreements WHERE id = :'aid2'));
SELECT pg_temp.check('and it is audited', (SELECT count(*) = 1 FROM admin_audit WHERE action = 'agreement_fee_waived' AND target_id = :'aid2'));
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT public.cancel_agreement(:'aid2', 'Changed my mind');
SELECT pg_temp.check('a ready agreement can still be cancelled before signing', (SELECT status = 'cancelled' FROM agreements WHERE id = :'aid2'));
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', '', false);
DELETE FROM private.app_settings WHERE key = 'features';
