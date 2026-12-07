-- 047_plans.sql  (MASTER_PLAN.md step 5.3, IMPLEMENTATION_PLAN.md §3.2)
-- Subscription plans, sold as prepaid periods (30 or 365 days) through the same orders and signed webhook as every
-- payment. Buying again extends from the current end (entitlements, migration 033). Automatic renewal (Razorpay
-- Subscriptions / UPI AutoPay) can come later without changing this model.
--
--   plans                 code, who it is for, prices, and limits as data (listings, success_fee_pct, …).
--   products plan_<code>_m / _y   what checkout sells; paying grants the entitlement 'plan_<code>' for 30 / 365 days.
--   my_plan(), plan_limit(user, key)   the active plan (else the free plan for the member's role) and its limits.
--
-- Enforced now:
--   * Owner Plus: up to N owner listings without the Rs 49 per-listing fee (migration 025's triggers are patched to ask
--     plan_covers_listing() before asking for payment).
--   * Partner plans: how many listings a broker may have (migration 046's gate is patched).
-- PG plans' booking commission applies once token bookings exist (Phase 7).

CREATE TABLE IF NOT EXISTS public.plans (
  code           text PRIMARY KEY CHECK (code ~ '^[a-z_]{3,25}$'),
  audience       text NOT NULL CHECK (audience IN ('owner', 'pg', 'partner', 'tenant')),
  name           text NOT NULL,
  monthly_paise  integer NOT NULL CHECK (monthly_paise >= 0),
  yearly_paise   integer CHECK (yearly_paise IS NULL OR yearly_paise >= 0),
  limits         jsonb NOT NULL DEFAULT '{}'::jsonb,
  perks          text[] NOT NULL DEFAULT '{}',
  is_free        boolean NOT NULL DEFAULT false,
  active         boolean NOT NULL DEFAULT true,
  sort           smallint NOT NULL DEFAULT 0
);
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plans FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.plans TO authenticated;
DROP POLICY IF EXISTS plans_select ON public.plans;
CREATE POLICY plans_select ON public.plans FOR SELECT TO authenticated USING (true);

INSERT INTO public.plans (code, audience, name, monthly_paise, yearly_paise, limits, perks, is_free, sort) VALUES
  ('owner_free',       'owner',   'Owner',            0,      NULL,    '{"listings": 1}', ARRAY['1 listing free', '₹49 for each extra listing, per 30 days'], true, 1),
  ('owner_plus',       'owner',   'Owner Plus',       49900,  499900,  '{"listings": 5}', ARRAY['Up to 5 listings, no per-listing fee', 'Priority support', 'Yearly: 2 months free'], false, 2),
  ('pg_basic',         'pg',      'PG Basic',         49900,  499000,  '{"listings": 3, "success_fee_pct": 6}', ARRAY['Up to 3 PG listings', '6% fee on bookings made through Relok'], false, 3),
  ('pg_pro',           'pg',      'PG Pro',           99900,  999000,  '{"listings": 6, "success_fee_pct": 4}', ARRAY['Up to 6 PG listings', '4% fee on bookings made through Relok'], false, 4),
  ('pg_plus',          'pg',      'PG Plus',          199900, 1999000, '{"listings": 15, "success_fee_pct": 3}', ARRAY['Up to 15 PG listings', '3% fee on bookings made through Relok'], false, 5),
  ('partner_free',     'partner', 'Partner',          0,      NULL,    '{"listings": 3}', ARRAY['Up to 3 listings', 'Owner consent and verified badge'], true, 6),
  ('partner_pro',      'partner', 'Partner Pro',      49900,  499900,  '{"listings": 25}', ARRAY['Up to 25 listings', 'Agreements at the partner price'], false, 7),
  ('partner_business', 'partner', 'Partner Business', 149900, 1499900, '{"listings": 100}', ARRAY['Up to 100 listings', 'Agreements at the partner price'], false, 8)
ON CONFLICT (code) DO NOTHING;

-- What checkout sells: one product per paid plan and period.
INSERT INTO public.products (code, name, price_paise, subject_type, grants, grants_days, active)
SELECT 'plan_' || p.code || '_' || per.k, p.name || CASE per.k WHEN 'm' THEN ', 1 month' ELSE ', 1 year' END,
       CASE per.k WHEN 'm' THEN p.monthly_paise ELSE p.yearly_paise END, 'user', 'plan_' || p.code, per.days, true
  FROM public.plans p CROSS JOIN (VALUES ('m', 30), ('y', 365)) AS per(k, days)
 WHERE NOT p.is_free AND (per.k = 'm' OR p.yearly_paise IS NOT NULL)
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- The active plan and its limits
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.active_plan(p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('code', pl.code, 'name', pl.name, 'audience', pl.audience, 'limits', pl.limits, 'until', e.valid_until, 'free', false)
    FROM public.entitlements e JOIN public.plans pl ON 'plan_' || pl.code = e.kind
   WHERE e.user_id = p_user AND e.subject_id = p_user AND e.revoked_at IS NULL AND e.valid_from <= now() AND e.valid_until > now()
   ORDER BY e.valid_from DESC LIMIT 1
$$;

CREATE OR REPLACE FUNCTION private.free_plan(p_user uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('code', pl.code, 'name', pl.name, 'audience', pl.audience, 'limits', pl.limits, 'until', NULL, 'free', true)
    FROM public.users u JOIN public.plans pl ON pl.code = CASE WHEN u.role::text = 'broker' THEN 'partner_free' ELSE 'owner_free' END
   WHERE u.id = p_user
$$;

CREATE OR REPLACE FUNCTION public.my_plan() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, private AS $$
  SELECT coalesce(private.active_plan(auth.uid()), private.free_plan(auth.uid()))
$$;

CREATE OR REPLACE FUNCTION private.plan_limit(p_user uuid, p_key text) RETURNS integer
LANGUAGE sql STABLE AS $$
  SELECT (coalesce(private.active_plan(p_user), private.free_plan(p_user)) -> 'limits' ->> p_key)::integer
$$;

-- An owner listing is covered by the plan (no per-listing fee) while the owner's OTHER live, owner-type listings
-- number fewer than the plan's listing limit. Only paid plans cover listings: the free plan keeps migration 025's
-- "first listing free" rule.
CREATE OR REPLACE FUNCTION private.plan_covers_listing(p_owner uuid, p_property uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT private.active_plan(p_owner) IS NOT NULL
     AND (SELECT count(*) FROM public.properties
           WHERE owner_id = p_owner AND posted_kind = 'owner' AND status = 'active' AND id IS DISTINCT FROM p_property)
         < coalesce(private.plan_limit(p_owner, 'listings'), 0)
$$;

-- ---------------------------------------------------------------------------
-- Patch the listing-fee triggers (025) and the broker gate (046), changing only the lines below.
-- Each replacement checks the exact text is there, so a later edit to those functions stops this migration.
-- ---------------------------------------------------------------------------
DO $$
DECLARE src text; old text; new text;
BEGIN
  -- 1. New owner listing: no payment needed when the plan covers it.
  SELECT pg_get_functiondef('public.properties_billing_insert()'::regprocedure) INTO src;
  old := 'IF EXISTS (SELECT 1 FROM properties WHERE owner_id = NEW.owner_id AND posted_kind = ''owner'') THEN';
  new := 'IF EXISTS (SELECT 1 FROM properties WHERE owner_id = NEW.owner_id AND posted_kind = ''owner'') AND NOT private.plan_covers_listing(NEW.owner_id, NEW.id) THEN';
  IF position(old IN src) = 0 THEN RAISE EXCEPTION 'properties_billing_insert changed since 025; update 047 by hand'; END IF;
  EXECUTE replace(src, old, new);

  -- 2. Putting a listing live: allowed when the plan covers it.
  SELECT pg_get_functiondef('public.properties_billing_update()'::regprocedure) INTO src;
  old := 'IF private.payment_just_approved(NEW.id) THEN RETURN NEW; END IF;';
  new := 'IF private.payment_just_approved(NEW.id) THEN RETURN NEW; END IF;
    IF private.plan_covers_listing(NEW.owner_id, NEW.id) THEN NEW.needs_payment := false; RETURN NEW; END IF;   -- migration 047';
  IF position(old IN src) = 0 THEN RAISE EXCEPTION 'properties_billing_update changed since 025; update 047 by hand'; END IF;
  EXECUTE replace(src, old, new);

  -- 3. Brokers: how many listings their plan allows.
  SELECT pg_get_functiondef('public.properties_broker_gate()'::regprocedure) INTO src;
  old := 'NEW.status := ''paused'';                            -- live only after the owner''s consent';
  new := 'IF (SELECT count(*) FROM properties WHERE owner_id = NEW.owner_id AND status <> ''deleted'') >= coalesce(private.plan_limit(NEW.owner_id, ''listings''), 3) THEN
      RAISE EXCEPTION ''Your plan allows % listings. Upgrade to Partner Pro or Business for more.'', coalesce(private.plan_limit(NEW.owner_id, ''listings''), 3) USING ERRCODE = ''P0001'';
    END IF;
    NEW.status := ''paused'';                            -- live only after the owner''s consent';
  IF position(old IN src) = 0 THEN RAISE EXCEPTION 'properties_broker_gate changed since 046; update 047 by hand'; END IF;
  EXECUTE replace(src, old, new);

  -- 4. Admins can grant plans (launch offers), like the other entitlements.
  SELECT pg_get_functiondef('public.grant_entitlement_admin(uuid,text,uuid,integer,text)'::regprocedure) INTO src;
  old := 'IF p_kind NOT IN (''featured'', ''priority'', ''spotlight'', ''listing_live'') THEN';
  new := 'IF p_kind NOT IN (''featured'', ''priority'', ''spotlight'', ''listing_live'') AND p_kind NOT IN (SELECT ''plan_'' || code FROM plans WHERE NOT is_free) THEN';
  IF position(old IN src) = 0 THEN RAISE EXCEPTION 'grant_entitlement_admin changed since 033; update 047 by hand'; END IF;
  src := replace(src, old, new);
  old := 'stype := CASE WHEN p_kind = ''priority'' THEN ''user'' ELSE ''listing'' END;';
  new := 'stype := CASE WHEN p_kind = ''priority'' OR p_kind LIKE ''plan\_%'' THEN ''user'' ELSE ''listing'' END;';
  IF position(old IN src) = 0 THEN RAISE EXCEPTION 'grant_entitlement_admin changed since 033; update 047 by hand'; END IF;
  EXECUTE replace(src, old, new);
END $$;

REVOKE ALL ON FUNCTION public.my_plan() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_plan() TO authenticated;
