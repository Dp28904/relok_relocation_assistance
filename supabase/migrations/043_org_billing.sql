-- 043_org_billing.sql  (MASTER_PLAN.md step 4.4)
-- One GST invoice a month per company.
--
--   org_charges   what a company owes, added by Relok staff as work is done: a relocation package for an employee,
--                 a furnished stay, movers passed on at cost… Amounts include GST. A charge can link to a move tracker.
--   org_invoices  issued by staff for all charges not yet invoiced up to a date. Numbered in the same series as every
--                 Relok invoice (migration 032). Paid by bank transfer for now: staff record the reference.
--                 Voiding an invoice frees its charges for the next one.
-- HR of the company reads its charges and invoices; staff manage everything. Behind the 'business' switch.

CREATE TABLE IF NOT EXISTS public.org_invoices (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  invoice_no    text NOT NULL UNIQUE,
  period_end    date NOT NULL,
  subtotal_paise integer NOT NULL,     -- before GST
  gst_paise     integer NOT NULL,
  total_paise   integer NOT NULL,
  status        text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'paid', 'void')),
  due_date      date NOT NULL,
  payment_ref   text CHECK (payment_ref IS NULL OR char_length(payment_ref) <= 60),
  issued_by     uuid REFERENCES public.users(id) ON DELETE SET NULL,
  issued_at     timestamptz NOT NULL DEFAULT now(),
  paid_at       timestamptz,
  voided_at     timestamptz
);
CREATE INDEX IF NOT EXISTS idx_org_invoices_org ON public.org_invoices (org_id, issued_at DESC);

