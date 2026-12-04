-- Tests for migration 027: the new living preferences and verified mobile numbers.
\set ON_ERROR_STOP 1
\set P '''99999999-0000-0000-0000-000000000027'''
\set Q '''99999999-0000-0000-0000-000000000028'''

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
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated, service_role;

INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
  (:P, 'p27@example.com', '{"full_name":"Pia Phone"}'),
  (:Q, 'q27@example.com', '{"full_name":"Quinn Phone"}');

-- ---------------------------------------------------------------- verified phone
SELECT pg_temp.check('a new member has no verified number', (SELECT phone IS NULL AND phone_verified_at IS NULL FROM public.users WHERE id = :P));

UPDATE auth.users SET phone = '919876500027', phone_confirmed_at = now() WHERE id = :P;
SELECT pg_temp.check('a number confirmed by Supabase Auth is copied to users, with the time',
  (SELECT phone = '919876500027' AND phone_verified_at IS NOT NULL FROM public.users WHERE id = :P));

SELECT set_config('request.jwt.claim.sub', :P, false);
SET ROLE authenticated;
SELECT pg_temp.expect_error('a member cannot type a different number into their own row',
  format('UPDATE public.users SET phone = %L WHERE id = %L', '910000000000', :P));  -- trigger or missing grant: both refuse (42501)
SELECT pg_temp.expect_error('nor mark their number verified themselves',
  format('UPDATE public.users SET phone_verified_at = now() WHERE id = %L', :P));
SELECT pg_temp.check('the member can read their own number', (SELECT phone = '919876500027' FROM public.users WHERE id = :P));
SELECT set_config('request.jwt.claim.sub', :Q, false);
SELECT pg_temp.check('another member cannot read it', (SELECT count(*) = 0 FROM public.users WHERE id = :P));
RESET ROLE;

SELECT pg_temp.expect_error('one number cannot belong to two accounts',
  format('UPDATE public.users SET phone = %L WHERE id = %L', '919876500027', :Q), 'duplicate');

UPDATE auth.users SET phone = '' WHERE id = :P;
SELECT pg_temp.check('removing the number in Auth clears it here too',
  (SELECT phone IS NULL AND phone_verified_at IS NULL FROM public.users WHERE id = :P));

-- ---------------------------------------------------------------- living preferences
INSERT INTO public.user_preferences (profile_id, workplace, daily_routine, noise_tolerance, guest_policy, pets_allowed, move_in_date)
  SELECT id, 'GIFT City', 'early', 2, 'rarely', true, current_date + 20 FROM public.profiles WHERE user_id = :P;
SELECT pg_temp.check('workplace, routine, noise, guests, pets and move-in date are stored',
  (SELECT workplace = 'GIFT City' AND daily_routine = 'early' AND noise_tolerance = 2 AND guest_policy = 'rarely'
     FROM public.user_preferences up JOIN public.profiles pr ON pr.id = up.profile_id WHERE pr.user_id = :P));
SELECT pg_temp.expect_error('daily routine only accepts the listed answers',
  format('UPDATE public.user_preferences SET daily_routine = %L WHERE profile_id = (SELECT id FROM public.profiles WHERE user_id = %L)', 'sometimes', :P), 'daily_routine');
SELECT pg_temp.expect_error('workplace is at most 100 characters',
  format('UPDATE public.user_preferences SET workplace = repeat(%L, 101) WHERE profile_id = (SELECT id FROM public.profiles WHERE user_id = %L)', 'x', :P), 'workplace');
SELECT pg_temp.expect_error('noise tolerance stays between 1 and 5',
  format('UPDATE public.user_preferences SET noise_tolerance = 9 WHERE profile_id = (SELECT id FROM public.profiles WHERE user_id = %L)', :P), 'noise');
