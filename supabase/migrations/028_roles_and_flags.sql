-- 028_roles_and_flags.sql  (MASTER_PLAN.md step 1.1)
--   * user_role gains 'broker'.
--   * Account-type rules (IMPLEMENTATION_PLAN D5):
--       tenant <-> owner        the member, through set_account_type() (unchanged)
--       tenant/owner -> broker  the member, through become_broker(), only while the 'brokers' switch is on
--       broker -> anything      admins only
--   * Feature switches: private.app_settings key 'features' holds a JSON object, e.g. {"brokers": true}.
--       public.feature_on(name)        true/false, callable by anyone (switch names are not secret)
--       public.enabled_features()      every switch that is on, for the app shell
--       public.set_feature(name, on)   admins with two-step verification only; audited
--     A missing switch counts as OFF, so a new feature ships dark.
--
-- Note: the new enum value is only compared as text below, so this file also works when the
-- migration runner wraps it in one transaction (a new enum value cannot be used in the same transaction).

ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'broker';

-- ---------------------------------------------------------------------------
-- 1. Feature switches
-- ---------------------------------------------------------------------------
-- Audit: a switch has no row id, so target_id is the admin who flipped it and the switch name goes in note.
ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_action_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_action_check CHECK (action IN (
  'suspend_user', 'restore_user', 'hide_listing', 'show_listing', 'report_status',
  'make_moderator', 'remove_moderator', 'export_data', 'appeal_granted', 'appeal_declined',
  'payment_approved', 'payment_rejected', 'payments_imported', 'feature_switched'));
ALTER TABLE public.admin_audit DROP CONSTRAINT IF EXISTS admin_audit_target_type_check;
ALTER TABLE public.admin_audit ADD CONSTRAINT admin_audit_target_type_check CHECK (target_type IN ('user', 'listing', 'report', 'appeal', 'payment', 'feature'));

-- Names allowed as switches (MASTER_PLAN.md §2.3). Unknown names are refused, so typos cannot create switches.
CREATE OR REPLACE FUNCTION private.feature_names() RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY['brokers','relocate','billing_gateway','featured','stays','visits','agreements','business',
               'cases','movein','verification','subscriptions','foreign','managed','tokens']
$$;

CREATE OR REPLACE FUNCTION public.feature_on(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, private AS $$
  SELECT coalesce((nullif(private.setting('features'), '')::jsonb ->> p_name)::boolean, false)
$$;

CREATE OR REPLACE FUNCTION public.enabled_features()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, private AS $$
  SELECT coalesce(array_agg(key ORDER BY key), '{}')
  FROM jsonb_each_text(coalesce(nullif(private.setting('features'), '')::jsonb, '{}'::jsonb))
  WHERE value = 'true' AND key = ANY (private.feature_names())
$$;

CREATE OR REPLACE FUNCTION public.set_feature(p_name text, p_on boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE cur jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can change feature switches' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NULL OR NOT (p_name = ANY (private.feature_names())) THEN
    RAISE EXCEPTION 'Unknown feature: %', p_name;
  END IF;
  SELECT coalesce(nullif(value, '')::jsonb, '{}'::jsonb) INTO cur FROM private.app_settings WHERE key = 'features';
  cur := jsonb_set(coalesce(cur, '{}'::jsonb), ARRAY[p_name], to_jsonb(coalesce(p_on, false)));
  INSERT INTO private.app_settings (key, value) VALUES ('features', cur::text)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
  INSERT INTO public.admin_audit (admin_id, action, target_type, target_id, note)
    VALUES (auth.uid(), 'feature_switched', 'feature', auth.uid(), p_name || CASE WHEN coalesce(p_on, false) THEN ' on' ELSE ' off' END);
END;
$$;

REVOKE ALL ON FUNCTION public.feature_on(text)            FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enabled_features()          FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_feature(text, boolean)  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.feature_on(text)           TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enabled_features()         TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_feature(text, boolean) TO authenticated;

-- ---------------------------------------------------------------------------
-- 2. Role guard: brokers stay brokers unless an admin changes them
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_user_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       AND NOT (
         -- tenant <-> owner, through set_account_type()
         (current_setting('relok.account_switch', true) = 'on'
            AND OLD.role::text IN ('tenant', 'owner') AND NEW.role::text IN ('tenant', 'owner'))
         -- tenant/owner -> broker, through become_broker()
         OR (current_setting('relok.become_broker', true) = 'on'
            AND OLD.role::text IN ('tenant', 'owner') AND NEW.role::text = 'broker')
       ) THEN
      RAISE EXCEPTION 'Only admins can change a user role';
    END IF;
    IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
      RAISE EXCEPTION 'Only admins can change account status';
    END IF;
    IF NEW.is_moderator IS DISTINCT FROM OLD.is_moderator THEN
      RAISE EXCEPTION 'Only admins can change moderators';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- set_account_type(): unchanged rules, but a broker now gets a clear message instead of a silent no-op.
CREATE OR REPLACE FUNCTION public.set_account_type(p_type text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE cur text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  IF p_type NOT IN ('tenant', 'owner') THEN
    RAISE EXCEPTION 'Choose tenant or owner';
  END IF;
  SELECT role::text INTO cur FROM users WHERE id = auth.uid();
  IF cur = 'broker' THEN
    RAISE EXCEPTION 'Broker accounts cannot switch type. Contact support.' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('relok.account_switch', 'on', true);   -- this transaction only
  UPDATE users SET role = p_type::user_role WHERE id = auth.uid() AND role::text IN ('tenant', 'owner');
  PERFORM set_config('relok.account_switch', 'off', true);
END;
$$;

-- become_broker(): one way only. Listing as a broker still needs identity checks and owner consent (later steps).
CREATE OR REPLACE FUNCTION public.become_broker()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE cur text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;
  IF NOT public.feature_on('brokers') THEN
    RAISE EXCEPTION 'Broker accounts are not open yet' USING ERRCODE = '42501';
  END IF;
  SELECT role::text INTO cur FROM users WHERE id = auth.uid();
  IF cur = 'broker' THEN RETURN; END IF;
  IF cur NOT IN ('tenant', 'owner') THEN
    RAISE EXCEPTION 'This account cannot become a broker' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('relok.become_broker', 'on', true);
  UPDATE users SET role = 'broker'::text::user_role WHERE id = auth.uid();
  PERFORM set_config('relok.become_broker', 'off', true);
END;
$$;

REVOKE ALL ON FUNCTION public.become_broker() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.become_broker() TO authenticated;
