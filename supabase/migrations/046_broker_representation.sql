-- 046_broker_representation.sql  (MASTER_PLAN.md step 5.2, IMPLEMENTATION_PLAN.md §6.5)
-- Brokers list places for owners, openly and with the owner's consent.
--
--   listing_representations  one per broker listing: the owner's name and mobile, the brokerage (months of rent),
--                            a consent link (token, only its SHA-256 stored) and a one-time code sent to the OWNER's
--                            mobile (only its SHA-256 stored, 10 minutes, 5 tries). The owner approves on a public page
--                            with the code, or declines; later they can revoke from the same link.
--   Trigger on properties    a listing whose owner_id is a broker can only be live while its representation is confirmed
--                            AND the broker is verified (migration 045). Inserts start paused. Revoking pauses it.
--   listing_broker()         for the listing page: "Listed by a verified broker with the owner's consent · N months".
-- The broker never sees the code: it is sent to the owner by SMS/WhatsApp (or, in development only, written to the
-- server log). Behind the 'brokers' switch.

CREATE TABLE IF NOT EXISTS public.listing_representations (
  property_id        uuid PRIMARY KEY REFERENCES public.properties(id) ON DELETE CASCADE,
  broker_id          uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  owner_name         text NOT NULL CHECK (char_length(owner_name) BETWEEN 2 AND 100),
  owner_phone        text NOT NULL CHECK (owner_phone ~ '^\+91[6-9][0-9]{9}$'),
  brokerage_months   numeric(3,1) NOT NULL CHECK (brokerage_months BETWEEN 0 AND 2),
  status             text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'declined', 'revoked')),
  token_hash         text NOT NULL UNIQUE,
  otp_hash           text,
  otp_expires_at     timestamptz,
  otp_attempts       smallint NOT NULL DEFAULT 0,
  otp_sent_count     smallint NOT NULL DEFAULT 0,
  confirmed_at       timestamptz,
  decided_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_representations_broker ON public.listing_representations (broker_id);

ALTER TABLE public.listing_representations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listing_representations FROM PUBLIC, anon, authenticated;
GRANT SELECT (property_id, broker_id, owner_name, brokerage_months, status, confirmed_at, decided_at, created_at, otp_sent_count)
  ON public.listing_representations TO authenticated;          -- never the phone, token or code hashes
DROP POLICY IF EXISTS representations_select ON public.listing_representations;
CREATE POLICY representations_select ON public.listing_representations FOR SELECT TO authenticated USING (broker_id = auth.uid() OR public.is_staff());

CREATE OR REPLACE FUNCTION private.sha(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;

-- ---------------------------------------------------------------------------
-- The gate on properties
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.broker_listing_may_go_live(p_property uuid, p_owner uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM public.listing_representations WHERE property_id = p_property AND status = 'confirmed')
     AND public.is_verified(p_owner, 'broker')
$$;

CREATE OR REPLACE FUNCTION public.properties_broker_gate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.owner_id AND role::text = 'broker') THEN RETURN NEW; END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;      -- the service key (consent and revoke functions run as definer)
  IF TG_OP = 'INSERT' THEN
    IF NOT public.feature_on('brokers') THEN RAISE EXCEPTION 'Broker listings are not open yet.' USING ERRCODE = 'P0001'; END IF;
    NEW.status := 'paused';                            -- live only after the owner's consent
    RETURN NEW;
  END IF;
  IF NEW.status = 'active' AND OLD.status IS DISTINCT FROM 'active' AND NOT private.broker_listing_may_go_live(NEW.id, NEW.owner_id) THEN
    RAISE EXCEPTION 'This listing goes live once the owner approves it and your broker check is approved.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS properties_broker_gate ON public.properties;
-- Named to run after the billing triggers (alphabetical): the broker rule has the last word.
CREATE TRIGGER properties_zz_broker_gate BEFORE INSERT OR UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.properties_broker_gate();

-- ---------------------------------------------------------------------------
-- Broker: ask the owner for consent. Returns the raw link token and code ONCE, for the server to send to the
-- owner's mobile. The server never shows them to the broker.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_owner_consent(p_property uuid, p_owner_name text, p_owner_phone text, p_brokerage_months numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE
  me uuid := auth.uid();
  phone text := regexp_replace(coalesce(p_owner_phone, ''), '[^0-9]', '', 'g');
  token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  -- From gen_random_uuid() (cryptographically random), not random(): the code guards a listing going live.
  code text := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0');
  r listing_representations%ROWTYPE;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_on('brokers') THEN RAISE EXCEPTION 'Broker listings are not open yet.' USING ERRCODE = 'P0001'; END IF;
  IF NOT EXISTS (SELECT 1 FROM users WHERE id = me AND role::text = 'broker') THEN RAISE EXCEPTION 'Only broker accounts list for owners' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM properties WHERE id = p_property AND owner_id = me AND status <> 'deleted') THEN RAISE EXCEPTION 'Listing not found' USING ERRCODE = 'P0001'; END IF;
  phone := CASE WHEN length(phone) = 12 AND left(phone, 2) = '91' THEN '+' || phone WHEN length(phone) = 10 THEN '+91' || phone ELSE '+' || phone END;
  IF phone !~ '^\+91[6-9][0-9]{9}$' THEN RAISE EXCEPTION 'Enter the owner''s Indian mobile number' USING ERRCODE = 'P0001'; END IF;
  IF phone = (SELECT '+' || ltrim(coalesce(u.phone, ''), '+') FROM users u WHERE u.id = me) THEN
    RAISE EXCEPTION 'That is your own number. The owner must approve from their own phone.' USING ERRCODE = 'P0001';
  END IF;
  IF p_brokerage_months IS NULL OR p_brokerage_months NOT BETWEEN 0 AND 2 THEN RAISE EXCEPTION 'Brokerage is 0 to 2 months of rent' USING ERRCODE = 'P0001'; END IF;

  SELECT * INTO r FROM listing_representations WHERE property_id = p_property FOR UPDATE;
  IF FOUND AND r.status = 'confirmed' THEN RAISE EXCEPTION 'The owner has already approved this listing' USING ERRCODE = 'P0001'; END IF;
  IF FOUND AND r.otp_sent_count >= 5 THEN RAISE EXCEPTION 'The owner has been sent 5 codes. Ask them to use the last one, or write to Relok.' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO listing_representations (property_id, broker_id, owner_name, owner_phone, brokerage_months, token_hash, otp_hash, otp_expires_at, otp_sent_count)
  VALUES (p_property, me, trim(p_owner_name), phone, p_brokerage_months, private.sha(token), private.sha(code), now() + interval '10 minutes', 1)
  ON CONFLICT (property_id) DO UPDATE SET owner_name = EXCLUDED.owner_name, owner_phone = EXCLUDED.owner_phone, brokerage_months = EXCLUDED.brokerage_months,
    status = 'pending', token_hash = EXCLUDED.token_hash, otp_hash = EXCLUDED.otp_hash, otp_expires_at = EXCLUDED.otp_expires_at, otp_attempts = 0,
    otp_sent_count = listing_representations.otp_sent_count + 1, updated_at = now();
  RETURN jsonb_build_object('token', token, 'code', code, 'phone', phone);
