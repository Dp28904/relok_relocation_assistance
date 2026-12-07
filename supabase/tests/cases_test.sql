-- Tests for migration 041: relocation cases.
\set ON_ERROR_STOP 1
\set S '''99999999-0000-0000-0000-000000000411'''
\set H '''99999999-0000-0000-0000-000000000412'''
\set E '''99999999-0000-0000-0000-000000000413'''
\set X '''99999999-0000-0000-0000-000000000414'''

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
  (:S, 's41@example.com', '{"full_name":"Sana Staff"}'), (:H, 'h41@example.com', '{"full_name":"Hema HR"}'),
  (:E, 'e41@example.com', '{"full_name":"Esha Employee"}'), (:X, 'x41@example.com', '{"full_name":"Xavi"}');
UPDATE public.users SET is_moderator = true WHERE id = :S;
SELECT set_config('request.jwt.claim.sub', '', false);
INSERT INTO organizations (id, name) VALUES ('99999999-0000-0000-0000-0000000004a1', 'Case Co');
INSERT INTO org_members (org_id, email, user_id, role, status, consented_at, joined_at, budget_monthly, arrival_date) VALUES
  ('99999999-0000-0000-0000-0000000004a1', 'h41@example.com', :H, 'hr', 'active', now(), now(), NULL, NULL),
  ('99999999-0000-0000-0000-0000000004a1', 'e41@example.com', :E, 'employee', 'active', now(), now(), 30000, current_date + 20);
SELECT id AS mem FROM org_members WHERE email = 'e41@example.com' \gset
INSERT INTO relocation_requests (requester_kind, contact_name, email, phone, workplace, services, user_id)
VALUES ('employee', 'Esha', 'e41@example.com', '9876543210', 'GIFT City', ARRAY['temporary_stay', 'airport_pickup', 'foreign_paperwork'], :E)
RETURNING id AS lead \gset

-- ---------------------------------------------------------------- opening
SELECT pg_temp.as_user(:H);
SET ROLE authenticated;
SELECT pg_temp.expect_error('HR cannot open cases (Relok staff do)', format('SELECT public.staff_open_case(%L, %L, %L)', 'x', :'lead', :'mem'), 'Staff access required');
RESET ROLE;
SELECT pg_temp.as_user(:S, 'aal2');
SET ROLE authenticated;
SELECT public.staff_open_case('Esha: move to GIFT City', :'lead', :'mem') AS cid \gset
RESET ROLE;
SELECT pg_temp.check('the case links the company, the employee and the lead, with the staff member as coordinator',
  (SELECT org_id IS NOT NULL AND employee_id = :E AND lead_id = :'lead' AND coordinator_id = :S AND budget_monthly = 30000 FROM relocation_cases WHERE id = :'cid'));
SELECT pg_temp.check('the checklist has the basics plus the services asked for (7 tasks)', (SELECT count(*) = 7 FROM case_tasks WHERE case_id = :'cid'));
SELECT pg_temp.check('tasks have due dates from the arrival date', (SELECT bool_and(due_date IS NOT NULL) FROM case_tasks WHERE case_id = :'cid'));
SELECT pg_temp.check('the lead is marked won', (SELECT status = 'won' FROM relocation_requests WHERE id = :'lead'));

-- ---------------------------------------------------------------- who sees it
SELECT pg_temp.as_user(:E);
SET ROLE authenticated;
SELECT pg_temp.check('the employee sees the case and its tasks', (SELECT count(*) = 1 FROM relocation_cases) AND (SELECT count(*) = 7 FROM case_tasks WHERE case_id = :'cid'));
SELECT pg_temp.check('my_cases says they are the employee', (SELECT my_role = 'employee' AND tasks_total = 7 FROM public.my_cases() WHERE id = :'cid'));
SELECT pg_temp.expect_error('the employee cannot tick off Relok''s tasks',
  format('SELECT public.update_case_task((SELECT id FROM case_tasks WHERE case_id = %L AND kind = %L), %L)', :'cid', 'house_search', 'done'), 'Relok updates this one');
SELECT public.update_case_task((SELECT id FROM case_tasks WHERE case_id = :'cid' AND kind = 'visits'), 'doing', 'Two visits on Saturday');
SELECT pg_temp.check('but can update their own task', (SELECT status = 'doing' AND notes = 'Two visits on Saturday' FROM case_tasks WHERE case_id = :'cid' AND kind = 'visits'));
SELECT public.add_case_comment(:'cid', 'I land at 7 am on the 20th');
SELECT pg_temp.expect_error('and cannot change the stage', format('SELECT public.set_case_stage(%L, %L)', :'cid', 'closed'), 'Staff access required');
RESET ROLE;
SELECT pg_temp.as_user(:H);
SET ROLE authenticated;
SELECT pg_temp.check('HR of the company sees the case and the comment', (SELECT my_role = 'hr' FROM public.my_cases() WHERE id = :'cid')
  AND (SELECT count(*) = 2 FROM case_comments WHERE case_id = :'cid'));
RESET ROLE;
SELECT pg_temp.as_user(:X);
SET ROLE authenticated;
SELECT pg_temp.check('an outsider sees nothing', (SELECT count(*) = 0 FROM relocation_cases) AND (SELECT count(*) = 0 FROM case_tasks) AND (SELECT count(*) = 0 FROM public.my_cases()));
SELECT pg_temp.expect_error('and cannot comment', format('SELECT public.add_case_comment(%L, %L)', :'cid', 'hi'), 'Case not found');
SELECT pg_temp.expect_error('members cannot write tasks directly', format('UPDATE case_tasks SET status = %L', 'done'), 'permission denied');
RESET ROLE;

-- ---------------------------------------------------------------- coordinator
SELECT pg_temp.as_user(:S, 'aal2');
SET ROLE authenticated;
SELECT public.update_case_task((SELECT id FROM case_tasks WHERE case_id = :'cid' AND kind = 'house_search'), 'done', '3 homes shortlisted');
SELECT public.add_case_task(:'cid', 'Collect office ID card', 'employee', current_date + 25);
SELECT pg_temp.expect_error('a coordinator must be staff', format('SELECT public.set_case_stage(%L, %L, %L)', :'cid', 'searching', :E), 'must be Relok staff');
SELECT public.set_case_stage(:'cid', 'searching');
RESET ROLE;
SELECT pg_temp.check('the coordinator moves things on', (SELECT stage = 'searching' FROM relocation_cases WHERE id = :'cid')
  AND (SELECT status = 'done' AND done_at IS NOT NULL FROM case_tasks WHERE case_id = :'cid' AND kind = 'house_search')
  AND (SELECT count(*) = 8 FROM case_tasks WHERE case_id = :'cid'));

-- Removed from the company: HR no longer sees the case; the employee still does.
UPDATE org_members SET status = 'removed' WHERE email = 'h41@example.com';
SELECT pg_temp.as_user(:H);
SET ROLE authenticated;
SELECT pg_temp.check('HR removed from the company loses access', (SELECT count(*) = 0 FROM relocation_cases));
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', false);
