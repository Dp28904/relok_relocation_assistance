-- Tests for migration 028: broker role and feature switches.
\set ON_ERROR_STOP 1
\set T '''99999999-0000-0000-0000-000000000281'''
\set O '''99999999-0000-0000-0000-000000000282'''
\set A '''99999999-0000-0000-0000-000000000283'''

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

DELETE FROM private.app_settings WHERE key IN ('features', 'require_staff_mfa');   -- production defaults
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:T, 't28@example.com', '{"full_name":"Tara Tenant"}'),
  (:O, 'o28@example.com', '{"full_name":"Om Owner"}'),
  (:A, 'a28@example.com', '{"full_name":"Asha Admin"}');
UPDATE public.users SET role = 'owner' WHERE id = :O;
UPDATE public.users SET role = 'admin' WHERE id = :A;

-- ---------------------------------------------------------------- switches
SELECT pg_temp.check('a switch that was never set is off', NOT public.feature_on('brokers'));
SELECT pg_temp.check('an unknown switch is off', NOT public.feature_on('wizard'));
SELECT pg_temp.check('no switches on by default', cardinality(public.enabled_features()) = 0);

SET ROLE anon;
SELECT pg_temp.check('anyone can read whether a switch is on', NOT public.feature_on('brokers'));
SELECT pg_temp.expect_error('signed out: cannot change a switch', $q$SELECT public.set_feature('brokers', true)$q$, 'permission denied');
RESET ROLE;

SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a member cannot change a switch', $q$SELECT public.set_feature('brokers', true)$q$, 'Only admins');
SELECT pg_temp.expect_error('a member cannot read the settings table', $q$SELECT * FROM private.app_settings$q$, 'permission denied');
RESET ROLE;

SELECT pg_temp.as_user(:A, 'aal1');
SET ROLE authenticated;
SELECT pg_temp.expect_error('an admin without two-step verification cannot change a switch', $q$SELECT public.set_feature('brokers', true)$q$, 'Only admins');
RESET ROLE;

SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.expect_error('an unknown switch name is refused', $q$SELECT public.set_feature('wizard', true)$q$, 'Unknown feature');
-- ---------------------------------------------------------------- broker: switched off
RESET ROLE;
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.expect_error('become a broker: refused while the brokers switch is off', $q$SELECT public.become_broker()$q$, 'not open yet');
RESET ROLE;

SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT public.set_feature('brokers', true);
RESET ROLE;
SELECT pg_temp.check('admin: switch is now on', public.feature_on('brokers') AND public.enabled_features() = ARRAY['brokers']);
SELECT pg_temp.check('admin: the change is in the audit log',
  EXISTS (SELECT 1 FROM public.admin_audit WHERE action = 'feature_switched' AND target_type = 'feature' AND note = 'brokers on' AND admin_id = :A));

-- ---------------------------------------------------------------- broker: switched on
SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT public.become_broker();
SELECT public.become_broker();   -- calling again is harmless
RESET ROLE;
SELECT pg_temp.check('a tenant can become a broker', (SELECT role::text = 'broker' FROM public.users WHERE id = :T));

SELECT pg_temp.as_user(:T);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a broker cannot switch to tenant', $q$SELECT public.set_account_type('tenant')$q$, 'cannot switch');
SELECT pg_temp.expect_error('a broker cannot switch to owner', $q$SELECT public.set_account_type('owner')$q$, 'cannot switch');
SELECT pg_temp.expect_error('a broker cannot edit their role directly',
  format('UPDATE public.users SET role = %L WHERE id = %L', 'tenant', :T));
RESET ROLE;
SELECT pg_temp.check('the broker is still a broker', (SELECT role::text = 'broker' FROM public.users WHERE id = :T));

SELECT pg_temp.as_user(:O);
SET ROLE authenticated;
SELECT pg_temp.expect_error('set_account_type never makes a broker', $q$SELECT public.set_account_type('broker')$q$, 'Choose tenant or owner');
SELECT pg_temp.expect_error('an owner cannot make themselves a broker by editing the row',
  format('UPDATE public.users SET role = %L WHERE id = %L', 'broker', :O));
SELECT public.become_broker();
RESET ROLE;
SELECT pg_temp.check('an owner can become a broker through become_broker()', (SELECT role::text = 'broker' FROM public.users WHERE id = :O));

SELECT pg_temp.as_user(:A, 'aal2');
SET ROLE authenticated;
SELECT pg_temp.expect_error('an admin cannot become a broker', $q$SELECT public.become_broker()$q$, 'cannot become a broker');
RESET ROLE;
-- Staff change roles server-side (service role), never through the member's own session.
SELECT set_config('request.jwt.claim.sub', '', false);
UPDATE public.users SET role = 'tenant' WHERE id = :O;
SELECT pg_temp.check('the service role can change a broker back', (SELECT role::text = 'tenant' FROM public.users WHERE id = :O));

SELECT pg_temp.check('the sign-in token carries the broker role',
  public.custom_access_token_hook(jsonb_build_object('user_id', :T, 'claims', '{}'::jsonb)) #>> '{claims,user_role}' = 'broker');

DELETE FROM private.app_settings WHERE key = 'features';
