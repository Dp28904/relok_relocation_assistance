-- 039_after_signing.sql  (MASTER_PLAN.md steps 3.2 part B and 3.3)
-- What happens after an agreement is signed:
--   police_registrations  one per signed agreement, created automatically. Gujarat Police has no API, so Relok
--                         guides the owner through the Citizen Portal and records what happened (owner updates it).
--   handover_reports      move-in and move-out records: meter readings, condition notes, photos (private bucket
--                         'handover', path {agreement_id}/{report_id}/{file}). One side writes it, the other
--                         confirms it, and then it cannot be changed: the record used if the deposit is disputed.
--   renewals              agreements.renewed_from links a renewal to the one it continues; renewal_reminded_at
--                         marks the reminder (30 days before the end) as sent. renew_agreement() starts the new
--                         draft with the same terms from the day after the old one ends.
-- Parties of the agreement (and admins) can read all of it.

-- ---------------------------------------------------------------------------
-- Police registration
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.police_registrations (
  agreement_id   uuid PRIMARY KEY REFERENCES public.agreements(id) ON DELETE CASCADE,
  status         text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'submitted', 'acknowledged')),
  reference      text CHECK (reference IS NULL OR char_length(reference) <= 60),
  submitted_at   timestamptz,
  acknowledged_at timestamptz,
  reminded_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.police_registrations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.police_registrations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.police_registrations TO authenticated;
DROP POLICY IF EXISTS police_registrations_select ON public.police_registrations;
CREATE POLICY police_registrations_select ON public.police_registrations FOR SELECT TO authenticated
  USING (private.is_agreement_party(agreement_id) OR public.is_admin());

