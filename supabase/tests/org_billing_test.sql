-- Tests for migration 043: company charges and monthly invoices.
\set ON_ERROR_STOP 1
\set A '''99999999-0000-0000-0000-000000000431'''
\set S '''99999999-0000-0000-0000-000000000432'''
\set H '''99999999-0000-0000-0000-000000000433'''
\set X '''99999999-0000-0000-0000-000000000434'''
\set ORG '''99999999-0000-0000-0000-0000000004b1'''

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
  (:A, 'a43@example.com', '{"full_name":"Anu Admin"}'), (:S, 's43@example.com', '{"full_name":"Sana Mod"}'),
  (:H, 'h43@example.com', '{"full_name":"Hema HR"}'), (:X, 'x43@example.com', '{"full_name":"Xavi"}');
UPDATE public.users SET role = 'admin' WHERE id = :A;
UPDATE public.users SET is_moderator = true WHERE id = :S;
SELECT set_config('request.jwt.claim.sub', '', false);
INSERT INTO organizations (id, name, gstin) VALUES (:ORG, 'Bill Co', '27AAACB1234B1Z5');
INSERT INTO org_members (org_id, email, user_id, role, status, consented_at, joined_at) VALUES (:ORG, 'h43@example.com', :H, 'hr', 'active', now(), now());

SELECT pg_temp.as_user(:H);
SET ROLE authenticated;
SELECT pg_temp.expect_error('HR cannot add charges', format('SELECT public.staff_add_org_charge(%L, %L, 100)', :ORG, 'x'), 'Staff access required');
RESET ROLE;
SELECT pg_temp.as_user(:S, 'aal2');
SET ROLE authenticated;
SELECT public.staff_add_org_charge(:ORG, 'Relocation package: Esha', 5900000, 1800, NULL, current_date - 3);
SELECT public.staff_add_org_charge(:ORG, 'Movers (at cost)', 650000, 0, NULL, current_date - 2);
SELECT public.staff_add_org_charge(:ORG, 'Next month item', 100000, 1800, NULL, current_date + 40) AS later \gset
SELECT pg_temp.expect_error('a moderator cannot issue tax invoices', format('SELECT public.admin_issue_org_invoice(%L, current_date)', :ORG), 'Admin access required');
RESET ROLE;

SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT public.admin_issue_org_invoice(:ORG, current_date) AS inv \gset
RESET ROLE;
SELECT pg_temp.check('the invoice covers charges up to the date: Rs 59,000 + Rs 6,500 = Rs 65,500',
  (SELECT total_paise = 6550000 AND gst_paise = 900000 AND subtotal_paise = 5650000 AND invoice_no ~ '^RLK/' FROM org_invoices WHERE id = :'inv'));
SELECT pg_temp.check('the later charge waits for the next invoice', (SELECT invoice_id IS NULL FROM org_charges WHERE id = :'later'));
SELECT pg_temp.check('due in 15 days', (SELECT due_date = current_date + 15 FROM org_invoices WHERE id = :'inv'));

SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.expect_error('nothing left to invoice', format('SELECT public.admin_issue_org_invoice(%L, current_date)', :ORG), 'nothing to invoice');
SELECT pg_temp.expect_error('an invoiced charge cannot be removed', format('SELECT public.staff_remove_org_charge((SELECT id FROM org_charges WHERE invoice_id = %L LIMIT 1))', :'inv'), 'not on an invoice');
SELECT pg_temp.expect_error('marking paid needs the bank reference', format('SELECT public.admin_set_org_invoice(%L, %L)', :'inv', 'paid'), 'bank transfer reference');
RESET ROLE;

SELECT pg_temp.as_user(:H);
SET ROLE authenticated;
SELECT pg_temp.check('HR sees the invoice and its charges', (SELECT count(*) = 1 FROM org_invoices) AND (SELECT count(*) = 3 FROM org_charges));
SELECT pg_temp.expect_error('HR cannot mark it paid', format('SELECT public.admin_set_org_invoice(%L, %L, %L)', :'inv', 'paid', 'x'), 'Admin access required');
RESET ROLE;
SELECT pg_temp.as_user(:X);
SET ROLE authenticated;
SELECT pg_temp.check('outsiders see nothing', (SELECT count(*) = 0 FROM org_invoices) AND (SELECT count(*) = 0 FROM org_charges));
RESET ROLE;

SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT public.admin_set_org_invoice(:'inv', 'void');
RESET ROLE;
SELECT pg_temp.check('voiding frees the charges for the next invoice', (SELECT count(*) = 3 FROM org_charges WHERE org_id = :ORG AND invoice_id IS NULL));
SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT public.admin_issue_org_invoice(:ORG, current_date) AS inv2 \gset
SELECT public.admin_set_org_invoice(:'inv2', 'paid', 'NEFT UTIB000123');
RESET ROLE;
SELECT pg_temp.check('a new invoice is issued and paid with its reference', (SELECT status = 'paid' AND payment_ref = 'NEFT UTIB000123' FROM org_invoices WHERE id = :'inv2'));
SELECT pg_temp.check('every step is audited', (SELECT count(*) = 4 FROM admin_audit WHERE target_id = :ORG AND action LIKE 'org_invoice_%'));
SELECT set_config('request.jwt.claim.sub', '', false);
