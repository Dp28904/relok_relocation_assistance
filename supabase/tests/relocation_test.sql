-- Tests for migration 031: relocation leads are written by the server only and read by staff only.
\set ON_ERROR_STOP 1
\set T '''99999999-0000-0000-0000-000000000311'''
\set M '''99999999-0000-0000-0000-000000000312'''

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
  (:T, 't31@example.com', '{"full_name":"Tara Tenant"}'),
  (:M, 'm31@example.com', '{"full_name":"Mira Moderator"}');
UPDATE public.users SET is_moderator = true WHERE id = :M;
SELECT set_config('request.jwt.claim.sub', '', false);

-- The server action inserts with the service role.
INSERT INTO relocation_requests (requester_kind, contact_name, email, phone, company, workplace, people, services)
VALUES ('hr', 'Asha HR', 'asha@example.com', '+919876543210', 'Example Semis', 'Sanand', 12, ARRAY['house_search','interpreter']);
SELECT id AS lead FROM relocation_requests WHERE email = 'asha@example.com' \gset
SELECT pg_temp.check('a new lead starts as new', (SELECT status = 'new' FROM relocation_requests WHERE id = :'lead'));

SELECT pg_temp.expect_error('an unknown service is refused',
  $q$INSERT INTO relocation_requests (requester_kind, contact_name, email, phone, workplace, services) VALUES ('employee','Bo','b@example.com','9876543210','GIFT City', ARRAY['wizardry'])$q$, 'services');
SELECT pg_temp.expect_error('a malformed email is refused',
  $q$INSERT INTO relocation_requests (requester_kind, contact_name, email, phone, workplace) VALUES ('employee','Bo','not-an-email','9876543210','GIFT City')$q$, 'email');

SET ROLE anon;
SELECT pg_temp.expect_error('signed out: cannot read leads', 'SELECT * FROM relocation_requests', 'permission denied');
SELECT pg_temp.expect_error('signed out: cannot insert directly',
  $q$INSERT INTO relocation_requests (requester_kind, contact_name, email, phone, workplace) VALUES ('employee','Bo','b@example.com','9876543210','GIFT City')$q$, 'permission denied');
RESET ROLE;

SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.check('a member sees no leads', (SELECT count(*) = 0 FROM relocation_requests));
SELECT pg_temp.expect_error('a member cannot insert directly',
  $q$INSERT INTO relocation_requests (requester_kind, contact_name, email, phone, workplace) VALUES ('employee','Bo','b@example.com','9876543210','GIFT City')$q$, 'permission denied');
UPDATE relocation_requests SET status = 'won' WHERE id = :'lead';
RESET ROLE;
SELECT pg_temp.check('a member cannot change a lead', (SELECT status = 'new' FROM relocation_requests WHERE id = :'lead'));

SELECT pg_temp.as_user(:M, 'aal1');
SET ROLE authenticated;
SELECT pg_temp.check('staff without two-step verification see nothing', (SELECT count(*) = 0 FROM relocation_requests));
RESET ROLE;

SELECT pg_temp.as_user(:M, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.check('staff see the lead with contact details', (SELECT phone = '+919876543210' FROM relocation_requests WHERE id = :'lead'));
UPDATE relocation_requests SET status = 'contacted', staff_note = 'Called, wants 12 flats near Sanand by March' WHERE id = :'lead';
SELECT pg_temp.check('staff can move it along and add a note',
  (SELECT status = 'contacted' AND staff_note LIKE 'Called%' AND updated_at >= created_at FROM relocation_requests WHERE id = :'lead'));
SELECT pg_temp.expect_error('staff cannot rewrite what the visitor sent', format('UPDATE relocation_requests SET phone = %L WHERE id = %L', '9000000000', :'lead'), 'permission denied');
SELECT pg_temp.expect_error('a lead cannot be assigned to a non-staff member', format('UPDATE relocation_requests SET assigned_to = %L WHERE id = %L', :T, :'lead'), 'staff');
UPDATE relocation_requests SET assigned_to = :M WHERE id = :'lead';
SELECT pg_temp.check('a lead can be assigned to staff', (SELECT assigned_to = :M FROM relocation_requests WHERE id = :'lead'));
SELECT pg_temp.expect_error('staff cannot run the purge job', 'SELECT public.purge_old_relocation_requests()', 'permission denied');
RESET ROLE;

-- Retention.
SELECT set_config('request.jwt.claim.sub', '', false);
INSERT INTO relocation_requests (requester_kind, contact_name, email, phone, workplace, status)
VALUES ('employee', 'Old Lead', 'old@example.com', '9876500000', 'GIFT City', 'lost'),
       ('employee', 'Old Win', 'win@example.com', '9876500001', 'GIFT City', 'won');
ALTER TABLE relocation_requests DISABLE TRIGGER relocation_requests_touch;
UPDATE relocation_requests SET updated_at = now() - interval '19 months' WHERE email IN ('old@example.com', 'win@example.com');
ALTER TABLE relocation_requests ENABLE TRIGGER relocation_requests_touch;
SELECT pg_temp.check('the purge removes old leads', public.purge_old_relocation_requests() = 1);
SELECT pg_temp.check('but keeps won leads and recent ones',
  (SELECT count(*) = 2 FROM relocation_requests WHERE email IN ('win@example.com', 'asha@example.com')));
