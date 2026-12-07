-- 045_verification.sql  (MASTER_PLAN.md step 5.1, IMPLEMENTATION_PLAN.md §6.1-6.2)
-- What Relok has checked about a member, kept apart from their role and plan (D2).
--
--   verifications           one per check: identity (anyone), ownership (an owner, for one listing), broker (a broker).
--                           Identity goes through a KYC provider (DigiLocker; a stand-in until it is connected) and
--                           stores ONLY the result: name match and the last 4 digits. Never the Aadhaar number.
--                           Ownership and broker checks are documents that staff review.
--   verification_documents  files in the private 'documents' bucket at {user_id}/{verification_id}/{file}. Staff open
--                           them through 60-second signed links, every opening logged in verification_events.
--                           Deleted 90 days after the decision (purge_verification_documents, daily job).
--   is_verified(user, kind) / listing_owner_verified(listing)  for the badges.
-- Behind the 'verification' switch.

CREATE TABLE IF NOT EXISTS public.verifications (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('identity', 'ownership', 'broker')),
  property_id       uuid REFERENCES public.properties(id) ON DELETE CASCADE,       -- ownership only
  status            text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  provider          text CHECK (provider IS NULL OR provider IN ('stub', 'digilocker', 'manual')),
  provider_ref      text CHECK (provider_ref IS NULL OR char_length(provider_ref) <= 120),
  verified_name     text CHECK (verified_name IS NULL OR char_length(verified_name) <= 120),
  name_match        boolean,
  masked_id_last4   text CHECK (masked_id_last4 IS NULL OR masked_id_last4 ~ '^[0-9]{4}$'),
  doc_type          text CHECK (doc_type IS NULL OR doc_type IN ('property_tax', 'electricity_bill', 'index_copy', 'sale_deed', 'pan', 'gst', 'rera')),
  reason            text CHECK (reason IS NULL OR char_length(reason) <= 300),
  reviewed_by       uuid REFERENCES public.users(id) ON DELETE SET NULL,
  decided_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'ownership') = (property_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_verifications_user ON public.verifications (user_id, kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verifications_queue ON public.verifications (status, created_at) WHERE status = 'pending';
-- One open check of each kind (and per listing for ownership).
CREATE UNIQUE INDEX IF NOT EXISTS idx_verifications_one_pending ON public.verifications (user_id, kind, coalesce(property_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS public.verification_documents (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_id  uuid NOT NULL REFERENCES public.verifications(id) ON DELETE CASCADE,
  storage_path     text NOT NULL UNIQUE,
  delete_after     timestamptz,
  deleted_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.verification_events (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  verification_id  uuid NOT NULL REFERENCES public.verifications(id) ON DELETE CASCADE,
  actor_id         uuid REFERENCES public.users(id) ON DELETE SET NULL,
  event            text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.verifications, public.verification_documents, public.verification_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.verifications, public.verification_documents TO authenticated;
GRANT SELECT ON public.verification_events TO authenticated;
DROP POLICY IF EXISTS verifications_select ON public.verifications;
CREATE POLICY verifications_select ON public.verifications FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_staff());
DROP POLICY IF EXISTS verification_documents_select ON public.verification_documents;
CREATE POLICY verification_documents_select ON public.verification_documents FOR SELECT TO authenticated
  USING (public.is_staff() OR EXISTS (SELECT 1 FROM verifications v WHERE v.id = verification_id AND v.user_id = auth.uid()));
DROP POLICY IF EXISTS verification_events_select ON public.verification_events;
CREATE POLICY verification_events_select ON public.verification_events FOR SELECT TO authenticated USING (public.is_staff());

-- Badges -----------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_verified(p_user uuid, p_kind text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM verifications WHERE user_id = p_user AND kind = p_kind AND status = 'approved')
$$;
CREATE OR REPLACE FUNCTION public.listing_owner_verified(p_property uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM verifications v JOIN properties p ON p.id = v.property_id
                  WHERE v.property_id = p_property AND v.kind = 'ownership' AND v.status = 'approved' AND v.user_id = p.owner_id)
$$;

-- Member: start a document check (ownership of one listing, or broker business papers). Returns the id; the browser then
-- uploads files to documents/{user_id}/{verification_id}/… and calls attach_verification_document for each.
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
  ELSE
    RAISE EXCEPTION 'Unknown check' USING ERRCODE = 'P0001';
  END IF;
  SELECT id INTO new_id FROM verifications WHERE user_id = me AND kind = p_kind AND property_id IS NOT DISTINCT FROM p_property AND status = 'pending';
  IF new_id IS NOT NULL THEN
    UPDATE verifications SET doc_type = p_doc_type WHERE id = new_id;   -- reuse the open one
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

CREATE OR REPLACE FUNCTION public.attach_verification_document(p_verification uuid, p_path text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v verifications%ROWTYPE;
BEGIN
  SELECT * INTO v FROM verifications WHERE id = p_verification AND user_id = auth.uid() AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'Check not found' USING ERRCODE = 'P0001'; END IF;
  IF p_path !~ ('^' || auth.uid()::text || '/' || p_verification::text || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$') THEN
    RAISE EXCEPTION 'Invalid file' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM verification_documents WHERE verification_id = p_verification) >= 5 THEN RAISE EXCEPTION 'Up to 5 files' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO verification_documents (verification_id, storage_path) VALUES (p_verification, p_path) ON CONFLICT (storage_path) DO NOTHING;
END;
$$;

-- Identity through the KYC provider (server only: the service key, after the provider's result). The stand-in calls
-- the same function. Approved automatically when the name matches the profile; otherwise it waits for staff.
CREATE OR REPLACE FUNCTION public.record_identity_result(p_user uuid, p_provider text, p_ref text, p_name text, p_last4 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE profile_name text; matches boolean; new_id uuid;
BEGIN
  IF p_provider NOT IN ('stub', 'digilocker') THEN RAISE EXCEPTION 'Unknown provider' USING ERRCODE = 'P0001'; END IF;
  SELECT full_name INTO profile_name FROM profiles WHERE user_id = p_user;
  matches := lower(regexp_replace(coalesce(profile_name, ''), '[^a-zA-Z]', '', 'g')) = lower(regexp_replace(coalesce(p_name, ''), '[^a-zA-Z]', '', 'g'))
             AND coalesce(profile_name, '') <> '';
  UPDATE verifications SET status = 'expired' WHERE user_id = p_user AND kind = 'identity' AND status = 'pending';
  INSERT INTO verifications (user_id, kind, status, provider, provider_ref, verified_name, name_match, masked_id_last4, decided_at)
  VALUES (p_user, 'identity', CASE WHEN matches THEN 'approved' ELSE 'pending' END, p_provider, left(p_ref, 120), left(trim(p_name), 120), matches,
          CASE WHEN p_last4 ~ '^[0-9]{4}$' THEN p_last4 END, CASE WHEN matches THEN now() END)
  RETURNING id INTO new_id;
  INSERT INTO verification_events (verification_id, event) VALUES (new_id, CASE WHEN matches THEN 'auto_approved' ELSE 'needs_review' END);
  RETURN jsonb_build_object('id', new_id, 'status', CASE WHEN matches THEN 'approved' ELSE 'pending' END, 'name_match', matches);
END;
$$;

-- Staff ------------------------------------------------------------------------------------------------
-- Log every time staff open a document (the app then makes a 60-second signed link).
CREATE OR REPLACE FUNCTION public.staff_open_verification_document(p_document uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d verification_documents%ROWTYPE;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO d FROM verification_documents WHERE id = p_document AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Document not found' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO verification_events (verification_id, actor_id, event) VALUES (d.verification_id, auth.uid(), 'document_opened');
  RETURN d.storage_path;
END;
$$;

CREATE OR REPLACE FUNCTION public.staff_decide_verification(p_verification uuid, p_approve boolean, p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v verifications%ROWTYPE;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v FROM verifications WHERE id = p_verification FOR UPDATE;
  IF NOT FOUND OR v.status <> 'pending' THEN RAISE EXCEPTION 'Only a pending check can be decided' USING ERRCODE = 'P0001'; END IF;
  IF v.user_id = auth.uid() THEN RAISE EXCEPTION 'You cannot decide your own check' USING ERRCODE = '42501'; END IF;
  IF NOT p_approve AND coalesce(trim(p_reason), '') = '' THEN RAISE EXCEPTION 'Say why, so the member can fix it' USING ERRCODE = 'P0001'; END IF;
  IF v.kind IN ('ownership', 'broker') AND p_approve AND NOT EXISTS (SELECT 1 FROM verification_documents WHERE verification_id = v.id) THEN
    RAISE EXCEPTION 'There is no document to approve' USING ERRCODE = 'P0001';
  END IF;
  UPDATE verifications SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END, reason = nullif(left(trim(p_reason), 300), ''),
                           reviewed_by = auth.uid(), decided_at = now() WHERE id = v.id;
  UPDATE verification_documents SET delete_after = now() + interval '90 days' WHERE verification_id = v.id;
  INSERT INTO verification_events (verification_id, actor_id, event) VALUES (v.id, auth.uid(), CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END);
  RETURN jsonb_build_object('user_id', v.user_id, 'kind', v.kind, 'status', CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END);
END;
$$;

CREATE OR REPLACE FUNCTION public.staff_verification_queue()
RETURNS TABLE (id uuid, kind text, status text, user_id uuid, member_name text, member_email text, profile_name text, verified_name text,
               name_match boolean, doc_type text, property_id uuid, property_title text, documents jsonb, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT v.id, v.kind, v.status, v.user_id, pf.full_name, u.email, pf.full_name, v.verified_name, v.name_match, v.doc_type, v.property_id, p.title,
         coalesce((SELECT jsonb_agg(jsonb_build_object('id', d.id, 'name', split_part(d.storage_path, '/', 3))) FROM verification_documents d
                    WHERE d.verification_id = v.id AND d.deleted_at IS NULL), '[]'::jsonb),
         v.created_at
    FROM verifications v JOIN users u ON u.id = v.user_id LEFT JOIN profiles pf ON pf.user_id = v.user_id LEFT JOIN properties p ON p.id = v.property_id
   WHERE v.status = 'pending' ORDER BY v.created_at LIMIT 200;
END;
$$;

-- Daily job: documents past their deletion date. Returns their storage paths; the job removes the files.
CREATE OR REPLACE FUNCTION public.purge_verification_documents()
RETURNS text[] LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH gone AS (UPDATE verification_documents SET deleted_at = now() WHERE deleted_at IS NULL AND delete_after <= now() RETURNING storage_path)
  SELECT coalesce(array_agg(storage_path), '{}') FROM gone
$$;

-- Private bucket: members upload only into their own folder for one of their pending checks; nobody but staff reads.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('documents', 'documents', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.verification_folder_ok(p_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT split_part(p_name, '/', 1) = auth.uid()::text
     AND EXISTS (SELECT 1 FROM verifications v WHERE v.id::text = split_part(p_name, '/', 2) AND v.user_id = auth.uid() AND v.status = 'pending')
$$;
REVOKE ALL ON FUNCTION public.verification_folder_ok(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verification_folder_ok(text) TO authenticated;
DROP POLICY IF EXISTS documents_member_upload ON storage.objects;
CREATE POLICY documents_member_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'documents' AND public.verification_folder_ok(name));
DROP POLICY IF EXISTS documents_staff_read ON storage.objects;
CREATE POLICY documents_staff_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'documents' AND public.is_staff());

REVOKE ALL ON FUNCTION public.is_verified(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listing_owner_verified(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.start_document_check(text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.attach_verification_document(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_identity_result(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.staff_open_verification_document(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.staff_decide_verification(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.staff_verification_queue() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.purge_verification_documents() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_verified(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listing_owner_verified(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_document_check(text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.attach_verification_document(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_identity_result(uuid, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.staff_open_verification_document(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_decide_verification(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_verification_queue() TO authenticated;
GRANT EXECUTE ON FUNCTION public.purge_verification_documents() TO service_role;
