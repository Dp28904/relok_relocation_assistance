-- Tests for migration 040: company accounts.
\set ON_ERROR_STOP 1
\set A '''99999999-0000-0000-0000-000000000401'''
\set H '''99999999-0000-0000-0000-000000000402'''
\set E '''99999999-0000-0000-0000-000000000403'''
\set X '''99999999-0000-0000-0000-000000000404'''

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
INSERT INTO private.app_settings VALUES ('features', '{"business": true}') ON CONFLICT (key) DO UPDATE SET value = excluded.value;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:A, 'a40@example.com', '{"full_name":"Anu Admin"}'), (:H, 'hr40@example.com', '{"full_name":"Hema HR"}'),
  (:E, 'emp40@example.com', '{"full_name":"Esha Employee"}'), (:X, 'x40@example.com', '{"full_name":"Xavi Other"}');
UPDATE public.users SET role = 'admin' WHERE id = :A;

-- ---------------------------------------------------------------- creating the company
SELECT pg_temp.as_user(:H);
SET ROLE authenticated;
SELECT pg_temp.expect_error('only Relok admins create company accounts', $q$SELECT public.admin_create_organization('Acme', NULL, NULL, 25000, 6, 'hr40@example.com', 'Hema')$q$, 'Admin access required');
RESET ROLE;
SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.expect_error('a malformed GSTIN is refused', $q$SELECT public.admin_create_organization('Acme', 'NOTAGSTIN', NULL, 25000, 6, 'hr40@example.com', 'Hema')$q$, 'gstin');
SELECT public.admin_create_organization('Acme Semiconductors', '24AAACA1234A1Z5', 'Sanand GIDC', 25000, 6, 'HR40@Example.com', 'Hema') AS created \gset
RESET ROLE;
SELECT (:'created'::jsonb ->> 'id') AS org \gset
SELECT (:'created'::jsonb ->> 'token') AS hr_token \gset
SELECT pg_temp.check('the company exists, and is audited', (SELECT count(*) = 1 FROM admin_audit WHERE action = 'organization_created' AND target_id = :'org'));
SELECT pg_temp.check('only the hash of the invite token is stored', (SELECT invite_token_hash <> :'hr_token' AND email = 'hr40@example.com' FROM org_members WHERE org_id = :'org'));

-- ---------------------------------------------------------------- accepting
SELECT pg_temp.as_user(:X);
SET ROLE authenticated;
SELECT pg_temp.check('the invite link shows the company name', (public.org_invite_preview(:'hr_token') ->> 'org') = 'Acme Semiconductors');
SELECT pg_temp.check('a wrong token shows nothing', public.org_invite_preview('nope') IS NULL);
SELECT pg_temp.expect_error('someone else cannot accept it', format('SELECT public.org_accept_invite(%L)', :'hr_token'), 'was sent to hr40@example.com');
SELECT pg_temp.expect_error('members cannot read the token hash', 'SELECT invite_token_hash FROM org_members', 'permission denied');
RESET ROLE;
SELECT pg_temp.as_user(:H);
SET ROLE authenticated;
SELECT public.org_accept_invite(:'hr_token');
SELECT pg_temp.check('the HR person accepts with the same email', (SELECT status = 'active' AND role = 'org_admin' FROM org_members WHERE email = 'hr40@example.com'));
SELECT pg_temp.expect_error('the same link cannot be used twice', format('SELECT public.org_accept_invite(%L)', :'hr_token'), 'not valid any more');
SELECT pg_temp.check('my_organizations lists the company', (SELECT count(*) = 1 FROM public.my_organizations()));

-- ---------------------------------------------------------------- HR invites an employee
SELECT public.org_invite_member(:'org', 'emp40@example.com', 'employee', 'Esha', NULL, current_date + 20) AS emp_token \gset
SELECT pg_temp.check('the company default budget applies', (SELECT budget_monthly = 25000 FROM org_members WHERE email = 'emp40@example.com'));
SELECT pg_temp.expect_error('the same person cannot be added twice once active', format('SELECT public.org_invite_member(%L, %L, %L)', :'org', 'hr40@example.com', 'hr'), 'already in the company');
RESET ROLE;
SELECT pg_temp.as_user(:X);
SET ROLE authenticated;
SELECT pg_temp.expect_error('someone outside the company cannot invite', format('SELECT public.org_invite_member(%L, %L, %L)', :'org', 'z@example.com', 'employee'), 'Only your company');
SELECT pg_temp.expect_error('or see the dashboard', format('SELECT public.org_dashboard(%L)', :'org'), 'Not found');
SELECT pg_temp.check('or read the company', (SELECT count(*) = 0 FROM organizations WHERE id = :'org'));
RESET ROLE;
SELECT pg_temp.as_user(:E);
SET ROLE authenticated;
SELECT public.org_accept_invite(:'emp_token');
SELECT pg_temp.check('the employee accepts and consents', (SELECT consented_at IS NOT NULL AND role = 'employee' FROM org_members WHERE email = 'emp40@example.com'));
SELECT pg_temp.expect_error('an employee cannot see the HR dashboard', format('SELECT public.org_dashboard(%L)', :'org'), 'Not found');
SELECT pg_temp.check('an employee sees only their own membership', (SELECT count(*) = 1 FROM org_members WHERE org_id = :'org'));
SELECT pg_temp.expect_error('an employee cannot invite others', format('SELECT public.org_invite_member(%L, %L, %L)', :'org', 'z@example.com', 'employee'), 'Only your company');
RESET ROLE;

-- ---------------------------------------------------------------- the dashboard
SELECT pg_temp.as_user(:H);
SET ROLE authenticated;
SELECT public.org_dashboard(:'org') AS dash \gset
SELECT pg_temp.check('HR sees both people', jsonb_array_length(:'dash'::jsonb -> 'members') = 2);
SELECT pg_temp.check('the employee''s progress is status only (visits, agreement stage, moved in)',
  (SELECT (m -> 'progress') ?& ARRAY['visits', 'agreement', 'moved_in'] AND NOT ((m -> 'progress') ? 'address')
     FROM jsonb_array_elements(:'dash'::jsonb -> 'members') m WHERE m ->> 'email' = 'emp40@example.com'));
SELECT public.org_update_member((SELECT id FROM org_members WHERE email = 'emp40@example.com'), 30000, current_date + 30);
SELECT pg_temp.check('HR changes the budget', (SELECT budget_monthly = 30000 FROM org_members WHERE email = 'emp40@example.com'));
SELECT pg_temp.expect_error('HR cannot remove their own HR account', format('SELECT public.org_remove_member(%L)', (SELECT id FROM org_members WHERE email = 'hr40@example.com')), 'Ask another HR');
SELECT public.org_remove_member((SELECT id FROM org_members WHERE email = 'emp40@example.com'));
RESET ROLE;
SELECT pg_temp.check('HR removes the employee', (SELECT status = 'removed' FROM org_members WHERE email = 'emp40@example.com'));
SELECT pg_temp.as_user(:E);
SET ROLE authenticated;
SELECT pg_temp.check('a removed employee no longer sees the company', (SELECT count(*) = 0 FROM organizations WHERE id = :'org'));
RESET ROLE;

-- Switch off.
DELETE FROM private.app_settings WHERE key = 'features';
SELECT pg_temp.as_user(:H);
SET ROLE authenticated;
SELECT pg_temp.expect_error('invites are refused while the switch is off', format('SELECT public.org_invite_member(%L, %L, %L)', :'org', 'z@example.com', 'employee'), 'not open yet');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
