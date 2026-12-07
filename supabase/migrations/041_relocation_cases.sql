-- 041_relocation_cases.sql  (MASTER_PLAN.md step 4.2)
-- One tracker per move, shared by the employee, their company's HR and a Relok coordinator.
--
--   relocation_cases  opened by Relok staff from a lead (relocation_requests, migration 031) and/or for a
--                     company employee (org_members, migration 040). Has a coordinator (staff) and a stage.
--   case_tasks        the checklist, built from the services the person needs. Each task has an owner
--                     (relok / employee / hr), a due date and a status.
--   case_comments     messages on the case, visible to everyone on it. Contact-detail filtering does not apply:
--                     everyone on a case already works with Relok.
--
-- Who sees a case: the employee (employee_id), active HR of its company (org_id), the coordinator, admins.
-- Who changes what: staff and the coordinator change anything; the employee and HR change the status and notes
-- of tasks they own; everyone on the case can comment. All through functions. Behind the 'cases' switch.

CREATE TABLE IF NOT EXISTS public.relocation_cases (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title            text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  org_id           uuid REFERENCES public.organizations(id) ON DELETE SET NULL,
  org_member_id    uuid REFERENCES public.org_members(id) ON DELETE SET NULL,
  employee_id      uuid REFERENCES public.users(id) ON DELETE SET NULL,
  lead_id          uuid REFERENCES public.relocation_requests(id) ON DELETE SET NULL,
  coordinator_id   uuid REFERENCES public.users(id) ON DELETE SET NULL,
  arrival_date     date,
  workplace        text CHECK (workplace IS NULL OR char_length(workplace) <= 80),
  budget_monthly   integer CHECK (budget_monthly IS NULL OR budget_monthly BETWEEN 1000 AND 1000000),
  stage            text NOT NULL DEFAULT 'open' CHECK (stage IN ('open', 'searching', 'booked', 'moved_in', 'closed')),
  created_by       uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cases_employee ON public.relocation_cases (employee_id);
CREATE INDEX IF NOT EXISTS idx_cases_org ON public.relocation_cases (org_id);
CREATE INDEX IF NOT EXISTS idx_cases_coordinator ON public.relocation_cases (coordinator_id, stage);

CREATE TABLE IF NOT EXISTS public.case_tasks (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id     uuid NOT NULL REFERENCES public.relocation_cases(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('house_search', 'temporary_stay', 'visits', 'agreement', 'police_registration', 'movers',
                                           'furniture', 'airport_pickup', 'school', 'bank_sim', 'foreign_paperwork', 'interpreter', 'custom')),
  title       text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 120),
  owner       text NOT NULL DEFAULT 'relok' CHECK (owner IN ('relok', 'employee', 'hr')),
  status      text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'done', 'skipped')),
  due_date    date,
  notes       text CHECK (notes IS NULL OR char_length(notes) <= 1000),
  sort        smallint NOT NULL DEFAULT 0,
  done_at     timestamptz,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_case_tasks ON public.case_tasks (case_id, sort);

