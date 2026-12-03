-- 025_paid_listings.sql
-- Paid listings for owners, with no payment gateway.
--
--   * An owner's FIRST listing is free for 30 days. After that every listing, including the first,
--     costs Rs 49 per 30 days. Tenants who post the place they live in (to find a flatmate) stay free,
--     capped at one at a time.
--   * The owner pays to the platform's own UPI ID, types the 12-digit UTR, and an admin approves the
--     payment by matching it to the bank. Approval makes the listing live for 30 days.
--   * It all sits behind ONE switch, private.app_settings 'billing' = 'on' | 'off' (default off), so
--     nothing changes until it is switched on.
--
-- WHY THE RULES ARE IN THE DATABASE: the browser talks to Postgres directly under Row Level Security.
-- An owner could insert a row (status defaults to 'active'), PATCH status back to 'active', call
-- restore_property() or set_listing_lifecycle('renew'). A check in the app alone would be a suggestion.
-- Every path that makes a listing live passes through the triggers below.
--
-- Settings (all optional; set them after deploying, see docs/DEPLOYMENT.md):
--   insert into private.app_settings values ('billing', 'on')
--     on conflict (key) do update set value = excluded.value;
--   ... 'listing_price_paise' (default 4900), 'listing_period_days' (default 30),
--       'upi_id' (your UPI ID), 'upi_payee_name' (name shown to owners).

-- ---------------------------------------------------------------------------
-- 1. Settings helpers (the private schema has no grants: only the functions below can read them)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.setting(k text) RETURNS text
LANGUAGE sql STABLE AS $$ SELECT value FROM private.app_settings WHERE key = k $$;

CREATE OR REPLACE FUNCTION private.billing_on() RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT coalesce(private.setting('billing'), 'off') = 'on' $$;

CREATE OR REPLACE FUNCTION private.billing_price_paise() RETURNS integer
LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(private.setting('listing_price_paise'), '')::integer, 4900) $$;

CREATE OR REPLACE FUNCTION private.billing_period_days() RETURNS integer
LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(private.setting('listing_period_days'), '')::integer, 30) $$;

-- ---------------------------------------------------------------------------
-- 2. Listings: who posted it (set by the server, never by the client) and "payment needed"
-- ---------------------------------------------------------------------------
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS posted_kind   text NOT NULL DEFAULT 'owner' CHECK (posted_kind IN ('owner', 'tenant')),
  ADD COLUMN IF NOT EXISTS needs_payment boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.properties.posted_kind   IS 'owner = billable; tenant = a member listing the place they live in (free, one at a time). Derived from details.postedBy by trigger and frozen.';
COMMENT ON COLUMN public.properties.needs_payment IS 'True while a billable listing is waiting for its Rs payment (new second listing, or the paid period ended).';

-- Existing rows: derive the kind from what was posted.
UPDATE public.properties SET posted_kind = 'tenant' WHERE details ->> 'postedBy' = 'tenant' AND posted_kind <> 'tenant';

