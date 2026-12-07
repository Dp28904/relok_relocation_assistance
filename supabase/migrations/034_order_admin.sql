-- 034_order_admin.sql  (MASTER_PLAN.md step 2.1, second part)
-- Admin → Orders and the member's /billing page.
--   my_orders()                 the member's own orders with product names (and whether an invoice exists)
--   admin_list_orders(view)     admins only: every order with the buyer, filterable; "attention" = paid but not
--                               applied, or a webhook amount that did not match
--   admin_mark_order_refunded() admins only: after refunding in the Razorpay dashboard, record it here. Ends what
--                               the order granted and writes the admin log. (Refunds through the API come later.)
--
-- Note: MASTER_PLAN.md planned 034 for stay terms; migration numbers follow build order, so that moves to 035+.

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS refunded_at   timestamptz,
  ADD COLUMN IF NOT EXISTS refund_note   text CHECK (refund_note IS NULL OR char_length(refund_note) <= 300),
  ADD COLUMN IF NOT EXISTS refunded_by   uuid REFERENCES public.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.my_orders(p_limit integer DEFAULT 50)
RETURNS TABLE (id uuid, product_code text, product_name text, subject_id uuid, subject_title text, amount_paise integer,
               gst_paise integer, status text, invoice_no text, created_at timestamptz, paid_at timestamptz, refunded_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, o.product_code, p.name, o.subject_id,
         (SELECT pr.title FROM properties pr WHERE pr.id = o.subject_id AND pr.owner_id = auth.uid()),
         o.amount_paise, o.gst_paise, o.status, o.invoice_no, o.created_at, o.paid_at, o.refunded_at
    FROM orders o JOIN products p ON p.code = o.product_code
   WHERE o.user_id = auth.uid()
     AND o.status IN ('paid', 'refunded', 'failed')   -- unpaid attempts that nobody finished are noise
   ORDER BY o.created_at DESC
   LIMIT least(greatest(p_limit, 1), 200)
$$;
REVOKE ALL ON FUNCTION public.my_orders(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_orders(integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_list_orders(p_view text DEFAULT 'paid', p_search text DEFAULT NULL, p_limit integer DEFAULT 31, p_offset integer DEFAULT 0)
RETURNS TABLE (id uuid, user_id uuid, user_email text, user_name text, product_code text, product_name text, subject_id uuid,
               subject_title text, amount_paise integer, gst_paise integer, status text, provider_order_id text,
               provider_payment_id text, invoice_no text, failure_reason text, created_at timestamptz, paid_at timestamptz,
               refunded_at timestamptz, refund_note text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF p_view NOT IN ('paid', 'attention', 'failed', 'refunded', 'unpaid', 'all') THEN
    RAISE EXCEPTION 'Invalid view' USING ERRCODE = 'P0001';
  END IF;
  RETURN QUERY
  SELECT o.id, o.user_id, u.email, pf.full_name, o.product_code, p.name, o.subject_id, pr.title, o.amount_paise, o.gst_paise,
         o.status, o.provider_order_id, o.provider_payment_id, o.invoice_no, o.failure_reason, o.created_at, o.paid_at,
         o.refunded_at, o.refund_note
    FROM orders o
    JOIN products p ON p.code = o.product_code
    LEFT JOIN users u ON u.id = o.user_id
    LEFT JOIN profiles pf ON pf.user_id = o.user_id
    LEFT JOIN properties pr ON pr.id = o.subject_id
   WHERE CASE p_view
           WHEN 'paid'      THEN o.status = 'paid'
           WHEN 'attention' THEN o.failure_reason IS NOT NULL AND o.status IN ('paid', 'created')
           WHEN 'failed'    THEN o.status = 'failed'
           WHEN 'refunded'  THEN o.status = 'refunded'
           WHEN 'unpaid'    THEN o.status IN ('created', 'expired')
           ELSE true END
     AND (p_search IS NULL OR p_search = ''
          OR u.email ILIKE '%' || p_search || '%' OR o.invoice_no ILIKE '%' || p_search || '%'
          OR o.provider_payment_id = p_search OR o.provider_order_id = p_search)
   ORDER BY coalesce(o.paid_at, o.created_at) DESC
   LIMIT least(greatest(p_limit, 1), 101) OFFSET greatest(p_offset, 0);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_orders(text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_orders(text, text, integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_mark_order_refunded(p_order uuid, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o orders%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF p_note IS NULL OR char_length(trim(p_note)) < 3 THEN
    RAISE EXCEPTION 'Write why, and the Razorpay refund id' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO o FROM orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0001'; END IF;
  IF o.status <> 'paid' THEN RAISE EXCEPTION 'Only a paid order can be refunded (this one is %)', o.status USING ERRCODE = 'P0001'; END IF;

  UPDATE orders SET status = 'refunded', refunded_at = now(), refunded_by = auth.uid(), refund_note = left(trim(p_note), 300)
   WHERE id = p_order;
  -- What it paid for stops. (A listing that went live keeps running to the end of its period unless paused by
  -- hand: the admin decides, because the owner may have had a reason.)
  UPDATE entitlements SET revoked_at = now() WHERE source_order_id = p_order AND revoked_at IS NULL;
  INSERT INTO admin_audit (admin_id, action, target_type, target_id, note)
  VALUES (auth.uid(), 'order_refunded', 'order', p_order,
          left(format('%s, Rs %s: %s', coalesce(o.invoice_no, o.id::text), o.amount_paise / 100.0, trim(p_note)), 500));
  RETURN jsonb_build_object('id', p_order, 'status', 'refunded', 'user_id', o.user_id, 'amount_paise', o.amount_paise);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_mark_order_refunded(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_mark_order_refunded(uuid, text) TO authenticated;

ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_action_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK (action IN (
  'suspend_user', 'restore_user', 'hide_listing', 'show_listing', 'report_status',
  'make_moderator', 'remove_moderator', 'export_data', 'appeal_granted', 'appeal_declined',
  'payment_approved', 'payment_rejected', 'payments_imported', 'feature_switched',
  'entitlement_granted', 'entitlement_revoked', 'order_refunded'));
ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_target_type_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_target_type_check CHECK (target_type IN ('user', 'listing', 'report', 'appeal', 'payment', 'feature', 'order'));
