-- 032_catalogue_orders.sql  (MASTER_PLAN.md step 2.1, IMPLEMENTATION_PLAN.md §3.1 and migration "031")
-- What Relok sells, and online payments through a payment gateway (Razorpay).
--
--   products        the price list, GST-inclusive, in paise. Prices are data: changing one needs no deploy.
--   orders          one purchase. Created by create_order() from the member's session; the price always comes
--                   from products (or the billing settings for listing_30d), never from the browser.
--   payment_events  every webhook the gateway sent, once (its event id is unique), so a replay changes nothing.
--
-- Money states change ONLY in mark_order_paid() / mark_order_failed(), which only the server's service key can
-- call, from the signed webhook (app/api/webhooks/payments). The browser's "payment succeeded" callback never
-- unlocks anything.
--
-- listing_30d reuses migration 025: the order pays the listing's open listing_payments row, and
-- private.approve_payment() makes the listing live exactly as an admin approval of a UPI payment does.
-- The UPI-and-UTR route keeps working alongside.
--
-- Everything here is behind the 'billing_gateway' switch (migration 028).

-- ---------------------------------------------------------------------------
-- 1. Products
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  code          text PRIMARY KEY CHECK (code ~ '^[a-z0-9_]{3,40}$'),
  name          text NOT NULL CHECK (char_length(name) BETWEEN 3 AND 80),
  price_paise   integer NOT NULL CHECK (price_paise >= 100),         -- GST included
  gst_rate_bp   integer NOT NULL DEFAULT 1800 CHECK (gst_rate_bp BETWEEN 0 AND 2800),  -- 1800 = 18%
  subject_type  text NOT NULL CHECK (subject_type IN ('listing', 'user', 'none')),
  grants        text CHECK (grants IS NULL OR grants ~ '^[a-z_]{3,30}$'),  -- entitlement kind (migration 033)
  grants_days   integer CHECK (grants_days IS NULL OR grants_days BETWEEN 1 AND 400),
  active        boolean NOT NULL DEFAULT false,                        -- on sale only when its feature exists
  updated_at    timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.products FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.products TO authenticated;
DROP POLICY IF EXISTS products_select_all ON public.products;
CREATE POLICY products_select_all ON public.products FOR SELECT TO authenticated USING (true);

-- The price list from MONETIZATION_PLAN.md. Only listing_30d is on sale now; the others switch on with their
-- feature (featured listings in step 2.2, agreements in Phase 3, verification in Phase 5).
INSERT INTO public.products (code, name, price_paise, subject_type, grants, grants_days, active) VALUES
  ('listing_30d',        'Listing live for 30 days',          4900,  'listing', 'listing_live', 30,  true),
  ('featured_7d',        'Featured listing, 7 days',          9900,  'listing', 'featured',     7,   false),
  ('featured_30d',       'Featured listing, 30 days',         29900, 'listing', 'featured',     30,  false),
  ('tenant_priority_30d','Priority for tenants, 30 days',     29900, 'user',    'priority',     30,  false),
  ('verify_tenant',      'Identity check',                    9900,  'user',    NULL,           NULL, false),
  ('verify_owner',       'Identity and ownership check',      14900, 'user',    NULL,           NULL, false),
  ('agreement_share',    'Rent agreement, your half',         24900, 'none',    NULL,           NULL, false),
  ('agreement_full',     'Rent agreement, both halves',       49900, 'none',    NULL,           NULL, false),
  ('police_help',        'Tenant police registration help',   14900, 'none',    NULL,           NULL, false),
  ('spotlight_30d',      'Sector spotlight, 30 days',         99900, 'listing', 'spotlight',    30,  false),
  ('photo_shoot',        'Photographer visit',                39900, 'listing', NULL,           NULL, false)
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Orders and gateway events
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.invoice_seq;

CREATE TABLE IF NOT EXISTS public.orders (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Kept (user cleared) when an account is deleted: payment records are needed for accounts and tax.
  user_id             uuid REFERENCES public.users(id) ON DELETE SET NULL,
  product_code        text NOT NULL REFERENCES public.products(code),
  subject_id          uuid,                          -- the listing or user the purchase is for
  listing_payment_id  uuid REFERENCES public.listing_payments(id) ON DELETE SET NULL,  -- listing_30d only
  amount_paise        integer NOT NULL CHECK (amount_paise >= 100),
  gst_paise           integer NOT NULL CHECK (gst_paise >= 0),
  status              text NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed', 'expired', 'refunded')),
  provider            text NOT NULL DEFAULT 'razorpay' CHECK (provider IN ('razorpay')),
  provider_order_id   text UNIQUE,
  provider_payment_id text UNIQUE,
  invoice_no          text UNIQUE,
  failure_reason      text CHECK (failure_reason IS NULL OR char_length(failure_reason) <= 300),
  created_at          timestamptz NOT NULL DEFAULT now(),
  paid_at             timestamptz
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON public.orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status ON public.orders (status, created_at DESC);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.orders FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.orders TO authenticated;
DROP POLICY IF EXISTS orders_select_own_or_admin ON public.orders;
CREATE POLICY orders_select_own_or_admin ON public.orders
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin());

