-- 038_agreements.sql  (MASTER_PLAN.md step 3.2, part A; IMPLEMENTATION_PLAN.md §6.3)
-- Rent agreements made inside Relok: the deal room.
--
--   draft ──both accept the same terms_hash──▶ terms_locked ──fee settled──▶ ready
--   ready ──sent to the e-sign provider──▶ signing ──last signature (webhook)──▶ signed
--   any state before "signing" ──▶ cancelled
--
-- * Terms are one JSON object. terms_hash = sha256 of its canonical text (jsonb orders keys). Any edit clears both
--   acceptances, so nobody can sign terms the other side has not seen.
-- * The fee: each side pays agreement_share (Rs 249), or one side pays agreement_full (Rs 499), through the same
--   orders and signed webhook as every payment (migration 032). An admin can waive it (manual UPI, launch offers).
-- * Signing goes through lib/esign (Leegality, or a stand-in that is refused in production). Only the server's
--   service key records signatures (esign_record_signature).
-- * When the last party signs: status 'signed', and phone numbers / emails stop being hidden in the chat between
--   the two (conversations.contact_unlocked_at, migration 030).
-- * Leases longer than 11 months must be registered at a sub-registrar, so they are not offered online.
-- * Stamp duty is not charged yet: the rate is to be confirmed by a lawyer (MASTER_PLAN.md §7).
-- Behind the 'agreements' switch. Members read agreements they are a party to; all writes go through functions.