-- Owner: "I submitted it" (with the portal's reference) and later "the police acknowledged it".
CREATE OR REPLACE FUNCTION public.set_police_status(p_agreement uuid, p_status text, p_reference text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE a agreements%ROWTYPE;
BEGIN
  SELECT * INTO a FROM agreements WHERE id = p_agreement;
  IF NOT FOUND OR a.owner_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Only the owner records the police registration' USING ERRCODE = 'P0001'; END IF;
  IF p_status NOT IN ('todo', 'submitted', 'acknowledged') THEN RAISE EXCEPTION 'Unknown status' USING ERRCODE = 'P0001'; END IF;
  IF p_status <> 'todo' AND coalesce(trim(p_reference), '') = '' THEN
    RAISE EXCEPTION 'Add the application or acknowledgement number from the portal' USING ERRCODE = 'P0001';
  END IF;
  UPDATE police_registrations
     SET status = p_status, reference = nullif(left(trim(p_reference), 60), ''),
         submitted_at = CASE WHEN p_status IN ('submitted', 'acknowledged') THEN coalesce(submitted_at, now()) END,
         acknowledged_at = CASE WHEN p_status = 'acknowledged' THEN now() END, updated_at = now()
   WHERE agreement_id = p_agreement;
  IF NOT FOUND THEN RAISE EXCEPTION 'There is no registration for this agreement' USING ERRCODE = 'P0001'; END IF;
  PERFORM private.agreement_log(p_agreement, 'police_' || p_status);
END;
$$;

-- ---------------------------------------------------------------------------
-- Handover reports
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.handover_reports (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_id   uuid NOT NULL REFERENCES public.agreements(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('move_in', 'move_out')),
  created_by     uuid REFERENCES public.users(id) ON DELETE SET NULL,
  readings       jsonb NOT NULL DEFAULT '{}'::jsonb,       -- {"electricity": 12345, "water": 678, "gas": 90}
  notes          text CHECK (notes IS NULL OR char_length(notes) <= 3000),
  photos         text[] NOT NULL DEFAULT '{}' CHECK (cardinality(photos) <= 30),
  confirmed_by   uuid REFERENCES public.users(id) ON DELETE SET NULL,
  confirmed_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (agreement_id, kind)
);
ALTER TABLE public.handover_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.handover_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.handover_reports TO authenticated;
DROP POLICY IF EXISTS handover_reports_select ON public.handover_reports;
CREATE POLICY handover_reports_select ON public.handover_reports FOR SELECT TO authenticated
  USING (private.is_agreement_party(agreement_id) OR public.is_admin());

-- Either party writes (or rewrites) the report until the other confirms it.
CREATE OR REPLACE FUNCTION public.save_handover_report(p_agreement uuid, p_kind text, p_readings jsonb, p_notes text, p_photos text[])
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE a agreements%ROWTYPE; r handover_reports%ROWTYPE; k text; p text;
BEGIN
  SELECT * INTO a FROM agreements WHERE id = p_agreement;
  IF NOT FOUND OR auth.uid() NOT IN (a.owner_id, a.tenant_id) THEN RAISE EXCEPTION 'Agreement not found' USING ERRCODE = 'P0001'; END IF;
  IF a.status <> 'signed' THEN RAISE EXCEPTION 'Handover records start once the agreement is signed' USING ERRCODE = 'P0001'; END IF;
  IF p_kind NOT IN ('move_in', 'move_out') THEN RAISE EXCEPTION 'Choose move in or move out' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_typeof(coalesce(p_readings, '{}')) <> 'object' THEN RAISE EXCEPTION 'Readings must be numbers' USING ERRCODE = 'P0001'; END IF;
  FOR k IN SELECT jsonb_object_keys(coalesce(p_readings, '{}')) LOOP
    IF k NOT IN ('electricity', 'water', 'gas') OR jsonb_typeof(p_readings -> k) <> 'number' THEN
      RAISE EXCEPTION 'Meter readings are electricity, water and gas, as numbers' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  -- Photos must sit in this agreement's folder of the private bucket.
  FOREACH p IN ARRAY coalesce(p_photos, '{}') LOOP
    IF p !~ ('^' || p_agreement::text || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$') THEN RAISE EXCEPTION 'Invalid photo' USING ERRCODE = 'P0001'; END IF;
  END LOOP;

  SELECT * INTO r FROM handover_reports WHERE agreement_id = p_agreement AND kind = p_kind FOR UPDATE;
  IF FOUND AND r.confirmed_at IS NOT NULL THEN RAISE EXCEPTION 'This record is confirmed by both and cannot be changed' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO handover_reports (agreement_id, kind, created_by, readings, notes, photos)
  VALUES (p_agreement, p_kind, auth.uid(), coalesce(p_readings, '{}'), nullif(left(trim(p_notes), 3000), ''), coalesce(p_photos, '{}'))
  ON CONFLICT (agreement_id, kind) DO UPDATE
    SET readings = EXCLUDED.readings, notes = EXCLUDED.notes, photos = EXCLUDED.photos, created_by = EXCLUDED.created_by, updated_at = now()
  RETURNING * INTO r;
  PERFORM private.agreement_log(p_agreement, p_kind || '_recorded');
  RETURN r.id;
END;
$$;

-- The OTHER party confirms. After that, nobody can change it.
CREATE OR REPLACE FUNCTION public.confirm_handover_report(p_report uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE r handover_reports%ROWTYPE; a agreements%ROWTYPE;
BEGIN
  SELECT * INTO r FROM handover_reports WHERE id = p_report FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Record not found' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO a FROM agreements WHERE id = r.agreement_id;
  IF auth.uid() NOT IN (a.owner_id, a.tenant_id) THEN RAISE EXCEPTION 'Record not found' USING ERRCODE = 'P0001'; END IF;
  IF r.created_by = auth.uid() THEN RAISE EXCEPTION 'The other side confirms what you recorded' USING ERRCODE = 'P0001'; END IF;
  IF r.confirmed_at IS NOT NULL THEN RETURN; END IF;
  UPDATE handover_reports SET confirmed_by = auth.uid(), confirmed_at = now() WHERE id = p_report;
  PERFORM private.agreement_log(r.agreement_id, r.kind || '_confirmed');
END;
$$;

-- Private photos: a party of the agreement in the first folder can upload and read. Nobody can delete
-- (a confirmed record must keep its evidence); deletion happens only with the agreement's retention.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('handover', 'handover', false, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- In public (not private) because storage policies run as the member, who must never get USAGE on schema private:
-- private holds internal functions (payment approval…) that are executable by default once the schema is reachable.
CREATE OR REPLACE FUNCTION public.handover_folder_ok(p_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM agreements a
                  WHERE a.id::text = split_part(p_name, '/', 1) AND a.status = 'signed' AND auth.uid() IN (a.owner_id, a.tenant_id))
$$;
REVOKE ALL ON FUNCTION public.handover_folder_ok(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handover_folder_ok(text) TO authenticated;
DROP POLICY IF EXISTS handover_party_read ON storage.objects;
CREATE POLICY handover_party_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'handover' AND (public.handover_folder_ok(name) OR public.is_admin()));
DROP POLICY IF EXISTS handover_party_upload ON storage.objects;
CREATE POLICY handover_party_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'handover' AND public.handover_folder_ok(name));

-- ---------------------------------------------------------------------------
-- Renewals
-- ---------------------------------------------------------------------------
ALTER TABLE public.agreements
  ADD COLUMN IF NOT EXISTS renewed_from uuid REFERENCES public.agreements(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS renewal_reminded_at timestamptz;

CREATE OR REPLACE FUNCTION private.agreement_end(t jsonb) RETURNS date
LANGUAGE sql IMMUTABLE AS $$ SELECT ((t ->> 'start_date')::date + make_interval(months => (t ->> 'months')::int))::date - 1 $$;

-- Either party, within 60 days of the end: a new draft with the same terms, starting the day after.
CREATE OR REPLACE FUNCTION public.renew_agreement(p_agreement uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE a agreements%ROWTYPE; t jsonb; new_id uuid;
BEGIN
  SELECT * INTO a FROM agreements WHERE id = p_agreement;
  IF NOT FOUND OR auth.uid() NOT IN (a.owner_id, a.tenant_id) THEN RAISE EXCEPTION 'Agreement not found' USING ERRCODE = 'P0001'; END IF;
  IF a.status <> 'signed' THEN RAISE EXCEPTION 'Only a signed agreement can be renewed' USING ERRCODE = 'P0001'; END IF;
  IF a.property_id IS NULL OR a.owner_id IS NULL OR a.tenant_id IS NULL THEN RAISE EXCEPTION 'This agreement can no longer be renewed here' USING ERRCODE = 'P0001'; END IF;
  IF private.agreement_end(a.terms) > current_date + 60 THEN RAISE EXCEPTION 'Renewal opens 60 days before the end' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM agreements WHERE renewed_from = p_agreement AND status <> 'cancelled') THEN
    RAISE EXCEPTION 'A renewal has already been started' USING ERRCODE = 'P0001';
  END IF;
  t := a.terms || jsonb_build_object('start_date', (private.agreement_end(a.terms) + 1)::text);
  -- Any yearly increase applies on renewal.
  IF coalesce((a.terms ->> 'escalation_pct')::numeric, 0) > 0 THEN
    t := t || jsonb_build_object('rent', round((a.terms ->> 'rent')::numeric * (1 + (a.terms ->> 'escalation_pct')::numeric / 100)));
  END IF;
  INSERT INTO agreements (property_id, owner_id, tenant_id, created_by, terms, terms_hash, renewed_from)
  VALUES (a.property_id, a.owner_id, a.tenant_id, auth.uid(), t, private.terms_hash(t), p_agreement) RETURNING id INTO new_id;
  INSERT INTO agreement_parties (agreement_id, role, user_id) VALUES (new_id, 'owner', a.owner_id), (new_id, 'tenant', a.tenant_id);
  PERFORM private.agreement_log(new_id, 'renewal_started', jsonb_build_object('from', p_agreement));
  PERFORM private.agreement_log(p_agreement, 'renewal_started', jsonb_build_object('to', new_id));
  RETURN new_id;
END;
$$;

-- Daily job: agreements ending within 30 days, not yet reminded → mark and return them (with the parties' emails).
-- Also police registrations still to do 7+ days after signing, reminded once a week.
CREATE OR REPLACE FUNCTION public.run_agreement_reminders()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private AS $$
DECLARE renewals jsonb; police jsonb;
BEGIN
  WITH due AS (
    UPDATE agreements a SET renewal_reminded_at = now()
     WHERE a.status = 'signed' AND a.renewal_reminded_at IS NULL
       AND private.agreement_end(a.terms) BETWEEN current_date AND current_date + 30
       AND NOT EXISTS (SELECT 1 FROM agreements r WHERE r.renewed_from = a.id AND r.status <> 'cancelled')
    RETURNING a.id, a.owner_id, a.tenant_id, a.property_id, a.terms
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'ends', private.agreement_end(d.terms), 'title', p.title,
                                               'emails', (SELECT jsonb_agg(u.email) FROM users u WHERE u.id IN (d.owner_id, d.tenant_id)))), '[]')
    INTO renewals FROM due d LEFT JOIN properties p ON p.id = d.property_id;

  WITH due AS (
    UPDATE police_registrations pr SET reminded_at = now()
      FROM agreements a
     WHERE a.id = pr.agreement_id AND pr.status = 'todo' AND a.signed_at < now() - interval '7 days'
       AND (pr.reminded_at IS NULL OR pr.reminded_at < now() - interval '7 days')
    RETURNING pr.agreement_id, a.owner_id, a.property_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.agreement_id, 'title', p.title, 'email', u.email)), '[]')
    INTO police FROM due d LEFT JOIN properties p ON p.id = d.property_id LEFT JOIN users u ON u.id = d.owner_id;

  RETURN jsonb_build_object('renewals', renewals, 'police', police);
END;
$$;

-- When an agreement is signed: create its police registration task.
CREATE OR REPLACE FUNCTION public.agreements_after_signed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status = 'signed' AND OLD.status IS DISTINCT FROM 'signed' THEN
    INSERT INTO police_registrations (agreement_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS agreements_after_signed ON public.agreements;
CREATE TRIGGER agreements_after_signed AFTER UPDATE OF status ON public.agreements
  FOR EACH ROW EXECUTE FUNCTION public.agreements_after_signed();
-- Agreements signed before this migration get their task too.
INSERT INTO public.police_registrations (agreement_id) SELECT id FROM public.agreements WHERE status = 'signed' ON CONFLICT DO NOTHING;

REVOKE ALL ON FUNCTION public.set_police_status(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_handover_report(uuid, text, jsonb, text, text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.confirm_handover_report(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.renew_agreement(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.run_agreement_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_police_status(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_handover_report(uuid, text, jsonb, text, text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_handover_report(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.renew_agreement(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.run_agreement_reminders() TO service_role;