END;
$$;

-- ---------------------------------------------------------------------------
-- The owner (no account needed): public page /consent/[token]
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consent_preview(p_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, private AS $$
  SELECT jsonb_build_object('status', r.status, 'owner_name', r.owner_name, 'brokerage_months', r.brokerage_months,
                            'broker', coalesce(pf.full_name, 'A broker'), 'broker_verified', public.is_verified(r.broker_id, 'broker'),
                            'title', p.title, 'locality', p.locality, 'city', p.city, 'rent', p.monthly_rent,
                            'phone_hint', '••••••' || right(r.owner_phone, 4))
    FROM listing_representations r JOIN properties p ON p.id = r.property_id LEFT JOIN profiles pf ON pf.user_id = r.broker_id
   WHERE r.token_hash = private.sha(p_token) AND p.status <> 'deleted'
$$;

CREATE OR REPLACE FUNCTION public.consent_decide(p_token text, p_code text, p_decision text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE r listing_representations%ROWTYPE;
BEGIN
  IF p_decision NOT IN ('approve', 'decline', 'revoke') THEN RAISE EXCEPTION 'Unknown choice' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO r FROM listing_representations WHERE token_hash = private.sha(p_token) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This link is not valid' USING ERRCODE = 'P0001'; END IF;

  IF p_decision = 'approve' THEN
    IF r.status <> 'pending' THEN RAISE EXCEPTION 'This request was already answered' USING ERRCODE = 'P0001'; END IF;
    IF r.otp_attempts >= 5 THEN RAISE EXCEPTION 'Too many wrong codes. Ask the broker to send a new one.' USING ERRCODE = 'P0001'; END IF;
    IF r.otp_expires_at < now() THEN RAISE EXCEPTION 'The code has expired. Ask the broker to send a new one.' USING ERRCODE = 'P0001'; END IF;
    IF r.otp_hash IS DISTINCT FROM private.sha(coalesce(p_code, '')) THEN
      UPDATE listing_representations SET otp_attempts = otp_attempts + 1 WHERE property_id = r.property_id;
      RETURN 'wrong_code';
    END IF;
    UPDATE listing_representations SET status = 'confirmed', confirmed_at = now(), decided_at = now(), otp_hash = NULL, updated_at = now()
     WHERE property_id = r.property_id;
    RETURN 'approved';
  ELSIF p_decision = 'decline' THEN
    IF r.status <> 'pending' THEN RAISE EXCEPTION 'This request was already answered' USING ERRCODE = 'P0001'; END IF;
    UPDATE listing_representations SET status = 'declined', decided_at = now(), otp_hash = NULL, updated_at = now() WHERE property_id = r.property_id;
    RETURN 'declined';
  ELSE
    -- Revoke: the owner withdraws an earlier approval; the listing stops showing at once.
    IF r.status <> 'confirmed' THEN RAISE EXCEPTION 'There is nothing to revoke' USING ERRCODE = 'P0001'; END IF;
    UPDATE listing_representations SET status = 'revoked', decided_at = now(), updated_at = now() WHERE property_id = r.property_id;
    UPDATE properties SET status = 'paused' WHERE id = r.property_id AND status = 'active';
    RETURN 'revoked';
  END IF;
END;
$$;

-- For the listing page.
CREATE OR REPLACE FUNCTION public.listing_broker(p_property uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('brokerage_months', r.brokerage_months, 'verified', public.is_verified(r.broker_id, 'broker'), 'owner_consent', r.status = 'confirmed')
    FROM listing_representations r WHERE r.property_id = p_property
$$;

REVOKE ALL ON FUNCTION public.request_owner_consent(uuid, text, text, numeric) FROM PUBLIC, anon;
-- Revoke from authenticated too: Supabase grants new functions to anon and authenticated directly, not through PUBLIC.
-- Otherwise a signed-in broker could approve their own listing.
REVOKE ALL ON FUNCTION public.consent_preview(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consent_decide(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.listing_broker(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_owner_consent(uuid, text, text, numeric) TO authenticated;
-- The consent page works signed out; the server calls these with the service key after rate limits.
GRANT EXECUTE ON FUNCTION public.consent_preview(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.consent_decide(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.listing_broker(uuid) TO authenticated;
