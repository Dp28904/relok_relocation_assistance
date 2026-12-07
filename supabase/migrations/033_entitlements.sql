-- 033_entitlements.sql  (MASTER_PLAN.md step 2.1, IMPLEMENTATION_PLAN.md D2/D3)
-- What a member has bought and until when, kept apart from their role and plan.
--   entitlements            one row per grant: kind ('featured', 'priority', 'listing_live', …), what it is for
--                           (a listing or the user), from/until, and the order that paid for it.
--   has_entitlement(kind, subject)  true while a grant is valid. Features check this, never client input.
--
-- Only mark_order_paid() (from the signed payment webhook) and grant_entitlement_admin() (an admin with two-step
-- verification, audited) create grants. Members can read their own.
-- Note: 032 calls private.grant_entitlement(); plpgsql resolves it at run time, so defining it here is fine.

CREATE TABLE IF NOT EXISTS public.entitlements (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind ~ '^[a-z_]{3,30}$'),
  subject_type     text NOT NULL CHECK (subject_type IN ('listing', 'user', 'none')),
  subject_id       uuid,
  source_order_id  uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  granted_by       uuid REFERENCES public.users(id) ON DELETE SET NULL,   -- set when an admin granted it
  valid_from       timestamptz NOT NULL DEFAULT now(),
  valid_until      timestamptz NOT NULL,
  revoked_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until > valid_from)
);
CREATE INDEX IF NOT EXISTS idx_entitlements_lookup ON public.entitlements (kind, subject_id, valid_until) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_entitlements_user ON public.entitlements (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_entitlements_one_per_order ON public.entitlements (source_order_id) WHERE source_order_id IS NOT NULL;

ALTER TABLE public.entitlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.entitlements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.entitlements TO authenticated;
DROP POLICY IF EXISTS entitlements_select_own_or_admin ON public.entitlements;
CREATE POLICY entitlements_select_own_or_admin ON public.entitlements
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin());

-- Buying the same thing again extends it from the current end, so paying early never loses days.
CREATE OR REPLACE FUNCTION private.grant_entitlement(
  p_user uuid, p_kind text, p_subject_type text, p_subject uuid, p_order uuid, p_days integer, p_admin uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  start_at timestamptz;
  new_id uuid;
BEGIN
  SELECT greatest(now(), max(valid_until)) INTO start_at
    FROM entitlements
   WHERE kind = p_kind AND subject_id IS NOT DISTINCT FROM p_subject AND revoked_at IS NULL AND valid_until > now();
  start_at := coalesce(start_at, now());
  INSERT INTO entitlements (user_id, kind, subject_type, subject_id, source_order_id, granted_by, valid_from, valid_until)
  VALUES (p_user, p_kind, p_subject_type, p_subject, p_order, p_admin, start_at, start_at + make_interval(days => p_days))
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.has_entitlement(p_kind text, p_subject uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM entitlements
                  WHERE kind = p_kind AND subject_id = p_subject AND revoked_at IS NULL
                    AND valid_from <= now() AND valid_until > now())
$$;
REVOKE ALL ON FUNCTION public.has_entitlement(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_entitlement(text, uuid) TO authenticated, service_role;

-- Admin: give something for free (support, launch offers) or take it back. Two-step verification and audited.
CREATE OR REPLACE FUNCTION public.grant_entitlement_admin(p_user uuid, p_kind text, p_subject uuid, p_days integer, p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE new_id uuid; stype text;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 400 THEN RAISE EXCEPTION 'Days must be 1 to 400' USING ERRCODE = 'P0001'; END IF;
  IF p_kind NOT IN ('featured', 'priority', 'spotlight', 'listing_live') THEN RAISE EXCEPTION 'Unknown kind' USING ERRCODE = 'P0001'; END IF;
  stype := CASE WHEN p_kind = 'priority' THEN 'user' ELSE 'listing' END;
  IF stype = 'listing' AND NOT EXISTS (SELECT 1 FROM properties WHERE id = p_subject AND owner_id = p_user) THEN
    RAISE EXCEPTION 'That listing does not belong to this member' USING ERRCODE = 'P0001';
  END IF;
  new_id := private.grant_entitlement(p_user, p_kind, stype, CASE WHEN stype = 'user' THEN p_user ELSE p_subject END, NULL, p_days, auth.uid());
  INSERT INTO admin_audit (admin_id, action, target_type, target_id, note)
  VALUES (auth.uid(), 'entitlement_granted', 'user', p_user, left(format('%s for %s days: %s', p_kind, p_days, coalesce(p_note, '')), 500));
  RETURN new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_entitlement_admin(p_id uuid, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u uuid;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  UPDATE entitlements SET revoked_at = now() WHERE id = p_id AND revoked_at IS NULL RETURNING user_id INTO u;
  IF u IS NULL THEN RAISE EXCEPTION 'Not found' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO admin_audit (admin_id, action, target_type, target_id, note)
  VALUES (auth.uid(), 'entitlement_revoked', 'user', u, left(coalesce(p_note, ''), 500));
END;
$$;

REVOKE ALL ON FUNCTION public.grant_entitlement_admin(uuid, text, uuid, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revoke_entitlement_admin(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grant_entitlement_admin(uuid, text, uuid, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_entitlement_admin(uuid, text) TO authenticated;

ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_action_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK (action IN (
  'suspend_user', 'restore_user', 'hide_listing', 'show_listing', 'report_status',
  'make_moderator', 'remove_moderator', 'export_data', 'appeal_granted', 'appeal_declined',
  'payment_approved', 'payment_rejected', 'payments_imported', 'feature_switched',
  'entitlement_granted', 'entitlement_revoked'));