CREATE TABLE IF NOT EXISTS public.agreements (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Kept (links cleared) when an account or listing is deleted: a signed agreement is a record both sides may need.
  property_id        uuid REFERENCES public.properties(id) ON DELETE SET NULL,
  owner_id           uuid REFERENCES public.users(id) ON DELETE SET NULL,
  tenant_id          uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_by         uuid REFERENCES public.users(id) ON DELETE SET NULL,
  status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'terms_locked', 'ready', 'signing', 'signed', 'cancelled')),
  terms              jsonb NOT NULL,
  terms_hash         text NOT NULL,
  template_version   text NOT NULL DEFAULT 'gj-ll-2026-12-draft',
  fee_waived_by      uuid REFERENCES public.users(id) ON DELETE SET NULL,
  fee_waived_note    text,
  esign_provider     text CHECK (esign_provider IS NULL OR esign_provider IN ('stub', 'leegality')),
  esign_document_id  text UNIQUE,
  locked_at          timestamptz,
  ready_at           timestamptz,
  signed_at          timestamptz,
  cancelled_at       timestamptz,
  cancelled_by       uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (owner_id <> tenant_id)
);
CREATE INDEX IF NOT EXISTS idx_agreements_owner ON public.agreements (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agreements_tenant ON public.agreements (tenant_id, created_at DESC);
-- One open agreement per place and tenant.
CREATE UNIQUE INDEX IF NOT EXISTS idx_agreements_one_open ON public.agreements (property_id, tenant_id)
  WHERE status IN ('draft', 'terms_locked', 'ready', 'signing');

CREATE TABLE IF NOT EXISTS public.agreement_parties (
  agreement_id   uuid NOT NULL REFERENCES public.agreements(id) ON DELETE CASCADE,
  role           text NOT NULL CHECK (role IN ('owner', 'tenant')),
  user_id        uuid REFERENCES public.users(id) ON DELETE SET NULL,
  accepted_hash  text,
  accepted_at    timestamptz,
  signed_at      timestamptz,
  sign_ref       text,                -- the provider's signer reference
  PRIMARY KEY (agreement_id, role)
);

CREATE TABLE IF NOT EXISTS public.agreement_events (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agreement_id  uuid NOT NULL REFERENCES public.agreements(id) ON DELETE CASCADE,
  actor_id      uuid REFERENCES public.users(id) ON DELETE SET NULL,
  event         text NOT NULL,
  details       jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agreement_events ON public.agreement_events (agreement_id, id);

ALTER TABLE public.agreements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agreement_parties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agreement_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agreements, public.agreement_parties, public.agreement_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.agreements, public.agreement_parties, public.agreement_events TO authenticated;

CREATE OR REPLACE FUNCTION private.is_agreement_party(p_agreement uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM agreements WHERE id = p_agreement AND auth.uid() IN (owner_id, tenant_id))
$$;

DROP POLICY IF EXISTS agreements_select ON public.agreements;
CREATE POLICY agreements_select ON public.agreements FOR SELECT TO authenticated
  USING (auth.uid() IN (owner_id, tenant_id) OR public.is_admin());
DROP POLICY IF EXISTS agreement_parties_select ON public.agreement_parties;
CREATE POLICY agreement_parties_select ON public.agreement_parties FOR SELECT TO authenticated
  USING (private.is_agreement_party(agreement_id) OR public.is_admin());
DROP POLICY IF EXISTS agreement_events_select ON public.agreement_events;
CREATE POLICY agreement_events_select ON public.agreement_events FOR SELECT TO authenticated
  USING (private.is_agreement_party(agreement_id) OR public.is_admin());

-- ---------------------------------------------------------------------------
-- Terms
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.terms_hash(p jsonb) RETURNS text
LANGUAGE sql IMMUTABLE AS $$ SELECT encode(sha256(convert_to(p::text, 'UTF8')), 'hex') $$;

-- Checks the shape and limits of the terms. Raises a plain-language error.
CREATE OR REPLACE FUNCTION private.check_terms(t jsonb) RETURNS void
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE k text;
BEGIN
  IF jsonb_typeof(t) <> 'object' THEN RAISE EXCEPTION 'Terms must be an object' USING ERRCODE = 'P0001'; END IF;
  FOR k IN SELECT jsonb_object_keys(t) LOOP
    IF k NOT IN ('rent', 'deposit', 'maintenance', 'start_date', 'months', 'notice_days', 'lock_in_months', 'rent_due_day',
                 'escalation_pct', 'occupants', 'furnishing', 'extra_clauses', 'owner_address', 'tenant_address') THEN
      RAISE EXCEPTION 'Unknown term: %', k USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  IF coalesce((t ->> 'rent')::numeric, 0) NOT BETWEEN 500 AND 1000000 THEN RAISE EXCEPTION 'Rent must be Rs 500 to Rs 10,00,000' USING ERRCODE = 'P0001'; END IF;
  IF coalesce((t ->> 'deposit')::numeric, -1) NOT BETWEEN 0 AND 10000000 THEN RAISE EXCEPTION 'Enter the deposit (0 if none)' USING ERRCODE = 'P0001'; END IF;
  IF coalesce((t ->> 'months')::int, 0) NOT BETWEEN 1 AND 11 THEN
    RAISE EXCEPTION 'Online agreements are 1 to 11 months. Longer leases must be registered at the sub-registrar.' USING ERRCODE = 'P0001';
  END IF;
  IF (t ->> 'start_date') IS NULL OR (t ->> 'start_date')::date NOT BETWEEN current_date - 30 AND current_date + 120 THEN
    RAISE EXCEPTION 'The start date must be within the next 4 months' USING ERRCODE = 'P0001';
  END IF;
  IF coalesce((t ->> 'notice_days')::int, 30) NOT BETWEEN 0 AND 90 THEN RAISE EXCEPTION 'Notice is 0 to 90 days' USING ERRCODE = 'P0001'; END IF;
  IF coalesce((t ->> 'lock_in_months')::int, 0) NOT BETWEEN 0 AND (t ->> 'months')::int THEN RAISE EXCEPTION 'Lock-in cannot be longer than the agreement' USING ERRCODE = 'P0001'; END IF;
  IF coalesce((t ->> 'rent_due_day')::int, 5) NOT BETWEEN 1 AND 28 THEN RAISE EXCEPTION 'Rent due day is 1 to 28' USING ERRCODE = 'P0001'; END IF;
  IF coalesce((t ->> 'escalation_pct')::numeric, 0) NOT BETWEEN 0 AND 15 THEN RAISE EXCEPTION 'Yearly increase is 0 to 15%%' USING ERRCODE = 'P0001'; END IF;
  IF coalesce((t ->> 'occupants')::int, 1) NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Occupants are 1 to 20' USING ERRCODE = 'P0001'; END IF;
  IF char_length(coalesce(t ->> 'furnishing', '')) > 1000 OR char_length(coalesce(t ->> 'extra_clauses', '')) > 2000
     OR char_length(coalesce(t ->> 'owner_address', '')) > 300 OR char_length(coalesce(t ->> 'tenant_address', '')) > 300 THEN
    RAISE EXCEPTION 'A text field is too long' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.agreement_log(p_agreement uuid, p_event text, p_details jsonb DEFAULT NULL) RETURNS void
LANGUAGE sql AS $$ INSERT INTO public.agreement_events (agreement_id, actor_id, event, details) VALUES (p_agreement, auth.uid(), p_event, p_details) $$;

-- Either side starts one, from a listing where the tenant had a visit or a conversation with the owner.
CREATE OR REPLACE FUNCTION public.start_agreement(p_property uuid, p_tenant uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  me uuid := auth.uid();
  prop properties%ROWTYPE;
  tenant uuid;
  t jsonb;
  new_id uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_on('agreements') THEN RAISE EXCEPTION 'Online agreements are not open yet.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO prop FROM properties WHERE id = p_property AND status <> 'deleted';
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found' USING ERRCODE = 'P0001'; END IF;
  tenant := CASE WHEN me = prop.owner_id THEN p_tenant ELSE me END;
  IF tenant IS NULL OR tenant = prop.owner_id THEN RAISE EXCEPTION 'Choose the tenant' USING ERRCODE = 'P0001'; END IF;

  -- They must actually have dealt with each other here: a visit, or a conversation about this listing.
  IF NOT EXISTS (SELECT 1 FROM visits v WHERE v.property_id = p_property AND v.tenant_id = tenant AND v.status IN ('confirmed', 'done'))
     AND NOT EXISTS (SELECT 1 FROM conversations c
                       JOIN conversation_participants a ON a.conversation_id = c.id AND a.user_id = tenant
                       JOIN conversation_participants b ON b.conversation_id = c.id AND b.user_id = prop.owner_id
                      WHERE c.property_id = p_property) THEN
    RAISE EXCEPTION 'Start an agreement after a visit or a chat about this place.' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM agreements WHERE property_id = p_property AND tenant_id = tenant AND status IN ('draft', 'terms_locked', 'ready', 'signing')) THEN
    RAISE EXCEPTION 'There is already an open agreement for this place' USING ERRCODE = 'P0001';
  END IF;

  t := jsonb_build_object('rent', prop.monthly_rent, 'deposit', coalesce(prop.security_deposit, 0), 'maintenance', coalesce(prop.maintenance_fee, 0),
                          'start_date', greatest(current_date + 7, coalesce(prop.available_from, current_date + 7))::text,
                          'months', 11, 'notice_days', 30, 'lock_in_months', 0, 'rent_due_day', 5, 'escalation_pct', 0, 'occupants', 1);
  INSERT INTO agreements (property_id, owner_id, tenant_id, created_by, terms, terms_hash)
  VALUES (p_property, prop.owner_id, tenant, me, t, private.terms_hash(t)) RETURNING id INTO new_id;
  INSERT INTO agreement_parties (agreement_id, role, user_id) VALUES (new_id, 'owner', prop.owner_id), (new_id, 'tenant', tenant);
  PERFORM private.agreement_log(new_id, 'started');
  RETURN new_id;
END;
$$;

-- Edit the terms (draft only). Clears both acceptances.
CREATE OR REPLACE FUNCTION public.update_agreement_terms(p_agreement uuid, p_terms jsonb)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE a agreements%ROWTYPE; h text;
BEGIN
  SELECT * INTO a FROM agreements WHERE id = p_agreement FOR UPDATE;
  IF NOT FOUND OR auth.uid() NOT IN (a.owner_id, a.tenant_id) THEN RAISE EXCEPTION 'Agreement not found' USING ERRCODE = 'P0001'; END IF;
  IF a.status <> 'draft' THEN RAISE EXCEPTION 'The terms are locked. Cancel and start again to change them.' USING ERRCODE = 'P0001'; END IF;
  PERFORM private.check_terms(p_terms);
  h := private.terms_hash(p_terms);
  IF h = a.terms_hash THEN RETURN h; END IF;
  UPDATE agreements SET terms = p_terms, terms_hash = h, updated_at = now() WHERE id = p_agreement;
  UPDATE agreement_parties SET accepted_hash = NULL, accepted_at = NULL WHERE agreement_id = p_agreement;
  PERFORM private.agreement_log(p_agreement, 'terms_changed', jsonb_build_object('hash', h));
  RETURN h;
END;
$$;

-- Accept exactly the version you saw. When both accept the same one, the terms lock.
CREATE OR REPLACE FUNCTION public.accept_agreement_terms(p_agreement uuid, p_hash text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE a agreements%ROWTYPE; all_accepted boolean;
BEGIN
  SELECT * INTO a FROM agreements WHERE id = p_agreement FOR UPDATE;
  IF NOT FOUND OR auth.uid() NOT IN (a.owner_id, a.tenant_id) THEN RAISE EXCEPTION 'Agreement not found' USING ERRCODE = 'P0001'; END IF;
  IF a.status <> 'draft' THEN RAISE EXCEPTION 'This agreement is already %', a.status USING ERRCODE = 'P0001'; END IF;
  IF p_hash IS DISTINCT FROM a.terms_hash THEN
    RAISE EXCEPTION 'The terms changed while you were reading. Check them again.' USING ERRCODE = 'P0001';
  END IF;
  PERFORM private.check_terms(a.terms);
  IF coalesce(a.terms ->> 'owner_address', '') = '' OR coalesce(a.terms ->> 'tenant_address', '') = '' THEN
    RAISE EXCEPTION 'Both permanent addresses are needed before accepting' USING ERRCODE = 'P0001';
  END IF;
  UPDATE agreement_parties SET accepted_hash = p_hash, accepted_at = now() WHERE agreement_id = p_agreement AND user_id = auth.uid();
  PERFORM private.agreement_log(p_agreement, 'terms_accepted', jsonb_build_object('hash', p_hash));
  SELECT bool_and(coalesce(accepted_hash = a.terms_hash, false)) INTO all_accepted FROM agreement_parties WHERE agreement_id = p_agreement;
  IF all_accepted THEN
    UPDATE agreements SET status = 'terms_locked', locked_at = now(), updated_at = now() WHERE id = p_agreement;
    PERFORM private.agreement_log(p_agreement, 'terms_locked');
    RETURN 'terms_locked';
  END IF;
  RETURN 'draft';
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_agreement(p_agreement uuid, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE a agreements%ROWTYPE;
BEGIN
  SELECT * INTO a FROM agreements WHERE id = p_agreement FOR UPDATE;
  IF NOT FOUND OR auth.uid() NOT IN (a.owner_id, a.tenant_id) THEN RAISE EXCEPTION 'Agreement not found' USING ERRCODE = 'P0001'; END IF;
  IF a.status NOT IN ('draft', 'terms_locked', 'ready') THEN
    RAISE EXCEPTION 'An agreement that is out for signing or signed cannot be cancelled here. Write to support.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE agreements SET status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), updated_at = now() WHERE id = p_agreement;
  PERFORM private.agreement_log(p_agreement, 'cancelled', jsonb_build_object('note', left(p_note, 300)));
END;
$$;

-- ---------------------------------------------------------------------------
-- The fee
-- ---------------------------------------------------------------------------
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_subject_type_check;
ALTER TABLE public.products ADD CONSTRAINT products_subject_type_check CHECK (subject_type IN ('listing', 'user', 'agreement', 'none'));
UPDATE public.products SET subject_type = 'agreement', active = true, updated_at = now() WHERE code IN ('agreement_share', 'agreement_full');

-- Settled when one party paid agreement_full, or both paid agreement_share, or an admin waived the fee.
CREATE OR REPLACE FUNCTION private.agreement_fee_settled(p_agreement uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM agreements WHERE id = p_agreement AND fee_waived_by IS NOT NULL)
      OR EXISTS (SELECT 1 FROM orders WHERE subject_id = p_agreement AND product_code = 'agreement_full' AND status = 'paid')
      OR (SELECT count(DISTINCT o.user_id) FROM orders o JOIN agreements a ON a.id = o.subject_id
           WHERE o.subject_id = p_agreement AND o.product_code = 'agreement_share' AND o.status = 'paid'
             AND o.user_id IN (a.owner_id, a.tenant_id)) = 2
$$;

CREATE OR REPLACE FUNCTION private.agreement_maybe_ready(p_agreement uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF private.agreement_fee_settled(p_agreement) THEN
    UPDATE agreements SET status = 'ready', ready_at = now(), updated_at = now() WHERE id = p_agreement AND status = 'terms_locked';
    IF FOUND THEN INSERT INTO agreement_events (agreement_id, event) VALUES (p_agreement, 'fee_settled'); END IF;
  END IF;
END;
$$;

-- A member's order for their share (Rs 249) or the whole fee (Rs 499). Same rules as create_order (migration 032).
CREATE OR REPLACE FUNCTION public.create_agreement_order(p_agreement uuid, p_full boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  me uuid := auth.uid();
  a agreements%ROWTYPE;
  prod products%ROWTYPE;
  o orders%ROWTYPE;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_on('billing_gateway') THEN RAISE EXCEPTION 'Online payments are not switched on yet.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO a FROM agreements WHERE id = p_agreement;
  IF NOT FOUND OR me NOT IN (a.owner_id, a.tenant_id) THEN RAISE EXCEPTION 'Agreement not found' USING ERRCODE = 'P0001'; END IF;
  IF a.status <> 'terms_locked' THEN RAISE EXCEPTION 'The fee is paid once both sides have accepted the terms.' USING ERRCODE = 'P0001'; END IF;
  IF private.agreement_fee_settled(p_agreement) THEN RAISE EXCEPTION 'The fee is already paid.' USING ERRCODE = 'P0001'; END IF;
  IF NOT p_full AND EXISTS (SELECT 1 FROM orders WHERE subject_id = p_agreement AND user_id = me AND product_code = 'agreement_share' AND status = 'paid') THEN
    RAISE EXCEPTION 'You have paid your share. Waiting for the other side.' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO prod FROM products WHERE code = CASE WHEN p_full THEN 'agreement_full' ELSE 'agreement_share' END AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'This is not on sale.' USING ERRCODE = 'P0001'; END IF;

  SELECT * INTO o FROM orders WHERE user_id = me AND product_code = prod.code AND subject_id = p_agreement
     AND status = 'created' AND created_at > now() - interval '30 minutes' ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO orders (user_id, product_code, subject_id, amount_paise, gst_paise)
    VALUES (me, prod.code, p_agreement, prod.price_paise, round(prod.price_paise * prod.gst_rate_bp / (10000.0 + prod.gst_rate_bp))::integer)
    RETURNING * INTO o;
  END IF;
  RETURN jsonb_build_object('id', o.id, 'product', prod.code, 'name', prod.name, 'amount_paise', o.amount_paise, 'provider_order_id', o.provider_order_id);
END;
$$;

-- When an agreement order is paid (webhook), move the agreement on.
CREATE OR REPLACE FUNCTION public.orders_agreement_paid()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
BEGIN
  IF NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' AND NEW.product_code IN ('agreement_share', 'agreement_full') THEN
    INSERT INTO agreement_events (agreement_id, actor_id, event, details)
    VALUES (NEW.subject_id, NEW.user_id, 'fee_paid', jsonb_build_object('product', NEW.product_code, 'order', NEW.id));
    PERFORM private.agreement_maybe_ready(NEW.subject_id);
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS orders_agreement_paid ON public.orders;
CREATE TRIGGER orders_agreement_paid AFTER UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_agreement_paid();

-- Admin: waive the fee (paid by UPI outside the gateway, or a launch offer). Two-step verification, audited.
CREATE OR REPLACE FUNCTION public.admin_waive_agreement_fee(p_agreement uuid, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF p_note IS NULL OR char_length(trim(p_note)) < 3 THEN RAISE EXCEPTION 'Write why' USING ERRCODE = 'P0001'; END IF;
  UPDATE agreements SET fee_waived_by = auth.uid(), fee_waived_note = left(trim(p_note), 300), updated_at = now()
   WHERE id = p_agreement AND status = 'terms_locked';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only an agreement with locked terms can have its fee waived' USING ERRCODE = 'P0001'; END IF;
  PERFORM private.agreement_log(p_agreement, 'fee_waived', jsonb_build_object('note', left(trim(p_note), 300)));
  PERFORM private.agreement_maybe_ready(p_agreement);
  INSERT INTO admin_audit (admin_id, action, target_type, target_id, note)
  VALUES (auth.uid(), 'agreement_fee_waived', 'agreement', p_agreement, left(trim(p_note), 500));
END;
$$;

ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_action_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK (action IN (
  'suspend_user', 'restore_user', 'hide_listing', 'show_listing', 'report_status',
  'make_moderator', 'remove_moderator', 'export_data', 'appeal_granted', 'appeal_declined',
  'payment_approved', 'payment_rejected', 'payments_imported', 'feature_switched',
  'entitlement_granted', 'entitlement_revoked', 'order_refunded', 'agreement_fee_waived'));
ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_target_type_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_target_type_check CHECK (target_type IN ('user', 'listing', 'report', 'appeal', 'payment', 'feature', 'order', 'agreement'));

-- ---------------------------------------------------------------------------
-- Signing (server only: the service key, from the e-sign webhook or the dev stand-in)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.esign_mark_sent(p_agreement uuid, p_provider text, p_document text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE agreements SET status = 'signing', esign_provider = p_provider, esign_document_id = p_document, updated_at = now()
   WHERE id = p_agreement AND status = 'ready';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only a ready agreement can be sent for signing' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO agreement_events (agreement_id, event, details) VALUES (p_agreement, 'sent_for_signing', jsonb_build_object('provider', p_provider));
END;
$$;

-- Idempotent. When the last party signs: signed, and the chat between the two stops hiding contact details.
CREATE OR REPLACE FUNCTION public.esign_record_signature(p_document text, p_role text, p_sign_ref text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a agreements%ROWTYPE; remaining int;
BEGIN
  SELECT * INTO a FROM agreements WHERE esign_document_id = p_document FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'unknown_document'); END IF;
  IF a.status = 'signed' THEN RETURN jsonb_build_object('outcome', 'already_signed', 'agreement_id', a.id); END IF;
  IF a.status <> 'signing' THEN RETURN jsonb_build_object('outcome', 'not_signing', 'agreement_id', a.id); END IF;
  UPDATE agreement_parties SET signed_at = coalesce(signed_at, now()), sign_ref = coalesce(sign_ref, left(p_sign_ref, 200))
   WHERE agreement_id = a.id AND role = p_role;
  IF NOT FOUND THEN RETURN jsonb_build_object('outcome', 'unknown_role'); END IF;
  INSERT INTO agreement_events (agreement_id, event, details) VALUES (a.id, 'signed', jsonb_build_object('role', p_role));

  SELECT count(*) INTO remaining FROM agreement_parties WHERE agreement_id = a.id AND signed_at IS NULL;
  IF remaining = 0 THEN
    UPDATE agreements SET status = 'signed', signed_at = now(), updated_at = now() WHERE id = a.id;
    UPDATE conversations c SET contact_unlocked_at = coalesce(c.contact_unlocked_at, now())
     WHERE EXISTS (SELECT 1 FROM conversation_participants x WHERE x.conversation_id = c.id AND x.user_id = a.owner_id)
       AND EXISTS (SELECT 1 FROM conversation_participants y WHERE y.conversation_id = c.id AND y.user_id = a.tenant_id);
    INSERT INTO agreement_events (agreement_id, event) VALUES (a.id, 'completed');
    RETURN jsonb_build_object('outcome', 'completed', 'agreement_id', a.id, 'owner_id', a.owner_id, 'tenant_id', a.tenant_id);
  END IF;
  RETURN jsonb_build_object('outcome', 'signed', 'agreement_id', a.id, 'remaining', remaining);
END;
$$;

REVOKE ALL ON FUNCTION public.start_agreement(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_agreement_terms(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.accept_agreement_terms(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_agreement(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_agreement_order(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_waive_agreement_fee(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.esign_mark_sent(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.esign_record_signature(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_agreement(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_agreement_terms(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_agreement_terms(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_agreement(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_agreement_order(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_waive_agreement_fee(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.esign_mark_sent(uuid, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.esign_record_signature(text, text, text) TO service_role;

-- ---------------------------------------------------------------------------
-- The agreement must name the premises: once an agreement is ready to sign (fee settled) or signed, both of its
-- parties can read the exact address. Logged once a day with reason 'agreement'.
-- ---------------------------------------------------------------------------
ALTER TABLE public.address_reveals DROP CONSTRAINT IF EXISTS address_reveals_reason_check;
ALTER TABLE public.address_reveals ADD CONSTRAINT address_reveals_reason_check CHECK (reason IN ('staff', 'visit', 'agreement'));

CREATE OR REPLACE FUNCTION public.listing_location(p_property_id uuid)
RETURNS TABLE (address text, latitude double precision, longitude double precision)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  p record;
  why text;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  SELECT pr.owner_id, pr.address, pr.latitude, pr.longitude INTO p
    FROM properties pr WHERE pr.id = p_property_id AND pr.status <> 'deleted';
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF p.owner_id = me THEN
    RETURN QUERY SELECT p.address, p.latitude, p.longitude;
    RETURN;
  END IF;

  IF public.is_staff() THEN
    INSERT INTO address_reveals (property_id, viewer_id, reason) VALUES (p_property_id, me, 'staff');
    RETURN QUERY SELECT p.address, p.latitude, p.longitude;
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM agreements a WHERE a.property_id = p_property_id AND a.tenant_id = me AND a.status IN ('ready', 'signing', 'signed')) THEN
    why := 'agreement';
  ELSIF EXISTS (SELECT 1 FROM visits v
                 WHERE v.property_id = p_property_id AND v.tenant_id = me AND v.status = 'confirmed' AND v.kind = 'in_person'
                   AND now() BETWEEN v.starts_at - interval '3 hours' AND v.starts_at + interval '24 hours') THEN
    why := 'visit';
  ELSE
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM address_reveals WHERE property_id = p_property_id AND viewer_id = me AND reason = why
                   AND created_at > now() - interval '1 day') THEN
    INSERT INTO address_reveals (property_id, viewer_id, reason) VALUES (p_property_id, me, why);
  END IF;
  RETURN QUERY SELECT p.address, p.latitude, p.longitude;
END;
$$;
REVOKE ALL ON FUNCTION public.listing_location(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listing_location(uuid) TO authenticated;
