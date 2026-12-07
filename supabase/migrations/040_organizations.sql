-- 040_organizations.sql  (MASTER_PLAN.md step 4.1)
-- Company accounts: a company relocating staff to Gandhinagar / Ahmedabad works with Relok through one account.
--
--   organizations   created by Relok admins (sales-led for now): name, GSTIN, billing address, default budget.
--   org_members     who belongs: org_admin / hr (see the dashboard, invite people) and employee (being moved).
--                   Invites go by email with a one-time link; only the SHA-256 of the token is stored, it
--                   expires after 14 days, and it can only be accepted by the account whose email it was sent to.
--   org_dashboard() what HR sees about each employee: invite status, budget, and move progress as STATUS ONLY
--                   (visit booked, agreement stage, moved in). Never chats, addresses, payments or listings.
--                   The employee agrees to this when they accept (consented_at).
--
-- Everything goes through functions; members of a company read their own company and their own membership.
-- Behind the 'business' switch.

CREATE TABLE IF NOT EXISTS public.organizations (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                   text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  gstin                  text CHECK (gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  billing_address        text CHECK (billing_address IS NULL OR char_length(billing_address) <= 400),
  default_budget_monthly integer CHECK (default_budget_monthly IS NULL OR default_budget_monthly BETWEEN 1000 AND 1000000),
  default_stay_months    smallint CHECK (default_stay_months IS NULL OR default_stay_months BETWEEN 1 AND 36),
  status                 text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused')),
  created_by             uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.org_members (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id             uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email              text NOT NULL CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
  user_id            uuid REFERENCES public.users(id) ON DELETE SET NULL,
  full_name          text CHECK (full_name IS NULL OR char_length(full_name) <= 100),
  role               text NOT NULL CHECK (role IN ('org_admin', 'hr', 'employee')),
  status             text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'removed')),
  budget_monthly     integer CHECK (budget_monthly IS NULL OR budget_monthly BETWEEN 1000 AND 1000000),
  arrival_date       date,
  invite_token_hash  text UNIQUE,
  invite_expires_at  timestamptz,
  invited_by         uuid REFERENCES public.users(id) ON DELETE SET NULL,
  consented_at       timestamptz,
  joined_at          timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_org_members_email ON public.org_members (org_id, email) WHERE status <> 'removed';
CREATE INDEX IF NOT EXISTS idx_org_members_user ON public.org_members (user_id) WHERE status = 'active';

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.organizations, public.org_members FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.organizations TO authenticated;
GRANT SELECT (id, org_id, email, user_id, full_name, role, status, budget_monthly, arrival_date, invite_expires_at, consented_at, joined_at, created_at)
  ON public.org_members TO authenticated;    -- never the token hash

-- Is the caller an active HR person (or org admin) of this company?
CREATE OR REPLACE FUNCTION public.is_org_hr(p_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM org_members m JOIN organizations o ON o.id = m.org_id
                  WHERE m.org_id = p_org AND m.user_id = auth.uid() AND m.status = 'active' AND m.role IN ('org_admin', 'hr') AND o.status = 'active')
$$;
REVOKE ALL ON FUNCTION public.is_org_hr(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_org_hr(uuid) TO authenticated;

DROP POLICY IF EXISTS organizations_select ON public.organizations;
CREATE POLICY organizations_select ON public.organizations FOR SELECT TO authenticated
  USING (public.is_admin() OR EXISTS (SELECT 1 FROM org_members m WHERE m.org_id = organizations.id AND m.user_id = auth.uid() AND m.status = 'active'));
DROP POLICY IF EXISTS org_members_select ON public.org_members;
CREATE POLICY org_members_select ON public.org_members FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_org_hr(org_id) OR public.is_admin());

-- Writes an invite and returns the raw token (only here, once: the server puts it in the email link).
CREATE OR REPLACE FUNCTION private.org_invite(p_org uuid, p_email text, p_role text, p_name text, p_budget integer, p_arrival date)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''); e text := lower(trim(p_email));
BEGIN
  IF e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Enter a valid email' USING ERRCODE = 'P0001'; END IF;
  IF p_role NOT IN ('org_admin', 'hr', 'employee') THEN RAISE EXCEPTION 'Unknown role' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM org_members WHERE org_id = p_org AND email = e AND status = 'active') THEN
    RAISE EXCEPTION 'This person is already in the company account' USING ERRCODE = 'P0001';
  END IF;
  -- Re-inviting someone who has not accepted replaces their link.
  INSERT INTO org_members (org_id, email, full_name, role, budget_monthly, arrival_date, invite_token_hash, invite_expires_at, invited_by)
  VALUES (p_org, e, nullif(left(trim(p_name), 100), ''), p_role, p_budget, p_arrival,
          encode(sha256(convert_to(token, 'UTF8')), 'hex'), now() + interval '14 days', auth.uid())
  ON CONFLICT (org_id, email) WHERE status <> 'removed' DO UPDATE
    SET role = EXCLUDED.role, full_name = coalesce(EXCLUDED.full_name, org_members.full_name),
        budget_monthly = EXCLUDED.budget_monthly, arrival_date = EXCLUDED.arrival_date,
        invite_token_hash = EXCLUDED.invite_token_hash, invite_expires_at = EXCLUDED.invite_expires_at,
        invited_by = EXCLUDED.invited_by, updated_at = now();
  RETURN token;
