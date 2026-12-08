-- 049_id_checks.sql  (launch cleanup: ID verification lives in the profile)
-- Aadhaar for every member, PAN for owners and brokers. Each is checked through DigiLocker when a provider is connected
-- (record_identity_result, server only); otherwise the member uploads the document and Relok staff check it by hand
-- (start_document_check + attach_verification_document, the same private bucket and 90-day purge as migration 045).
--
--   verifications.kind      + 'pan'
--   verifications.doc_type  + 'aadhaar'  (the masked copy from UIDAI or DigiLocker: the full number is never kept)
--   masked_id_last4         also letters, because a PAN ends in one (ABCDE1234F -> 234F)

ALTER TABLE public.verifications DROP CONSTRAINT IF EXISTS verifications_kind_check;
ALTER TABLE public.verifications ADD CONSTRAINT verifications_kind_check CHECK (kind IN ('identity', 'pan', 'ownership', 'broker'));
ALTER TABLE public.verifications DROP CONSTRAINT IF EXISTS verifications_doc_type_check;
ALTER TABLE public.verifications ADD CONSTRAINT verifications_doc_type_check
  CHECK (doc_type IS NULL OR doc_type IN ('property_tax', 'electricity_bill', 'index_copy', 'sale_deed', 'pan', 'gst', 'rera', 'aadhaar'));
ALTER TABLE public.verifications DROP CONSTRAINT IF EXISTS verifications_masked_id_last4_check;
ALTER TABLE public.verifications ADD CONSTRAINT verifications_masked_id_last4_check CHECK (masked_id_last4 IS NULL OR masked_id_last4 ~ '^[0-9A-Z]{4}$');