-- ---------------------------------------------------------------------------
-- 3. Payments (written only by the functions below; nobody has direct write access)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.listing_payments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Kept (owner cleared) if an account is deleted: payment records are needed for accounts and tax.
  owner_id      uuid REFERENCES public.users(id) ON DELETE SET NULL,
  property_id   uuid REFERENCES public.properties(id) ON DELETE SET NULL,
  amount_paise  integer NOT NULL CHECK (amount_paise > 0),
  reference     text NOT NULL UNIQUE,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted', 'approved', 'rejected', 'expired', 'cancelled')),
  utr           text CHECK (utr IS NULL OR utr ~ '^[0-9]{12}$'),
  submitted_at  timestamptz,
  decided_by    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  decided_at    timestamptz,
  decision_note text CHECK (decision_note IS NULL OR char_length(decision_note) <= 300),
  created_at    timestamptz NOT NULL DEFAULT now()
);
-- One open payment per listing, and one use per UTR: the same bank reference cannot pay for two listings.
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_one_open_per_listing ON public.listing_payments (property_id) WHERE status IN ('pending', 'submitted');
CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_utr_once ON public.listing_payments (utr) WHERE utr IS NOT NULL AND status IN ('submitted', 'approved');
CREATE INDEX IF NOT EXISTS idx_payments_status_created ON public.listing_payments (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_owner ON public.listing_payments (owner_id, created_at DESC);

ALTER TABLE public.listing_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "payments_select_own_or_admin" ON public.listing_payments;
CREATE POLICY "payments_select_own_or_admin" ON public.listing_payments
  FOR SELECT TO authenticated USING (owner_id = auth.uid() OR public.is_admin());
REVOKE ALL ON public.listing_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.listing_payments TO authenticated;

ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_action_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK (action IN (
  'suspend_user', 'restore_user', 'hide_listing', 'show_listing', 'report_status',
  'make_moderator', 'remove_moderator', 'export_data', 'appeal_granted', 'appeal_declined',
  'payment_approved', 'payment_rejected', 'payments_imported'));
ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_target_type_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_target_type_check CHECK (target_type IN ('user', 'listing', 'report', 'appeal', 'payment'));

-- ---------------------------------------------------------------------------
-- 4. The gate: triggers on properties
-- ---------------------------------------------------------------------------
-- True when the current transaction approved a payment for this listing. The approval function writes
-- the payment as 'approved' (decided_at = now()) BEFORE it touches the listing, and an owner cannot
-- write payments, so this cannot be forged from the API.
CREATE OR REPLACE FUNCTION private.payment_just_approved(p_property uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM public.listing_payments
                 WHERE property_id = p_property AND status = 'approved' AND decided_at = now())
$$;

-- BEFORE INSERT. Whatever the client sent, the server-owned columns are set here.
CREATE OR REPLACE FUNCTION public.properties_billing_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
BEGIN
  NEW.posted_kind := CASE WHEN NEW.details ->> 'postedBy' = 'tenant' THEN 'tenant' ELSE 'owner' END;

  -- The service key and the SQL editor (seed data, support) are trusted.
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;

  NEW.last_confirmed_at := now();
  NEW.renew_reminded_at := NULL;
  NEW.auto_paused_at    := NULL;
  NEW.filled_at         := NULL;
  NEW.needs_payment     := false;

  IF NOT private.billing_on() THEN RETURN NEW; END IF;

  IF NEW.posted_kind = 'tenant' THEN
    -- Free, but one at a time, and not for someone who lists places as an owner: otherwise an owner
    -- could post a flat as "I live here" to skip the fee.
    IF EXISTS (SELECT 1 FROM properties WHERE owner_id = NEW.owner_id AND posted_kind = 'owner' AND status <> 'deleted') THEN
      RAISE EXCEPTION 'You list places as an owner, so list this one as "I own it" too.' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM properties WHERE owner_id = NEW.owner_id AND posted_kind = 'tenant' AND status <> 'deleted') THEN
      RAISE EXCEPTION 'You can have one "I live here" listing at a time. Delete the old one first, or list it as "I own it".'
        USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  -- Owner listing: the first one EVER is free (deleted listings still count, so delete-and-repost
  -- cannot win a second free one). Every later one waits for its payment.
  IF EXISTS (SELECT 1 FROM properties WHERE owner_id = NEW.owner_id AND posted_kind = 'owner') THEN
    NEW.status := 'paused';
    NEW.needs_payment := true;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.properties_billing_insert() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS properties_billing_insert ON public.properties;
CREATE TRIGGER properties_billing_insert BEFORE INSERT ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.properties_billing_insert();

-- BEFORE UPDATE. A billable listing can only become live again inside the period already paid for
-- (or free), or in the same transaction that approved its payment.
CREATE OR REPLACE FUNCTION public.properties_billing_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;       -- service key / SQL editor
  IF NOT private.billing_on() THEN RETURN NEW; END IF;

  -- Who posted it cannot be changed afterwards: it decides whether the listing is billable.
  IF (NEW.details ->> 'postedBy') IS DISTINCT FROM (OLD.details ->> 'postedBy') THEN
    RAISE EXCEPTION 'Who posted a listing cannot be changed. Delete it and post again.' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.status = 'active' AND OLD.status IS DISTINCT FROM 'active' AND NEW.posted_kind = 'owner' THEN
    IF private.payment_just_approved(NEW.id) THEN RETURN NEW; END IF;
    IF OLD.status = 'paused'
       AND NOT OLD.needs_payment
       AND OLD.last_confirmed_at + make_interval(days => private.billing_period_days()) > now() THEN
      RETURN NEW;                                       -- resuming inside a period already paid for (or free)
    END IF;
    RAISE EXCEPTION 'This listing needs a payment of Rs % to go live.', private.billing_price_paise() / 100
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.properties_billing_update() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS properties_billing_update ON public.properties;
CREATE TRIGGER properties_billing_update BEFORE UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.properties_billing_update();

-- Resuming used to reset the 30-day clock for free (a free renewal by pause then resume). For a billable
-- listing with billing on, only an approved payment starts a new period; resuming keeps the end date.
CREATE OR REPLACE FUNCTION public.reset_listing_freshness()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
BEGIN
  IF NEW.status = 'active' AND OLD.status IS DISTINCT FROM 'active' THEN
    IF private.billing_on() AND NEW.posted_kind = 'owner' AND auth.uid() IS NOT NULL
       AND NOT private.payment_just_approved(NEW.id) THEN
      NEW.filled_at := NULL;                            -- back on the market, but the period does not restart
    ELSE
      NEW.last_confirmed_at := now();
      NEW.renew_reminded_at := NULL;
      NEW.auto_paused_at    := NULL;
      NEW.filled_at         := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Nothing in the app calls these; restore_property would bring a deleted listing back for free.
