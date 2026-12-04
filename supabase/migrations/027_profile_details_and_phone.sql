-- 027: more about how people live (all optional), and verified mobile numbers.
--
-- 1. user_preferences gets two answers that help people find a flatmate in Gandhinagar:
--    where they work or study (most people pick a sector by their commute) and their daily routine.
-- 2. public.users gets the member's VERIFIED mobile number. It is copied from auth.users by a trigger
--    whenever Supabase Auth confirms a number (SMS code, or the admin API), so the only way to set it
--    is to prove you own the number. Members cannot write these columns themselves, and other members
--    cannot read them (users RLS: own row or admin).
-- Idempotent.

-- ---------------------------------------------------------------- 1. more living preferences
ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS workplace text,
  ADD COLUMN IF NOT EXISTS daily_routine text;

DO $$ BEGIN
  ALTER TABLE public.user_preferences ADD CONSTRAINT user_preferences_workplace_len
    CHECK (workplace IS NULL OR char_length(workplace) BETWEEN 1 AND 100);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.user_preferences ADD CONSTRAINT user_preferences_daily_routine_check
    CHECK (daily_routine IS NULL OR daily_routine IN ('early', 'night', 'shifts', 'flexible'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Guests were free text; the app now offers three answers. Keep any older free text readable.
DO $$ BEGIN
  ALTER TABLE public.user_preferences ADD CONSTRAINT user_preferences_guest_policy_len
    CHECK (guest_policy IS NULL OR char_length(guest_policy) <= 200);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------- 2. verified mobile number
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS phone_verified_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS users_phone_unique ON public.users (phone) WHERE phone IS NOT NULL;

-- Copies the number Supabase Auth confirmed. auth.users.phone is only set once a code was verified
-- (an unconfirmed new number waits in phone_change), or by the service role through the admin API.
CREATE OR REPLACE FUNCTION public.sync_verified_phone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_phone text := nullif(NEW.phone, '');
BEGIN
  UPDATE public.users
     SET phone = v_phone,
         phone_verified_at = CASE WHEN v_phone IS NULL THEN NULL ELSE coalesce(NEW.phone_confirmed_at, now()) END
   WHERE id = NEW.id
     AND phone IS DISTINCT FROM v_phone;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_verified_phone() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_phone_change ON auth.users;
CREATE TRIGGER on_auth_phone_change
  AFTER UPDATE OF phone, phone_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.sync_verified_phone();

-- Members cannot type a number into their own row: only the trigger above (running as the table owner)
-- or staff tooling with the service role may change it.
CREATE OR REPLACE FUNCTION public.protect_user_phone()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon')
     AND (NEW.phone IS DISTINCT FROM OLD.phone OR NEW.phone_verified_at IS DISTINCT FROM OLD.phone_verified_at) THEN
    RAISE EXCEPTION 'A mobile number can only be added by verifying it with a code' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_user_phone ON public.users;
CREATE TRIGGER protect_user_phone
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.protect_user_phone();

-- Numbers verified before this migration.
UPDATE public.users u
   SET phone = a.phone, phone_verified_at = coalesce(a.phone_confirmed_at, now())
  FROM auth.users a
 WHERE a.id = u.id AND nullif(a.phone, '') IS NOT NULL AND u.phone IS NULL;