CREATE TABLE IF NOT EXISTS public.case_comments (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  case_id     uuid NOT NULL REFERENCES public.relocation_cases(id) ON DELETE CASCADE,
  author_id   uuid REFERENCES public.users(id) ON DELETE SET NULL,
  body        text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_case_comments ON public.case_comments (case_id, id);

ALTER TABLE public.relocation_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.case_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.case_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.relocation_cases, public.case_tasks, public.case_comments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.relocation_cases, public.case_tasks, public.case_comments TO authenticated;

-- 'staff' | 'coordinator' | 'employee' | 'hr' | NULL: the caller's place on the case.
CREATE OR REPLACE FUNCTION public.case_role(p_case uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN c.coordinator_id = auth.uid() THEN 'coordinator'
    WHEN public.is_staff() THEN 'staff'
    WHEN c.employee_id = auth.uid() THEN 'employee'
    WHEN c.org_id IS NOT NULL AND public.is_org_hr(c.org_id) THEN 'hr'
  END
  FROM relocation_cases c WHERE c.id = p_case
$$;
REVOKE ALL ON FUNCTION public.case_role(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.case_role(uuid) TO authenticated;

DROP POLICY IF EXISTS cases_select ON public.relocation_cases;
CREATE POLICY cases_select ON public.relocation_cases FOR SELECT TO authenticated USING (public.case_role(id) IS NOT NULL);
DROP POLICY IF EXISTS case_tasks_select ON public.case_tasks;
CREATE POLICY case_tasks_select ON public.case_tasks FOR SELECT TO authenticated USING (public.case_role(case_id) IS NOT NULL);
DROP POLICY IF EXISTS case_comments_select ON public.case_comments;
CREATE POLICY case_comments_select ON public.case_comments FOR SELECT TO authenticated USING (public.case_role(case_id) IS NOT NULL);

-- The default checklist for a list of services (same keys as the /relocate form, migration 031).
CREATE OR REPLACE FUNCTION private.case_add_tasks(p_case uuid, p_services text[], p_arrival date)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE s text; n int := 0; due date;
BEGIN
  -- Always: search, visits, agreement, police registration.
  FOREACH s IN ARRAY ARRAY['house_search', 'visits', 'agreement', 'police_registration']
                       || ARRAY(SELECT x FROM unnest(coalesce(p_services, '{}')) x
                                WHERE x NOT IN ('house_search', 'agreement', 'police_registration') ORDER BY x) LOOP
    n := n + 1;
    due := CASE s
      WHEN 'temporary_stay' THEN p_arrival - 3
      WHEN 'airport_pickup' THEN p_arrival
      WHEN 'house_search'   THEN p_arrival - 10
      WHEN 'visits'         THEN p_arrival - 5
      WHEN 'agreement'      THEN p_arrival + 7
      WHEN 'police_registration' THEN p_arrival + 21
      WHEN 'foreign_paperwork'   THEN p_arrival + 1
      ELSE p_arrival + 14 END;
    INSERT INTO case_tasks (case_id, kind, title, owner, due_date, sort)
    VALUES (p_case, CASE WHEN s IN ('sim', 'bank') THEN 'bank_sim' ELSE s END,
      CASE s
        WHEN 'house_search' THEN 'Shortlist homes that fit the budget and workplace'
        WHEN 'visits' THEN 'Visit the shortlisted homes (in person or video)'
        WHEN 'agreement' THEN 'Rent agreement signed on Relok'
        WHEN 'police_registration' THEN 'Tenant police registration done by the owner'
        WHEN 'temporary_stay' THEN 'Furnished stay booked for the first weeks'
        WHEN 'movers' THEN 'Packers and movers booked'
        WHEN 'furniture' THEN 'Furniture on rent delivered'
        WHEN 'airport_pickup' THEN 'Airport pickup arranged'
        WHEN 'school' THEN 'School shortlist shared'
        WHEN 'foreign_paperwork' THEN 'Form C filed by the host and FRRO registration (foreign staff)'
        WHEN 'interpreter' THEN 'Interpreter arranged'
        ELSE initcap(replace(s, '_', ' ')) END,
      CASE WHEN s IN ('visits') THEN 'employee' ELSE 'relok' END,
      CASE WHEN p_arrival IS NULL THEN NULL ELSE due END, n);
  END LOOP;
END;
$$;

-- Staff: open a case, from a lead and/or for a company member. Returns the case id.
CREATE OR REPLACE FUNCTION public.staff_open_case(p_title text, p_lead uuid DEFAULT NULL, p_org_member uuid DEFAULT NULL,
                                                  p_arrival date DEFAULT NULL, p_services text[] DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  l relocation_requests%ROWTYPE;
  m org_members%ROWTYPE;
  new_id uuid;
  emp uuid;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501'; END IF;
  IF p_lead IS NOT NULL THEN SELECT * INTO l FROM relocation_requests WHERE id = p_lead; END IF;
  IF p_org_member IS NOT NULL THEN
    SELECT * INTO m FROM org_members WHERE id = p_org_member AND role = 'employee' AND status <> 'removed';
    IF NOT FOUND THEN RAISE EXCEPTION 'That company member was not found' USING ERRCODE = 'P0001'; END IF;
  END IF;
  -- The person: the company member's account, else the lead's account.
  emp := coalesce(m.user_id, l.user_id);
  INSERT INTO relocation_cases (title, org_id, org_member_id, employee_id, lead_id, coordinator_id, arrival_date, workplace, budget_monthly, created_by)
  VALUES (left(trim(p_title), 120), m.org_id, m.id, emp, l.id, auth.uid(),
          coalesce(p_arrival, m.arrival_date, l.arrival_date), l.workplace, coalesce(m.budget_monthly, l.budget_monthly), auth.uid())
  RETURNING id INTO new_id;
  PERFORM private.case_add_tasks(new_id, coalesce(p_services, l.services), coalesce(p_arrival, m.arrival_date, l.arrival_date));
  IF l.id IS NOT NULL AND l.status IN ('new', 'contacted', 'quoted') THEN
    UPDATE relocation_requests SET status = 'won' WHERE id = l.id;
  END IF;
  INSERT INTO case_comments (case_id, author_id, body) VALUES (new_id, auth.uid(), 'Case opened. Your Relok coordinator will keep this checklist up to date.');
  RETURN new_id;
END;
$$;

-- Update a task: staff/coordinator any field; the employee or HR only status and notes of tasks they own.
CREATE OR REPLACE FUNCTION public.update_case_task(p_task uuid, p_status text, p_notes text DEFAULT NULL, p_due date DEFAULT NULL, p_owner text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t case_tasks%ROWTYPE; r text;
BEGIN
  SELECT * INTO t FROM case_tasks WHERE id = p_task FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Task not found' USING ERRCODE = 'P0001'; END IF;
  r := public.case_role(t.case_id);
  IF r IS NULL THEN RAISE EXCEPTION 'Task not found' USING ERRCODE = 'P0001'; END IF;
  IF p_status NOT IN ('todo', 'doing', 'done', 'skipped') THEN RAISE EXCEPTION 'Unknown status' USING ERRCODE = 'P0001'; END IF;
  IF r IN ('employee', 'hr') THEN
    IF t.owner <> r THEN RAISE EXCEPTION 'Relok updates this one. Add a comment if something changed.' USING ERRCODE = 'P0001'; END IF;
    UPDATE case_tasks SET status = p_status, notes = coalesce(nullif(left(trim(p_notes), 1000), ''), notes),
                          done_at = CASE WHEN p_status = 'done' THEN now() END, updated_at = now() WHERE id = p_task;
  ELSE
    IF p_owner IS NOT NULL AND p_owner NOT IN ('relok', 'employee', 'hr') THEN RAISE EXCEPTION 'Unknown owner' USING ERRCODE = 'P0001'; END IF;
    UPDATE case_tasks SET status = p_status, notes = CASE WHEN p_notes IS NULL THEN notes ELSE nullif(left(trim(p_notes), 1000), '') END,
                          due_date = coalesce(p_due, due_date), owner = coalesce(p_owner, owner),
                          done_at = CASE WHEN p_status = 'done' THEN coalesce(done_at, now()) END, updated_at = now() WHERE id = p_task;
  END IF;
  UPDATE relocation_cases SET updated_at = now() WHERE id = t.case_id;
END;
$$;

-- Staff/coordinator: add a custom task, set the stage, or hand the case to another coordinator.
CREATE OR REPLACE FUNCTION public.add_case_task(p_case uuid, p_title text, p_owner text DEFAULT 'relok', p_due date DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid;
BEGIN
  IF public.case_role(p_case) NOT IN ('staff', 'coordinator') THEN RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501'; END IF;
  INSERT INTO case_tasks (case_id, kind, title, owner, due_date, sort)
  VALUES (p_case, 'custom', left(trim(p_title), 120), p_owner, p_due, (SELECT coalesce(max(sort), 0) + 1 FROM case_tasks WHERE case_id = p_case))
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_case_stage(p_case uuid, p_stage text, p_coordinator uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.case_role(p_case) NOT IN ('staff', 'coordinator') THEN RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501'; END IF;
  IF p_coordinator IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users WHERE id = p_coordinator AND (role::text = 'admin' OR is_moderator)) THEN
    RAISE EXCEPTION 'A coordinator must be Relok staff' USING ERRCODE = 'P0001';
  END IF;
  UPDATE relocation_cases SET stage = p_stage, coordinator_id = coalesce(p_coordinator, coordinator_id), updated_at = now() WHERE id = p_case;
END;
$$;

CREATE OR REPLACE FUNCTION public.add_case_comment(p_case uuid, p_body text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.case_role(p_case) IS NULL THEN RAISE EXCEPTION 'Case not found' USING ERRCODE = 'P0001'; END IF;
  IF coalesce(trim(p_body), '') = '' THEN RAISE EXCEPTION 'Write something' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM case_comments WHERE author_id = auth.uid() AND created_at > now() - interval '1 hour') >= 60 THEN
    RAISE EXCEPTION 'Too many comments. Please wait a little.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO case_comments (case_id, author_id, body) VALUES (p_case, auth.uid(), left(trim(p_body), 2000));
  UPDATE relocation_cases SET updated_at = now() WHERE id = p_case;
END;
$$;

-- Cases the caller can see, with task counts (for /cases and Admin → Cases).
CREATE OR REPLACE FUNCTION public.my_cases()
RETURNS TABLE (id uuid, title text, stage text, arrival_date date, org_name text, employee_name text, coordinator_name text,
               my_role text, tasks_total bigint, tasks_done bigint, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id, c.title, c.stage, c.arrival_date, o.name, pe.full_name, pc.full_name, public.case_role(c.id),
         (SELECT count(*) FROM case_tasks t WHERE t.case_id = c.id AND t.status <> 'skipped'),
         (SELECT count(*) FROM case_tasks t WHERE t.case_id = c.id AND t.status = 'done'),
         c.updated_at
    FROM relocation_cases c
    LEFT JOIN organizations o ON o.id = c.org_id
    LEFT JOIN profiles pe ON pe.user_id = c.employee_id
    LEFT JOIN profiles pc ON pc.user_id = c.coordinator_id
   WHERE public.case_role(c.id) IS NOT NULL
   ORDER BY (c.stage = 'closed'), c.arrival_date NULLS LAST, c.updated_at DESC
   LIMIT 200
$$;

REVOKE ALL ON FUNCTION public.staff_open_case(text, uuid, uuid, date, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_case_task(uuid, text, text, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.add_case_task(uuid, text, text, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_case_stage(uuid, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.add_case_comment(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_cases() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_open_case(text, uuid, uuid, date, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_case_task(uuid, text, text, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_case_task(uuid, text, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_case_stage(uuid, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_case_comment(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_cases() TO authenticated;