REVOKE EXECUTE ON FUNCTION public.restore_property(uuid) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. What the owner and the app can ask
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_billing()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, private AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'enabled',             private.billing_on(),
    'price_paise',         private.billing_price_paise(),
    'period_days',         private.billing_period_days(),
    'free_slot_available', NOT EXISTS (SELECT 1 FROM properties WHERE owner_id = uid AND posted_kind = 'owner'),
    'upi_id',              nullif(private.setting('upi_id'), ''),
    'payee_name',          coalesce(nullif(private.setting('upi_payee_name'), ''), 'Relok')
  );
END;
$$;
REVOKE ALL ON FUNCTION public.my_billing() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_billing() TO authenticated;

-- Owner: start (or fetch) the payment for a listing that needs one.
CREATE OR REPLACE FUNCTION public.start_listing_payment(p_property_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  uid uuid := auth.uid();
  prop properties%ROWTYPE;
  pay listing_payments%ROWTYPE;
  due boolean;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT private.billing_on() THEN RAISE EXCEPTION 'Payments are not switched on yet.' USING ERRCODE = 'P0001'; END IF;

  SELECT * INTO prop FROM properties WHERE id = p_property_id AND owner_id = uid AND status <> 'deleted';
  IF NOT FOUND THEN RAISE EXCEPTION 'Listing not found.' USING ERRCODE = 'P0001'; END IF;
  IF prop.posted_kind <> 'owner' THEN RAISE EXCEPTION 'This listing is free.' USING ERRCODE = 'P0001'; END IF;

  -- Due when it is waiting for payment, or the period is over, or within a week of its end.
  due := prop.needs_payment
         OR prop.last_confirmed_at + make_interval(days => private.billing_period_days() - 7) <= now();
  IF NOT due THEN RAISE EXCEPTION 'This listing is already paid until %.', to_char(prop.last_confirmed_at + make_interval(days => private.billing_period_days()), 'DD Mon YYYY') USING ERRCODE = 'P0001'; END IF;

  SELECT * INTO pay FROM listing_payments WHERE property_id = p_property_id AND status IN ('pending', 'submitted');
  IF NOT FOUND THEN
    IF (SELECT count(*) FROM listing_payments WHERE owner_id = uid AND created_at > now() - interval '1 day') >= 20 THEN
      RAISE EXCEPTION 'Too many payment requests today. Please try again tomorrow.' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO listing_payments (owner_id, property_id, amount_paise, reference)
    VALUES (uid, p_property_id, private.billing_price_paise(), 'RLK-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)))
    RETURNING * INTO pay;
  END IF;
  RETURN jsonb_build_object('id', pay.id, 'reference', pay.reference, 'status', pay.status, 'amount_paise', pay.amount_paise, 'utr', pay.utr);
END;
$$;
REVOKE ALL ON FUNCTION public.start_listing_payment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_listing_payment(uuid) TO authenticated;

-- Owner: "I paid", with the 12-digit UTR from the UPI app.
CREATE OR REPLACE FUNCTION public.submit_listing_payment(p_payment_id uuid, p_utr text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  uid uuid := auth.uid();
  utr_clean text := regexp_replace(coalesce(p_utr, ''), '\s', '', 'g');
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF utr_clean !~ '^[0-9]{12}$' THEN
    RAISE EXCEPTION 'The UTR is the 12-digit number your UPI app shows after paying.' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM listing_payments WHERE owner_id = uid AND submitted_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Too many attempts today. Please try again tomorrow.' USING ERRCODE = 'P0001';
  END IF;

  BEGIN
    UPDATE listing_payments SET status = 'submitted', utr = utr_clean, submitted_at = now()
     WHERE id = p_payment_id AND owner_id = uid AND status = 'pending';
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'That reference number was already used for another payment.' USING ERRCODE = 'P0001';
  END;
  IF NOT FOUND THEN RAISE EXCEPTION 'This payment can no longer be changed.' USING ERRCODE = 'P0001'; END IF;
  RETURN jsonb_build_object('id', p_payment_id, 'status', 'submitted');
END;
$$;
REVOKE ALL ON FUNCTION public.submit_listing_payment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_listing_payment(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_listing_payment(p_payment_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  UPDATE listing_payments SET status = 'cancelled' WHERE id = p_payment_id AND owner_id = auth.uid() AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'This payment can no longer be cancelled.' USING ERRCODE = 'P0001'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_listing_payment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_listing_payment(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. Admin: approve, reject, import a bank statement, list
-- ---------------------------------------------------------------------------
-- The one place that makes a billable listing live after payment. Row-locked, so two admins approving
-- the same payment cannot both count.
CREATE OR REPLACE FUNCTION private.approve_payment(p_payment_id uuid, p_admin uuid, p_note text)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  pay listing_payments%ROWTYPE;
  prop properties%ROWTYPE;
BEGIN
  SELECT * INTO pay FROM listing_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0001'; END IF;
  IF pay.status NOT IN ('pending', 'submitted') THEN
    RAISE EXCEPTION 'This payment was already %.', pay.status USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO prop FROM properties WHERE id = pay.property_id FOR UPDATE;
  IF NOT FOUND OR prop.status = 'deleted' THEN
    RAISE EXCEPTION 'The listing was deleted, so there is nothing to make live.' USING ERRCODE = 'P0001';
  END IF;

  -- Write the approval FIRST (decided_at = now()), so the guard trigger recognises this transaction.
  UPDATE listing_payments SET status = 'approved', decided_by = p_admin, decided_at = now(), decision_note = nullif(left(p_note, 300), '')
   WHERE id = p_payment_id;

  UPDATE properties
     SET status = 'active', needs_payment = false, last_confirmed_at = now(),
         renew_reminded_at = NULL, auto_paused_at = NULL, filled_at = NULL
   WHERE id = pay.property_id;

  RETURN jsonb_build_object('id', pay.id, 'property_id', pay.property_id, 'owner_id', pay.owner_id,
                            'amount_paise', pay.amount_paise, 'reference', pay.reference,
                            'valid_until', now() + make_interval(days => private.billing_period_days()));
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_listing_payment(p_payment_id uuid, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  RETURN private.approve_payment(p_payment_id, auth.uid(), p_note);
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_listing_payment(p_payment_id uuid, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE pay listing_payments%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO pay FROM listing_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found.' USING ERRCODE = 'P0001'; END IF;
  IF pay.status NOT IN ('pending', 'submitted') THEN
    RAISE EXCEPTION 'This payment was already %.', pay.status USING ERRCODE = 'P0001';
  END IF;
  UPDATE listing_payments SET status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = nullif(left(p_note, 300), '')
   WHERE id = p_payment_id;
  RETURN jsonb_build_object('id', pay.id, 'owner_id', pay.owner_id, 'property_id', pay.property_id, 'reference', pay.reference);
END;
$$;

-- Bank statement import: [{utr, amount_paise}]. Approves a payment only when its UTR matches exactly
-- AND the amount received equals the amount asked for. Everything else is reported back, never guessed.
CREATE OR REPLACE FUNCTION public.approve_payments_by_utr(p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  r jsonb;
  pay listing_payments%ROWTYPE;
  ap jsonb;
  approved jsonb := '[]'::jsonb;
  unmatched jsonb := '[]'::jsonb;
  wrong_amount jsonb := '[]'::jsonb;
  not_open jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 5000 THEN
    RAISE EXCEPTION 'Send up to 5,000 rows.' USING ERRCODE = 'P0001';
  END IF;

  FOR r IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    SELECT * INTO pay FROM listing_payments WHERE utr = (r ->> 'utr') AND status IN ('submitted', 'approved') LIMIT 1;
    IF NOT FOUND THEN
      unmatched := unmatched || to_jsonb(r ->> 'utr');
    ELSIF pay.status <> 'submitted' THEN
      not_open := not_open || to_jsonb(r ->> 'utr');
    ELSIF pay.amount_paise <> (r ->> 'amount_paise')::integer THEN
      wrong_amount := wrong_amount || jsonb_build_object('utr', r ->> 'utr', 'expected', pay.amount_paise, 'received', (r ->> 'amount_paise')::integer);
    ELSE
      BEGIN
        ap := private.approve_payment(pay.id, auth.uid(), 'Matched in bank statement');
        approved := approved || jsonb_build_object('utr', r ->> 'utr', 'owner_id', pay.owner_id, 'property_id', pay.property_id, 'reference', pay.reference, 'id', pay.id,
                                                    'amount_paise', pay.amount_paise, 'valid_until', ap ->> 'valid_until');
      EXCEPTION WHEN OTHERS THEN
        not_open := not_open || to_jsonb(r ->> 'utr');
      END;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('approved', approved, 'unmatched', unmatched, 'wrong_amount', wrong_amount, 'not_open', not_open);
END;
$$;

CREATE OR REPLACE FUNCTION public.list_listing_payments(p_status text DEFAULT 'submitted', p_limit integer DEFAULT 51, p_offset integer DEFAULT 0)
RETURNS TABLE (id uuid, reference text, status text, amount_paise integer, utr text, created_at timestamptz,
               submitted_at timestamptz, decided_at timestamptz, decision_note text,
               owner_id uuid, owner_name text, owner_email text, property_id uuid, property_title text, property_deleted boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, private AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501'; END IF;
  IF p_status NOT IN ('all', 'pending', 'submitted', 'approved', 'rejected', 'expired', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;
  RETURN QUERY
  SELECT lp.id, lp.reference, lp.status, lp.amount_paise, lp.utr, lp.created_at, lp.submitted_at, lp.decided_at, lp.decision_note,
         lp.owner_id, op.full_name::text, ou.email::text, lp.property_id, pr.title, (pr.status = 'deleted')
  FROM listing_payments lp
  LEFT JOIN users ou ON ou.id = lp.owner_id
  LEFT JOIN profiles op ON op.user_id = lp.owner_id
  LEFT JOIN properties pr ON pr.id = lp.property_id
  WHERE (p_status = 'all' OR lp.status = p_status)
  ORDER BY CASE WHEN lp.status = 'submitted' THEN lp.submitted_at ELSE lp.created_at END ASC, lp.created_at ASC
  LIMIT least(greatest(p_limit, 1), 101) OFFSET greatest(p_offset, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.approve_listing_payment(uuid, text)   FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reject_listing_payment(uuid, text)    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_payments_by_utr(jsonb)        FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_listing_payments(text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_listing_payment(uuid, text)   TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_listing_payment(uuid, text)    TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_payments_by_utr(jsonb)        TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_listing_payments(text, integer, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. The daily job: expiry now asks billable owners for payment; stale unpaid requests lapse
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_listing_freshness(p_expire_days integer DEFAULT 30, p_remind_days integer DEFAULT 7)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  expired  jsonb;
  reminded jsonb;
  billing  boolean := private.billing_on();
BEGIN
  IF p_expire_days < 2 OR p_remind_days < 1 OR p_remind_days >= p_expire_days THEN
    RAISE EXCEPTION 'Invalid periods';
  END IF;

  -- A payment request nobody paid within a week lapses; asking again creates a fresh one.
  UPDATE listing_payments SET status = 'expired' WHERE status = 'pending' AND created_at < now() - interval '7 days';

  WITH paused AS (
    UPDATE properties
       SET status = 'paused', auto_paused_at = now(), needs_payment = (billing AND posted_kind = 'owner')
     WHERE status = 'active' AND deleted_at IS NULL
       AND last_confirmed_at < now() - make_interval(days => p_expire_days)
    RETURNING id, owner_id, title, posted_kind
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'title', p.title, 'email', u.email, 'billable', (billing AND p.posted_kind = 'owner'),
           'send', (u.is_active AND coalesce(ns.email_updates, true) AND u.email NOT LIKE '%@users.noemail'))), '[]'::jsonb)
    INTO expired
  FROM paused p JOIN users u ON u.id = p.owner_id LEFT JOIN notification_settings ns ON ns.user_id = p.owner_id;

  WITH due AS (
    UPDATE properties
       SET renew_reminded_at = now()
     WHERE status = 'active' AND deleted_at IS NULL AND renew_reminded_at IS NULL
       AND last_confirmed_at < now() - make_interval(days => p_expire_days - p_remind_days)
    RETURNING id, owner_id, title, posted_kind
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', d.id, 'title', d.title, 'email', u.email, 'billable', (billing AND d.posted_kind = 'owner'),
           'send', (u.is_active AND coalesce(ns.email_updates, true) AND u.email NOT LIKE '%@users.noemail'))), '[]'::jsonb)
    INTO reminded
  FROM due d JOIN users u ON u.id = d.owner_id LEFT JOIN notification_settings ns ON ns.user_id = d.owner_id;

  RETURN jsonb_build_object('expired', expired, 'reminded', reminded, 'price_paise', private.billing_price_paise());
END;
$$;

-- ---------------------------------------------------------------------------
-- 8. Reporting: the owner's dashboard and the admin dashboard now know about payments
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_dashboard()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  today  date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  result jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  WITH
  listers AS (
    SELECT DISTINCT owner_id FROM properties WHERE status <> 'deleted'
  ),
  people AS (
    SELECT u.id, u.is_active, u.is_moderator, u.created_at, u.role,
           CASE WHEN u.role = 'admin' THEN 'admin'
                WHEN u.role = 'owner' OR l.owner_id IS NOT NULL THEN 'owner'
                ELSE 'tenant' END AS kind,
           p.city, p.onboarded_at
    FROM users u
    LEFT JOIN profiles p ON p.user_id = u.id
    LEFT JOIN listers l ON l.owner_id = u.id
  ),
  member_stats AS (
    SELECT jsonb_build_object(
      'total',             count(*),
      'tenants',           count(*) FILTER (WHERE kind = 'tenant' AND is_active),
      'owners',            count(*) FILTER (WHERE kind = 'owner' AND is_active),
      'admins',            count(*) FILTER (WHERE kind = 'admin'),
      'moderators',        count(*) FILTER (WHERE is_moderator),
      'suspended',         count(*) FILTER (WHERE NOT is_active),
      'tenants_suspended', count(*) FILTER (WHERE kind = 'tenant' AND NOT is_active),
      'owners_suspended',  count(*) FILTER (WHERE kind = 'owner' AND NOT is_active),
      'new_7d',            count(*) FILTER (WHERE kind <> 'admin' AND created_at >= now() - interval '7 days'),
      'prev_7d',           count(*) FILTER (WHERE kind <> 'admin' AND created_at >= now() - interval '14 days' AND created_at < now() - interval '7 days'),
      'new_30d',           count(*) FILTER (WHERE kind <> 'admin' AND created_at >= now() - interval '30 days'),
      'onboarded',         count(*) FILTER (WHERE kind <> 'admin' AND onboarded_at IS NOT NULL),
      'not_onboarded',     count(*) FILTER (WHERE kind <> 'admin' AND onboarded_at IS NULL)
    ) AS j FROM people
  ),
  listing_stats AS (
    SELECT jsonb_build_object(
      'live',    count(*) FILTER (WHERE status = 'active' AND NOT moderation_hidden),
      'paused',  count(*) FILTER (WHERE status = 'paused'),
      'deleted', count(*) FILTER (WHERE status = 'deleted'),
      'hidden',  count(*) FILTER (WHERE moderation_hidden AND status <> 'deleted'),
      'rented',  count(*) FILTER (WHERE status = 'paused' AND filled_at IS NOT NULL),
      'expired', count(*) FILTER (WHERE status = 'paused' AND auto_paused_at IS NOT NULL AND filled_at IS NULL),
      'expiring_soon', count(*) FILTER (WHERE status = 'active' AND renew_reminded_at IS NOT NULL),
      'total',   count(*),
      'new_7d',  count(*) FILTER (WHERE created_at >= now() - interval '7 days'),
      'prev_7d', count(*) FILTER (WHERE created_at >= now() - interval '14 days' AND created_at < now() - interval '7 days')
    ) AS j FROM properties
  ),
  report_stats AS (
    SELECT jsonb_build_object(
      'open',        count(*) FILTER (WHERE status = 'open'),
      'in_review',   count(*) FILTER (WHERE status = 'in_review'),
      'resolved',    count(*) FILTER (WHERE status = 'resolved'),
      'rejected',    count(*) FILTER (WHERE status = 'rejected'),
      'total',       count(*),
      'pending_listing', count(*) FILTER (WHERE status IN ('open', 'in_review') AND target_type = 'listing'),
      'pending_user',    count(*) FILTER (WHERE status IN ('open', 'in_review') AND target_type = 'user'),
      'oldest_pending',  min(created_at) FILTER (WHERE status IN ('open', 'in_review')),
      'avg_resolution_hours',
        round((avg(extract(epoch FROM (resolved_at - created_at))) FILTER (WHERE resolved_at IS NOT NULL) / 3600)::numeric, 1),
      'new_7d',      count(*) FILTER (WHERE created_at >= now() - interval '7 days')
    ) AS j FROM reports
  ),
  report_reasons AS (
    SELECT coalesce(jsonb_object_agg(reason, n), '{}'::jsonb) AS j
    FROM (SELECT reason::text AS reason, count(*) AS n FROM reports GROUP BY 1) r
  ),
  engagement AS (
    SELECT jsonb_build_object(
      'conversations',    (SELECT count(*) FROM conversations),
      'conversations_7d', (SELECT count(*) FROM conversations WHERE created_at >= now() - interval '7 days'),
      'messages',         (SELECT count(*) FROM messages),
      'messages_7d',      (SELECT count(*) FROM messages WHERE created_at >= now() - interval '7 days'),
      'favorites',        (SELECT count(*) FROM favorites),
      'chatters_7d',      (SELECT count(DISTINCT sender_id) FROM messages WHERE created_at >= now() - interval '7 days')
    ) AS j
  ),
  city_stats AS (
    SELECT c.city,
      (SELECT count(*) FROM people x WHERE x.city = c.city AND x.kind <> 'admin') AS members,
      (SELECT count(*) FROM properties q WHERE q.city = c.city AND q.status = 'active' AND NOT q.moderation_hidden) AS live_listings,
      (SELECT round(avg(q.monthly_rent)) FROM properties q WHERE q.city = c.city AND q.status = 'active' AND NOT q.moderation_hidden) AS avg_rent
    FROM (SELECT city FROM profiles WHERE city IS NOT NULL UNION SELECT city FROM properties) c
  ),
  type_stats AS (
    SELECT property_type::text AS type, count(*) AS count, round(avg(monthly_rent)) AS avg_rent
    FROM properties WHERE status = 'active' AND NOT moderation_hidden GROUP BY 1
  ),
  area_stats AS (
    SELECT city, locality, count(*) AS count
    FROM properties
    WHERE status = 'active' AND NOT moderation_hidden AND locality IS NOT NULL
    GROUP BY 1, 2 ORDER BY count(*) DESC, locality LIMIT 8
  ),
  days AS (
    SELECT (today - n) AS d FROM generate_series(0, 29) AS n
  ),
  daily AS (
    SELECT jsonb_agg(jsonb_build_object(
             'day', days.d::text,
             'members',  coalesce(m.n, 0),
             'listings', coalesce(l.n, 0),
             'messages', coalesce(g.n, 0)
           ) ORDER BY days.d) AS j
    FROM days
    LEFT JOIN (SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*) AS n
               FROM users WHERE role <> 'admin' AND created_at >= now() - interval '32 days' GROUP BY 1) m ON m.d = days.d
    LEFT JOIN (SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*) AS n
               FROM properties WHERE created_at >= now() - interval '32 days' GROUP BY 1) l ON l.d = days.d
    LEFT JOIN (SELECT (created_at AT TIME ZONE 'Asia/Kolkata')::date AS d, count(*) AS n
               FROM messages WHERE created_at >= now() - interval '32 days' GROUP BY 1) g ON g.d = days.d
  ),
  funnel AS (
    SELECT jsonb_build_object(
      'signed_up',    (SELECT count(*) FROM users WHERE role <> 'admin'),
      'onboarded',    (SELECT count(*) FROM profiles p JOIN users u ON u.id = p.user_id WHERE u.role <> 'admin' AND p.onboarded_at IS NOT NULL),
      'posted_room',  (SELECT count(DISTINCT owner_id) FROM properties),
      'sent_message', (SELECT count(DISTINCT sender_id) FROM messages)
    ) AS j
  ),
  recent AS (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'id', x.id, 'action', x.action, 'target_type', x.target_type, 'target_id', x.target_id,
             'target_label', x.target_label, 'note', x.note, 'admin_name', x.admin_name, 'created_at', x.created_at
           ) ORDER BY x.created_at DESC), '[]'::jsonb) AS j
    FROM (
      SELECT a.id, a.action, a.target_type, a.target_id, a.note, a.created_at,
             ap.full_name AS admin_name,
             CASE a.target_type
               WHEN 'user'    THEN (SELECT email::text FROM users WHERE id = a.target_id)
               WHEN 'listing' THEN (SELECT title FROM properties WHERE id = a.target_id)
               ELSE NULL END AS target_label
      FROM admin_audit a
      LEFT JOIN profiles ap ON ap.user_id = a.admin_id
      ORDER BY a.created_at DESC LIMIT 10
    ) x
  )
  SELECT jsonb_build_object(
    'generated_at',   now(),
    'members',        (SELECT j FROM member_stats),
    'listings',       (SELECT j FROM listing_stats),
    'reports',        (SELECT j FROM report_stats),
    'report_reasons', (SELECT j FROM report_reasons),
    'engagement',     (SELECT j FROM engagement),
    'by_city',        (SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.members DESC), '[]'::jsonb) FROM city_stats c),
    'by_type',        (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.count DESC), '[]'::jsonb) FROM type_stats t),
    'top_areas',      (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]'::jsonb) FROM area_stats a),
    'daily',          (SELECT j FROM daily),
    'funnel',         (SELECT j FROM funnel),
    'revenue',        jsonb_build_object(
                        'enabled',              private.billing_on(),
                        'waiting',              (SELECT count(*) FROM listing_payments WHERE status = 'submitted'),
                        'awaiting_payment',     (SELECT count(*) FROM properties WHERE needs_payment AND status <> 'deleted'),
                        'approved_30d',         (SELECT count(*) FROM listing_payments WHERE status = 'approved' AND decided_at >= now() - interval '30 days'),
                        'approved_30d_paise',   (SELECT coalesce(sum(amount_paise), 0) FROM listing_payments WHERE status = 'approved' AND decided_at >= now() - interval '30 days'),
                        'approved_total',       (SELECT count(*) FROM listing_payments WHERE status = 'approved'),
                        'approved_total_paise', (SELECT coalesce(sum(amount_paise), 0) FROM listing_payments WHERE status = 'approved')),
    'inbox',          jsonb_build_object(
                        'appeals_open', (SELECT count(*) FROM appeals WHERE status = 'open'),
                        'feedback_new', (SELECT count(*) FROM feedback WHERE status = 'new')),
    'recent_actions', (SELECT j FROM recent)
  ) INTO result;

  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_overview()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid    uuid := auth.uid();
  today  date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  result jsonb;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;

  WITH
  mine AS (SELECT * FROM properties WHERE owner_id = uid AND status <> 'deleted'),
  res AS (SELECT r.* FROM property_residents r JOIN mine m ON m.id = r.property_id),
  card AS (
    SELECT m.created_at,
      jsonb_build_object(
        'id', m.id, 'title', m.title, 'city', m.city, 'locality', m.locality, 'status', m.status,
        'hidden', m.moderation_hidden, 'filled_at', m.filled_at, 'auto_paused_at', m.auto_paused_at,
        'last_confirmed_at', m.last_confirmed_at, 'reminded', m.renew_reminded_at IS NOT NULL, 'rent', m.monthly_rent, 'deposit', m.security_deposit,
        'type', m.property_type::text, 'bedrooms', m.bedrooms, 'created_at', m.created_at,
        'details', m.details,
        'billable', (m.posted_kind = 'owner'),
        'needs_payment', m.needs_payment,
        'has_paid', EXISTS (SELECT 1 FROM listing_payments hp WHERE hp.property_id = m.id AND hp.status = 'approved'),
        'paid_until', m.last_confirmed_at + make_interval(days => private.billing_period_days()),
        'payment', (
          SELECT jsonb_build_object('id', lp.id, 'reference', lp.reference, 'status', lp.status,
                                    'amount_paise', lp.amount_paise, 'utr', lp.utr, 'note', lp.decision_note)
          FROM listing_payments lp
          WHERE lp.property_id = m.id AND lp.status NOT IN ('cancelled', 'expired')
          ORDER BY lp.created_at DESC LIMIT 1),
        'cover', (SELECT i.url FROM property_images i WHERE i.property_id = m.id ORDER BY i.display_order LIMIT 1),
        'saves', (SELECT count(*) FROM favorites f WHERE f.property_id = m.id),
        'enquiries', (SELECT count(*) FROM conversations c WHERE c.property_id = m.id),
        'residents', coalesce((
          SELECT jsonb_agg(jsonb_build_object(
            'id', r.id, 'name', r.name, 'occupation', r.occupation, 'phone', r.phone,
            'move_in', r.move_in, 'lease_end', r.lease_end, 'rent', r.monthly_rent,
            'deposit_paid', r.deposit_paid, 'notes', r.notes, 'status', r.status,
            'on_relok', r.user_id IS NOT NULL,
            'profile_id', (SELECT p.id FROM profiles p WHERE p.user_id = r.user_id),
            'shown', r.show_on_listing, 'requested', r.requested_by_resident, 'created_at', r.created_at
          ) ORDER BY (r.status = 'pending') DESC, (r.status = 'ended'), r.created_at)
          FROM res r WHERE r.property_id = m.id), '[]'::jsonb)
      ) AS j
    FROM mine m
  )
  SELECT jsonb_build_object(
    'places', coalesce((SELECT jsonb_agg(j ORDER BY created_at DESC) FROM card), '[]'::jsonb),
    'summary', jsonb_build_object(
      'places',        (SELECT count(*) FROM mine),
      'live',          (SELECT count(*) FROM mine WHERE status = 'active' AND NOT moderation_hidden),
      'residents',     (SELECT count(*) FROM res WHERE status = 'active'),
      'pending',       (SELECT count(*) FROM res WHERE status = 'pending'),
      'rent_roll',     (SELECT coalesce(sum(monthly_rent), 0) FROM res WHERE status = 'active'),
      'ending_soon',   (SELECT count(*) FROM res WHERE status = 'active' AND lease_end BETWEEN today AND today + 60),
      'lease_overdue', (SELECT count(*) FROM res WHERE status = 'active' AND lease_end < today),
      'awaiting_payment', (SELECT count(*) FROM mine WHERE needs_payment),
      'billing',       public.my_billing(),
      'needs_confirming', (SELECT count(*) FROM mine WHERE (status = 'active' AND renew_reminded_at IS NOT NULL) OR (status = 'paused' AND auto_paused_at IS NOT NULL AND filled_at IS NULL)),
      'saves',         (SELECT count(*) FROM favorites f JOIN mine m ON m.id = f.property_id),
      'enquiries',     (SELECT count(*) FROM conversations c JOIN mine m ON m.id = c.property_id)
    )
  ) INTO result;

  RETURN result;
END;
$$;