END;
$$;

-- Relok admin: create a company and invite its first HR person. Returns the org id and the invite token.
CREATE OR REPLACE FUNCTION public.admin_create_organization(p_name text, p_gstin text, p_billing_address text, p_budget integer,
                                                            p_stay_months integer, p_hr_email text, p_hr_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, extensions AS $$
DECLARE new_id uuid; token text;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  INSERT INTO organizations (name, gstin, billing_address, default_budget_monthly, default_stay_months, created_by)
  VALUES (trim(p_name), nullif(upper(trim(p_gstin)), ''), nullif(trim(p_billing_address), ''), p_budget, p_stay_months, auth.uid())
  RETURNING id INTO new_id;
  token := private.org_invite(new_id, p_hr_email, 'org_admin', p_hr_name, NULL, NULL);
  INSERT INTO admin_audit (admin_id, action, target_type, target_id, note)
  VALUES (auth.uid(), 'organization_created', 'organization', new_id, left(trim(p_name) || ', HR ' || lower(trim(p_hr_email)), 500));
  RETURN jsonb_build_object('id', new_id, 'token', token);
END;
$$;

-- HR: invite someone (an employee being moved, or another HR person).
CREATE OR REPLACE FUNCTION public.org_invite_member(p_org uuid, p_email text, p_role text, p_name text DEFAULT NULL,
                                                    p_budget integer DEFAULT NULL, p_arrival date DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, extensions AS $$
BEGIN
  IF NOT public.feature_on('business') THEN RAISE EXCEPTION 'Company accounts are not open yet.' USING ERRCODE = 'P0001'; END IF;
  IF NOT public.is_org_hr(p_org) THEN RAISE EXCEPTION 'Only your company''s HR can invite people' USING ERRCODE = '42501'; END IF;
  IF (SELECT count(*) FROM org_members WHERE org_id = p_org AND invited_by = auth.uid() AND created_at > now() - interval '1 day') >= 100 THEN
    RAISE EXCEPTION 'Too many invites today. Write to Relok for a bulk upload.' USING ERRCODE = 'P0001';
  END IF;
  RETURN private.org_invite(p_org, p_email, p_role, p_name,
                            coalesce(p_budget, (SELECT default_budget_monthly FROM organizations WHERE id = p_org)), p_arrival);
END;
$$;

-- What an invite link shows before accepting (the company name, the role). Wrong or expired tokens say nothing.
CREATE OR REPLACE FUNCTION public.org_invite_preview(p_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT jsonb_build_object('org', o.name, 'role', m.role, 'email', m.email)
    FROM org_members m JOIN organizations o ON o.id = m.org_id
   WHERE m.invite_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
     AND m.status = 'invited' AND m.invite_expires_at > now() AND o.status = 'active'
$$;

-- The invited person, signed in with the SAME email, accepts and agrees that HR sees their move's progress.
CREATE OR REPLACE FUNCTION public.org_accept_invite(p_token text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, extensions AS $$
DECLARE m org_members%ROWTYPE; my_email text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  SELECT * INTO m FROM org_members WHERE invite_token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') AND status = 'invited' FOR UPDATE;
  IF NOT FOUND OR m.invite_expires_at <= now() THEN
    RAISE EXCEPTION 'This invite link is not valid any more. Ask your HR team for a new one.' USING ERRCODE = 'P0001';
  END IF;
  SELECT lower(email) INTO my_email FROM users WHERE id = auth.uid();
  IF my_email IS DISTINCT FROM m.email THEN
    RAISE EXCEPTION 'This invite was sent to %. Sign in with that email to accept it.', m.email USING ERRCODE = 'P0001';
  END IF;
  UPDATE org_members SET user_id = auth.uid(), status = 'active', joined_at = now(), consented_at = now(),
                         invite_token_hash = NULL, invite_expires_at = NULL, updated_at = now()
   WHERE id = m.id;
  RETURN m.org_id;
END;
$$;

-- HR removes someone (not themselves). An employee can also leave on their own.
CREATE OR REPLACE FUNCTION public.org_remove_member(p_member uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m org_members%ROWTYPE;
BEGIN
  SELECT * INTO m FROM org_members WHERE id = p_member FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0001'; END IF;
  IF m.user_id = auth.uid() THEN
    IF m.role <> 'employee' THEN RAISE EXCEPTION 'Ask another HR person or Relok to remove an HR account' USING ERRCODE = 'P0001'; END IF;
  ELSIF NOT public.is_org_hr(m.org_id) THEN
    RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0001';
  END IF;
  UPDATE org_members SET status = 'removed', invite_token_hash = NULL, updated_at = now() WHERE id = p_member;
END;
$$;

-- HR: set an employee's budget or arrival date.
CREATE OR REPLACE FUNCTION public.org_update_member(p_member uuid, p_budget integer, p_arrival date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m org_members%ROWTYPE;
BEGIN
  SELECT * INTO m FROM org_members WHERE id = p_member FOR UPDATE;
  IF NOT FOUND OR NOT public.is_org_hr(m.org_id) THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0001'; END IF;
  IF p_budget IS NOT NULL AND p_budget NOT BETWEEN 1000 AND 1000000 THEN RAISE EXCEPTION 'Budget is Rs 1,000 to Rs 10,00,000' USING ERRCODE = 'P0001'; END IF;
  UPDATE org_members SET budget_monthly = p_budget, arrival_date = p_arrival, updated_at = now() WHERE id = p_member;
END;
$$;

-- The HR dashboard: everyone in the company, with move progress as status only.
CREATE OR REPLACE FUNCTION public.org_dashboard(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
  IF NOT (public.is_org_hr(p_org) OR public.is_admin()) THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0001'; END IF;
  SELECT jsonb_build_object(
    'org', (SELECT jsonb_build_object('id', o.id, 'name', o.name, 'gstin', o.gstin, 'default_budget_monthly', o.default_budget_monthly,
                                      'default_stay_months', o.default_stay_months, 'status', o.status) FROM organizations o WHERE o.id = p_org),
    'members', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', m.id, 'email', m.email, 'name', coalesce(pf.full_name, m.full_name), 'role', m.role, 'status', m.status,
        'budget_monthly', m.budget_monthly, 'arrival_date', m.arrival_date, 'joined_at', m.joined_at,
        'invite_expired', m.status = 'invited' AND m.invite_expires_at <= now(),
        -- progress, only for employees who accepted (and so consented)
        'progress', CASE WHEN m.role = 'employee' AND m.status = 'active' AND m.consented_at IS NOT NULL THEN jsonb_build_object(
          'visits', (SELECT count(*) FROM visits v WHERE v.tenant_id = m.user_id AND v.created_at >= m.joined_at AND v.status IN ('requested', 'confirmed', 'done')),
          'agreement', (SELECT a.status FROM agreements a WHERE a.tenant_id = m.user_id AND a.created_at >= m.joined_at AND a.status <> 'cancelled'
                         ORDER BY a.created_at DESC LIMIT 1),
          'moved_in', EXISTS (SELECT 1 FROM agreements a JOIN handover_reports h ON h.agreement_id = a.id AND h.kind = 'move_in'
                               WHERE a.tenant_id = m.user_id AND a.created_at >= m.joined_at)
        ) END
      ) ORDER BY m.role <> 'employee', m.created_at DESC)
      FROM org_members m LEFT JOIN profiles pf ON pf.user_id = m.user_id
      WHERE m.org_id = p_org AND m.status <> 'removed'), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$$;

-- The caller's companies (for the menu and /business).
CREATE OR REPLACE FUNCTION public.my_organizations()
RETURNS TABLE (org_id uuid, name text, role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.name, m.role FROM org_members m JOIN organizations o ON o.id = m.org_id
   WHERE m.user_id = auth.uid() AND m.status = 'active' AND o.status = 'active' ORDER BY o.name
$$;

-- Admins: all companies with counts.
CREATE OR REPLACE FUNCTION public.admin_list_organizations()
RETURNS TABLE (id uuid, name text, gstin text, status text, members bigint, employees bigint, pending bigint, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT o.id, o.name, o.gstin, o.status,
    (SELECT count(*) FROM org_members m WHERE m.org_id = o.id AND m.status = 'active'),
    (SELECT count(*) FROM org_members m WHERE m.org_id = o.id AND m.status = 'active' AND m.role = 'employee'),
    (SELECT count(*) FROM org_members m WHERE m.org_id = o.id AND m.status = 'invited'),
    o.created_at
  FROM organizations o ORDER BY o.created_at DESC;
END;
$$;

ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_action_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK (action IN (
  'suspend_user', 'restore_user', 'hide_listing', 'show_listing', 'report_status',
  'make_moderator', 'remove_moderator', 'export_data', 'appeal_granted', 'appeal_declined',
  'payment_approved', 'payment_rejected', 'payments_imported', 'feature_switched',
  'entitlement_granted', 'entitlement_revoked', 'order_refunded', 'agreement_fee_waived', 'organization_created'));
ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_target_type_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_target_type_check CHECK (target_type IN ('user', 'listing', 'report', 'appeal', 'payment', 'feature', 'order', 'agreement', 'organization'));

REVOKE ALL ON FUNCTION public.admin_create_organization(text, text, text, integer, integer, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_invite_member(uuid, text, text, text, integer, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_invite_preview(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_accept_invite(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_remove_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_update_member(uuid, integer, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.org_dashboard(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_organizations() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_organizations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_organization(text, text, text, integer, integer, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_invite_member(uuid, text, text, text, integer, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_invite_preview(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_accept_invite(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_remove_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_update_member(uuid, integer, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.org_dashboard(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_organizations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_organizations() TO authenticated;