CREATE TABLE IF NOT EXISTS public.org_charges (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  case_id       uuid REFERENCES public.relocation_cases(id) ON DELETE SET NULL,
  description   text NOT NULL CHECK (char_length(description) BETWEEN 3 AND 200),
  amount_paise  integer NOT NULL CHECK (amount_paise BETWEEN 100 AND 1000000000),   -- GST included
  gst_rate_bp   integer NOT NULL DEFAULT 1800 CHECK (gst_rate_bp BETWEEN 0 AND 2800),
  charge_date   date NOT NULL DEFAULT current_date,
  invoice_id    uuid REFERENCES public.org_invoices(id) ON DELETE SET NULL,
  created_by    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_org_charges_open ON public.org_charges (org_id, charge_date) WHERE invoice_id IS NULL;

ALTER TABLE public.org_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_charges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.org_invoices, public.org_charges FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.org_invoices, public.org_charges TO authenticated;
DROP POLICY IF EXISTS org_invoices_select ON public.org_invoices;
CREATE POLICY org_invoices_select ON public.org_invoices FOR SELECT TO authenticated USING (public.is_org_hr(org_id) OR public.is_staff());
DROP POLICY IF EXISTS org_charges_select ON public.org_charges;
CREATE POLICY org_charges_select ON public.org_charges FOR SELECT TO authenticated USING (public.is_org_hr(org_id) OR public.is_staff());

CREATE OR REPLACE FUNCTION public.staff_add_org_charge(p_org uuid, p_description text, p_amount_paise integer, p_gst_rate_bp integer DEFAULT 1800,
                                                       p_case uuid DEFAULT NULL, p_date date DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501'; END IF;
  IF p_case IS NOT NULL AND NOT EXISTS (SELECT 1 FROM relocation_cases WHERE id = p_case AND org_id = p_org) THEN
    RAISE EXCEPTION 'That move is not for this company' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO org_charges (org_id, case_id, description, amount_paise, gst_rate_bp, charge_date, created_by)
  VALUES (p_org, p_case, trim(p_description), p_amount_paise, coalesce(p_gst_rate_bp, 1800), coalesce(p_date, current_date), auth.uid())
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.staff_remove_org_charge(p_charge uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501'; END IF;
  DELETE FROM org_charges WHERE id = p_charge AND invoice_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only a charge that is not on an invoice can be removed' USING ERRCODE = 'P0001'; END IF;
END;
$$;

-- Issue one invoice for every charge not yet invoiced, dated up to p_period_end. Admins only (it is a tax document).
CREATE OR REPLACE FUNCTION public.admin_issue_org_invoice(p_org uuid, p_period_end date, p_due_days integer DEFAULT 15)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE inv uuid; total bigint; gst bigint;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM organizations WHERE id = p_org FOR UPDATE;   -- one invoice at a time per company
  SELECT sum(amount_paise), sum(round(amount_paise::numeric * gst_rate_bp / (10000 + gst_rate_bp)))
    INTO total, gst FROM org_charges WHERE org_id = p_org AND invoice_id IS NULL AND charge_date <= p_period_end;
  IF total IS NULL THEN RAISE EXCEPTION 'There is nothing to invoice up to that date' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO org_invoices (org_id, invoice_no, period_end, subtotal_paise, gst_paise, total_paise, due_date, issued_by)
  VALUES (p_org, private.next_invoice_no(), p_period_end, total - gst, gst, total, current_date + coalesce(p_due_days, 15), auth.uid())
  RETURNING id INTO inv;
  UPDATE org_charges SET invoice_id = inv WHERE org_id = p_org AND invoice_id IS NULL AND charge_date <= p_period_end;
  INSERT INTO admin_audit (admin_id, action, target_type, target_id, note)
  VALUES (auth.uid(), 'org_invoice_issued', 'organization', p_org, (SELECT invoice_no || ', Rs ' || (total / 100.0)::text FROM org_invoices WHERE id = inv));
  RETURN inv;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_org_invoice(p_invoice uuid, p_status text, p_ref text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i org_invoices%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO i FROM org_invoices WHERE id = p_invoice FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found' USING ERRCODE = 'P0001'; END IF;
  IF p_status = 'paid' THEN
    IF i.status <> 'issued' THEN RAISE EXCEPTION 'Only an issued invoice can be marked paid' USING ERRCODE = 'P0001'; END IF;
    IF coalesce(trim(p_ref), '') = '' THEN RAISE EXCEPTION 'Add the bank transfer reference' USING ERRCODE = 'P0001'; END IF;
    UPDATE org_invoices SET status = 'paid', paid_at = now(), payment_ref = left(trim(p_ref), 60) WHERE id = p_invoice;
  ELSIF p_status = 'void' THEN
    IF i.status <> 'issued' THEN RAISE EXCEPTION 'A paid invoice cannot be voided here' USING ERRCODE = 'P0001'; END IF;
    UPDATE org_invoices SET status = 'void', voided_at = now() WHERE id = p_invoice;
    UPDATE org_charges SET invoice_id = NULL WHERE invoice_id = p_invoice;   -- they go on the next invoice
  ELSE
    RAISE EXCEPTION 'Unknown status' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO admin_audit (admin_id, action, target_type, target_id, note)
  VALUES (auth.uid(), 'org_invoice_' || p_status, 'organization', i.org_id, i.invoice_no || coalesce(', ' || trim(p_ref), ''));
END;
$$;

ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_action_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK (action IN (
  'suspend_user', 'restore_user', 'hide_listing', 'show_listing', 'report_status',
  'make_moderator', 'remove_moderator', 'export_data', 'appeal_granted', 'appeal_declined',
  'payment_approved', 'payment_rejected', 'payments_imported', 'feature_switched',
  'entitlement_granted', 'entitlement_revoked', 'order_refunded', 'agreement_fee_waived', 'organization_created',
  'org_invoice_issued', 'org_invoice_paid', 'org_invoice_void'));

REVOKE ALL ON FUNCTION public.staff_add_org_charge(uuid, text, integer, integer, uuid, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.staff_remove_org_charge(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_issue_org_invoice(uuid, date, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_org_invoice(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_add_org_charge(uuid, text, integer, integer, uuid, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_remove_org_charge(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_issue_org_invoice(uuid, date, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_org_invoice(uuid, text, text) TO authenticated;