-- Member: start a manual check. Adds Aadhaar (anyone) and PAN (owners and brokers) to migration 045's kinds.
CREATE OR REPLACE FUNCTION public.start_document_check(p_kind text, p_doc_type text, p_property uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); new_id uuid;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_on('verification') THEN RAISE EXCEPTION 'Verification is not open yet.' USING ERRCODE = 'P0001'; END IF;
  IF p_kind = 'ownership' THEN
    IF p_doc_type NOT IN ('property_tax', 'electricity_bill', 'index_copy', 'sale_deed') THEN RAISE EXCEPTION 'Choose a property document' USING ERRCODE = 'P0001'; END IF;
    IF NOT EXISTS (SELECT 1 FROM properties WHERE id = p_property AND owner_id = me AND status <> 'deleted') THEN RAISE EXCEPTION 'Listing not found' USING ERRCODE = 'P0001'; END IF;
  ELSIF p_kind = 'broker' THEN
    IF p_doc_type NOT IN ('pan', 'gst', 'rera') THEN RAISE EXCEPTION 'Choose PAN, GST or RERA' USING ERRCODE = 'P0001'; END IF;
    p_property := NULL;
  ELSIF p_kind = 'identity' THEN
    IF p_doc_type <> 'aadhaar' THEN RAISE EXCEPTION 'Upload your masked Aadhaar' USING ERRCODE = 'P0001'; END IF;
    IF public.is_verified(me, 'identity') THEN RAISE EXCEPTION 'Your Aadhaar is already verified' USING ERRCODE = 'P0001'; END IF;
    p_property := NULL;
  ELSIF p_kind = 'pan' THEN
    IF p_doc_type <> 'pan' THEN RAISE EXCEPTION 'Upload your PAN card' USING ERRCODE = 'P0001'; END IF;
    IF NOT EXISTS (SELECT 1 FROM users WHERE id = me AND role::text IN ('owner', 'broker')) THEN
      RAISE EXCEPTION 'PAN is checked for owners and brokers only' USING ERRCODE = 'P0001';
    END IF;
    IF public.is_verified(me, 'pan') THEN RAISE EXCEPTION 'Your PAN is already verified' USING ERRCODE = 'P0001'; END IF;
    p_property := NULL;
  ELSE
    RAISE EXCEPTION 'Unknown check' USING ERRCODE = 'P0001';
  END IF;
  SELECT id INTO new_id FROM verifications WHERE user_id = me AND kind = p_kind AND property_id IS NOT DISTINCT FROM p_property AND status = 'pending';
  IF new_id IS NOT NULL THEN
    UPDATE verifications SET doc_type = p_doc_type, provider = 'manual' WHERE id = new_id;   -- reuse the open one
    RETURN new_id;
  END IF;
  IF (SELECT count(*) FROM verifications WHERE user_id = me AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Too many checks today. Please try again tomorrow.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO verifications (user_id, kind, property_id, provider, doc_type) VALUES (me, p_kind, p_property, 'manual', p_doc_type) RETURNING id INTO new_id;
  INSERT INTO verification_events (verification_id, actor_id, event) VALUES (new_id, me, 'started');
  RETURN new_id;
END;
$$;

-- DigiLocker (or the test stand-in), for Aadhaar or PAN. Server only. Approved automatically when the name matches
-- the profile; otherwise it waits for staff.
DROP FUNCTION IF EXISTS public.record_identity_result(uuid, text, text, text, text);
CREATE OR REPLACE FUNCTION public.record_identity_result(p_user uuid, p_provider text, p_ref text, p_name text, p_last4 text, p_kind text DEFAULT 'identity')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE profile_name text; matches boolean; new_id uuid; last4 text := upper(coalesce(p_last4, ''));
BEGIN
  IF p_provider NOT IN ('stub', 'digilocker') THEN RAISE EXCEPTION 'Unknown provider' USING ERRCODE = 'P0001'; END IF;
  IF p_kind NOT IN ('identity', 'pan') THEN RAISE EXCEPTION 'Unknown check' USING ERRCODE = 'P0001'; END IF;
  SELECT full_name INTO profile_name FROM profiles WHERE user_id = p_user;
  matches := lower(regexp_replace(coalesce(profile_name, ''), '[^a-zA-Z]', '', 'g')) = lower(regexp_replace(coalesce(p_name, ''), '[^a-zA-Z]', '', 'g'))
             AND coalesce(profile_name, '') <> '';
  UPDATE verifications SET status = 'expired' WHERE user_id = p_user AND kind = p_kind AND status = 'pending';
  INSERT INTO verifications (user_id, kind, status, provider, provider_ref, verified_name, name_match, masked_id_last4, decided_at)
  VALUES (p_user, p_kind, CASE WHEN matches THEN 'approved' ELSE 'pending' END, p_provider, left(p_ref, 120), left(trim(p_name), 120), matches,
          CASE WHEN p_kind = 'identity' AND last4 ~ '^[0-9]{4}$' THEN last4
               WHEN p_kind = 'pan' AND last4 ~ '^[0-9]{3}[A-Z]$' THEN last4 END,
          CASE WHEN matches THEN now() END)
  RETURNING id INTO new_id;
  INSERT INTO verification_events (verification_id, event) VALUES (new_id, CASE WHEN matches THEN 'auto_approved' ELSE 'needs_review' END);
  RETURN jsonb_build_object('id', new_id, 'status', CASE WHEN matches THEN 'approved' ELSE 'pending' END, 'name_match', matches);
END;
$$;

-- Staff: a manual check (any kind) can only be approved with a document to look at.
CREATE OR REPLACE FUNCTION public.staff_decide_verification(p_verification uuid, p_approve boolean, p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v verifications%ROWTYPE;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v FROM verifications WHERE id = p_verification FOR UPDATE;
  IF NOT FOUND OR v.status <> 'pending' THEN RAISE EXCEPTION 'Only a pending check can be decided' USING ERRCODE = 'P0001'; END IF;
  IF v.user_id = auth.uid() THEN RAISE EXCEPTION 'You cannot decide your own check' USING ERRCODE = '42501'; END IF;
  IF NOT p_approve AND coalesce(trim(p_reason), '') = '' THEN RAISE EXCEPTION 'Say why, so the member can fix it' USING ERRCODE = 'P0001'; END IF;
  IF (v.kind IN ('ownership', 'broker') OR v.provider = 'manual') AND p_approve
     AND NOT EXISTS (SELECT 1 FROM verification_documents WHERE verification_id = v.id) THEN
    RAISE EXCEPTION 'There is no document to approve' USING ERRCODE = 'P0001';
  END IF;
  UPDATE verifications SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END, reason = nullif(left(trim(p_reason), 300), ''),
                           reviewed_by = auth.uid(), decided_at = now() WHERE id = v.id;
  UPDATE verification_documents SET delete_after = now() + interval '90 days' WHERE verification_id = v.id;
  INSERT INTO verification_events (verification_id, actor_id, event) VALUES (v.id, auth.uid(), CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END);
  RETURN jsonb_build_object('user_id', v.user_id, 'kind', v.kind, 'status', CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END);
END;
$$;

REVOKE ALL ON FUNCTION public.start_document_check(text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_document_check(text, text, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.record_identity_result(uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_identity_result(uuid, text, text, text, text, text) TO service_role;
REVOKE ALL ON FUNCTION public.staff_decide_verification(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_decide_verification(uuid, boolean, text) TO authenticated;