CREATE TABLE IF NOT EXISTS public.payment_events (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider      text NOT NULL,
  event_id      text NOT NULL,
  event_type    text NOT NULL,
  order_id      uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  payload_hash  text NOT NULL,
  outcome       text,
  received_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.payment_events TO authenticated;
DROP POLICY IF EXISTS payment_events_select_admin ON public.payment_events;
CREATE POLICY payment_events_select_admin ON public.payment_events FOR SELECT TO authenticated USING (public.is_admin());

-- Indian financial year invoice number, e.g. RLK/2026-27/000042.
CREATE OR REPLACE FUNCTION private.next_invoice_no() RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  d date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  fy int := CASE WHEN extract(month FROM d) >= 4 THEN extract(year FROM d)::int ELSE extract(year FROM d)::int - 1 END;
BEGIN
  RETURN format('RLK/%s-%s/%s', fy, lpad(((fy + 1) % 100)::text, 2, '0'), lpad(nextval('public.invoice_seq')::text, 6, '0'));
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Member: start an order
-- ---------------------------------------------------------------------------
-- Returns the order (an unpaid one from the last 30 minutes for the same thing is reused, so double clicks and
-- retries do not create duplicates). The server then creates the gateway order and calls attach_provider_order().
CREATE OR REPLACE FUNCTION public.create_order(p_product text, p_subject uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  uid uuid := auth.uid();
  prod products%ROWTYPE;
  subj uuid := p_subject;
  amount integer;
  lp jsonb;
  lp_id uuid;
  o orders%ROWTYPE;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_on('billing_gateway') THEN
    RAISE EXCEPTION 'Online payments are not switched on yet.' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO prod FROM products WHERE code = p_product AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'This is not on sale.' USING ERRCODE = 'P0001'; END IF;

  IF prod.subject_type = 'user' THEN
    subj := uid;
  ELSIF prod.subject_type = 'listing' THEN
    IF subj IS NULL OR NOT EXISTS (SELECT 1 FROM properties WHERE id = subj AND owner_id = uid AND status <> 'deleted') THEN
      RAISE EXCEPTION 'Listing not found.' USING ERRCODE = 'P0001';
    END IF;
  ELSE
    subj := NULL;
  END IF;

  amount := prod.price_paise;
  IF prod.code = 'listing_30d' THEN
    -- Same rules and price as the UPI route: start_listing_payment() checks billing is on, the listing is the
    -- caller's, billable and due, and returns its open payment.
    lp := public.start_listing_payment(subj);
    lp_id := (lp ->> 'id')::uuid;
    IF lp ->> 'status' = 'submitted' THEN
      RAISE EXCEPTION 'You already sent a UPI reference for this listing. We are checking it.' USING ERRCODE = 'P0001';
    END IF;
    amount := (lp ->> 'amount_paise')::integer;
  END IF;

  SELECT * INTO o FROM orders
   WHERE user_id = uid AND product_code = prod.code AND subject_id IS NOT DISTINCT FROM subj
     AND status = 'created' AND amount_paise = amount AND created_at > now() - interval '30 minutes'
   ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND THEN
    IF (SELECT count(*) FROM orders WHERE user_id = uid AND created_at > now() - interval '1 day') >= 30 THEN
      RAISE EXCEPTION 'Too many payment attempts today. Please try again tomorrow.' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO orders (user_id, product_code, subject_id, listing_payment_id, amount_paise, gst_paise)
    VALUES (uid, prod.code, subj, lp_id, amount, round(amount * prod.gst_rate_bp / (10000.0 + prod.gst_rate_bp))::integer)
    RETURNING * INTO o;
  END IF;

  RETURN jsonb_build_object('id', o.id, 'product', prod.code, 'name', prod.name, 'amount_paise', o.amount_paise,
                            'provider_order_id', o.provider_order_id);
END;
$$;
REVOKE ALL ON FUNCTION public.create_order(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_order(text, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Server only (service key): link the gateway order, then record what the gateway says
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.attach_provider_order(p_order uuid, p_provider_order text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE orders SET provider_order_id = p_provider_order
   WHERE id = p_order AND status = 'created' AND provider_order_id IS NULL;
$$;

-- Idempotent. Checks the amount against the order. Records the event once.
CREATE OR REPLACE FUNCTION public.mark_order_paid(
  p_provider_order text, p_provider_payment text, p_amount_paise integer,
  p_event_id text, p_event_type text, p_payload_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  o orders%ROWTYPE;
  prod products%ROWTYPE;
  ev_id bigint;
  approved jsonb;
BEGIN
  INSERT INTO payment_events (provider, event_id, event_type, payload_hash)
  VALUES ('razorpay', p_event_id, p_event_type, p_payload_hash)
  ON CONFLICT (provider, event_id) DO NOTHING
  RETURNING id INTO ev_id;
  IF ev_id IS NULL THEN RETURN jsonb_build_object('outcome', 'duplicate_event'); END IF;

  SELECT * INTO o FROM orders WHERE provider_order_id = p_provider_order FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE payment_events SET outcome = 'unknown_order' WHERE id = ev_id;
    RETURN jsonb_build_object('outcome', 'unknown_order');
  END IF;
  UPDATE payment_events SET order_id = o.id WHERE id = ev_id;

  IF o.status = 'paid' THEN
    UPDATE payment_events SET outcome = 'already_paid' WHERE id = ev_id;
    RETURN jsonb_build_object('outcome', 'already_paid', 'order_id', o.id);
  END IF;
  IF p_amount_paise IS DISTINCT FROM o.amount_paise THEN
    UPDATE payment_events SET outcome = 'amount_mismatch' WHERE id = ev_id;
    UPDATE orders SET failure_reason = format('Amount mismatch: expected %s, got %s', o.amount_paise, p_amount_paise) WHERE id = o.id;
    RETURN jsonb_build_object('outcome', 'amount_mismatch', 'order_id', o.id);
  END IF;

  -- A late success after a failure or expiry still counts: the money was taken.
  UPDATE orders SET status = 'paid', provider_payment_id = p_provider_payment, paid_at = now(),
                    invoice_no = coalesce(invoice_no, private.next_invoice_no()), failure_reason = NULL
   WHERE id = o.id;
  SELECT * INTO prod FROM products WHERE code = o.product_code;

  IF o.product_code = 'listing_30d' AND o.listing_payment_id IS NOT NULL THEN
    BEGIN
      approved := private.approve_payment(o.listing_payment_id, NULL, left('Paid online, Razorpay ' || p_provider_payment, 300));
    EXCEPTION WHEN OTHERS THEN
      -- Paid, but the listing could not go live (deleted meanwhile, or already approved by UPI). The order stays
      -- paid and is flagged for a refund or a manual fix in Admin.
      UPDATE orders SET failure_reason = left('Paid but not applied: ' || SQLERRM, 300) WHERE id = o.id;
      UPDATE payment_events SET outcome = 'paid_not_applied' WHERE id = ev_id;
      RETURN jsonb_build_object('outcome', 'paid_not_applied', 'order_id', o.id, 'user_id', o.user_id);
    END;
  END IF;

  IF prod.grants IS NOT NULL THEN
    PERFORM private.grant_entitlement(o.user_id, prod.grants, prod.subject_type, o.subject_id, o.id, prod.grants_days);
  END IF;

  UPDATE payment_events SET outcome = 'paid' WHERE id = ev_id;
  RETURN jsonb_build_object('outcome', 'paid', 'order_id', o.id, 'user_id', o.user_id, 'product', o.product_code,
                            'subject_id', o.subject_id, 'amount_paise', o.amount_paise,
                            'invoice_no', (SELECT invoice_no FROM orders WHERE id = o.id), 'listing', approved);
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_order_failed(
  p_provider_order text, p_reason text, p_event_id text, p_event_type text, p_payload_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ev_id bigint; o orders%ROWTYPE;
BEGIN
  INSERT INTO payment_events (provider, event_id, event_type, payload_hash)
  VALUES ('razorpay', p_event_id, p_event_type, p_payload_hash)
  ON CONFLICT (provider, event_id) DO NOTHING RETURNING id INTO ev_id;
  IF ev_id IS NULL THEN RETURN jsonb_build_object('outcome', 'duplicate_event'); END IF;

  SELECT * INTO o FROM orders WHERE provider_order_id = p_provider_order FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE payment_events SET outcome = 'unknown_order' WHERE id = ev_id;
    RETURN jsonb_build_object('outcome', 'unknown_order');
  END IF;
  UPDATE payment_events SET order_id = o.id, outcome = CASE WHEN o.status = 'created' THEN 'failed' ELSE 'ignored' END WHERE id = ev_id;
  -- Only an unpaid order can fail: a failed retry never undoes a payment that went through.
  UPDATE orders SET status = 'failed', failure_reason = left(coalesce(p_reason, 'Payment failed'), 300)
   WHERE id = o.id AND status = 'created';
  RETURN jsonb_build_object('outcome', 'failed', 'order_id', o.id);
END;
$$;

REVOKE ALL ON FUNCTION public.attach_provider_order(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_order_paid(text, text, integer, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_order_failed(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attach_provider_order(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_order_paid(text, text, integer, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_order_failed(text, text, text, text, text) TO service_role;

-- Unpaid orders older than a day are closed (run by the daily job).
CREATE OR REPLACE FUNCTION public.expire_stale_orders() RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH x AS (UPDATE orders SET status = 'expired' WHERE status = 'created' AND created_at < now() - interval '1 day' RETURNING 1)
  SELECT count(*)::int FROM x
$$;
REVOKE ALL ON FUNCTION public.expire_stale_orders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_orders() TO service_role;

-- ---------------------------------------------------------------------------
-- 5. my_billing() also says whether online payment is offered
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
    'payee_name',          coalesce(nullif(private.setting('upi_payee_name'), ''), 'Relok'),
    'online',              public.feature_on('billing_gateway')
  );
END;
$$;
REVOKE ALL ON FUNCTION public.my_billing() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_billing() TO authenticated;
