-- 031_relocation_requests.sql  (MASTER_PLAN.md step 1.4)
-- Leads from the public /relocate page: an employee moving to Gandhinagar, or an HR / admin team moving
-- several people. Relok staff call back, quote a package and track the lead to won or lost.
--
-- Security:
--   * Nobody inserts directly. The server action submitRelocationRequest() checks the 'relocate' switch,
--     the CAPTCHA and rate limits, then inserts with the service role. (Signed-out visitors can send the form.)
--   * Only staff (admins and moderators, after two-step verification) can read and update leads.
--   * Leads hold personal contact details, so they are deleted 18 months after the last update by the
--     daily job (purge_old_relocation_requests), unless won.

CREATE TABLE IF NOT EXISTS public.relocation_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_kind  text NOT NULL CHECK (requester_kind IN ('employee', 'hr')),
  contact_name    text NOT NULL CHECK (char_length(contact_name) BETWEEN 2 AND 100),
  email           text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254 AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone           text NOT NULL CHECK (phone ~ '^[0-9+]{10,15}$'),
  company         text CHECK (company IS NULL OR char_length(company) <= 120),
  workplace       text NOT NULL CHECK (char_length(workplace) BETWEEN 2 AND 80),
  arrival_date    date,
  people          smallint NOT NULL DEFAULT 1 CHECK (people BETWEEN 1 AND 500),
  family_size     smallint CHECK (family_size IS NULL OR family_size BETWEEN 1 AND 15),
  budget_monthly  integer CHECK (budget_monthly IS NULL OR budget_monthly BETWEEN 1000 AND 1000000),
  stay_months     smallint CHECK (stay_months IS NULL OR stay_months BETWEEN 1 AND 36),
  services        text[] NOT NULL DEFAULT '{}' CHECK (services <@ ARRAY[
                    'house_search','temporary_stay','agreement','police_registration','movers','furniture',
                    'airport_pickup','school','foreign_paperwork','interpreter']::text[]),
  notes           text CHECK (notes IS NULL OR char_length(notes) <= 1500),
  source          text CHECK (source IS NULL OR char_length(source) <= 60),
  user_id         uuid REFERENCES public.users(id) ON DELETE SET NULL,  -- set when the visitor was signed in
  status          text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'quoted', 'won', 'lost')),
  assigned_to     uuid REFERENCES public.users(id) ON DELETE SET NULL,
  staff_note      text CHECK (staff_note IS NULL OR char_length(staff_note) <= 1500),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_relocation_requests_status ON public.relocation_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_relocation_requests_email  ON public.relocation_requests (lower(email), created_at DESC);

ALTER TABLE public.relocation_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.relocation_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.relocation_requests TO authenticated;
GRANT UPDATE (status, assigned_to, staff_note) ON public.relocation_requests TO authenticated;

DROP POLICY IF EXISTS relocation_requests_select_staff ON public.relocation_requests;
CREATE POLICY relocation_requests_select_staff ON public.relocation_requests
  FOR SELECT TO authenticated USING (public.is_staff());
DROP POLICY IF EXISTS relocation_requests_update_staff ON public.relocation_requests;
CREATE POLICY relocation_requests_update_staff ON public.relocation_requests
  FOR UPDATE TO authenticated USING (public.is_staff()) WITH CHECK (public.is_staff());

CREATE OR REPLACE FUNCTION public.relocation_requests_touch()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS relocation_requests_touch ON public.relocation_requests;
CREATE TRIGGER relocation_requests_touch BEFORE UPDATE ON public.relocation_requests
  FOR EACH ROW EXECUTE FUNCTION public.relocation_requests_touch();

-- A lead can only be assigned to staff.
CREATE OR REPLACE FUNCTION public.relocation_requests_check_assignee()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.assigned_to IS NOT NULL AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to
     AND NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.assigned_to AND (role::text = 'admin' OR is_moderator)) THEN
    RAISE EXCEPTION 'Leads can only be assigned to Relok staff';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS relocation_requests_check_assignee ON public.relocation_requests;
CREATE TRIGGER relocation_requests_check_assignee BEFORE UPDATE ON public.relocation_requests
  FOR EACH ROW EXECUTE FUNCTION public.relocation_requests_check_assignee();

-- Retention: personal details are not kept for ever.
CREATE OR REPLACE FUNCTION public.purge_old_relocation_requests()
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH gone AS (
    DELETE FROM relocation_requests
     WHERE status <> 'won' AND updated_at < now() - interval '18 months'
    RETURNING 1
  ) SELECT count(*)::int FROM gone
$$;
REVOKE ALL ON FUNCTION public.purge_old_relocation_requests() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_old_relocation_requests() TO service_role;
