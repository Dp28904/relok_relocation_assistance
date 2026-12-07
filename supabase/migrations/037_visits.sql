-- 037_visits.sql  (MASTER_PLAN.md step 3.1, IMPLEMENTATION_PLAN.md migration "033")
-- Visits: a tenant asks to see a place, in person or by video, suggesting up to three times; the host (the
-- listing's owner) confirms one or declines. A confirmed in-person visit opens the exact address to that tenant
-- from 3 hours before the slot until 24 hours after (listing_location(), migration 029, now also answers them).
--
-- Contact details in chat stay hidden after a visit: they open with a signed agreement (step 3.2). A visit is
-- where deals most often leave the platform, so the address is shared but phone numbers are not.
--
-- Everything goes through the functions below (SECURITY DEFINER); members have read access only to visits they
-- are part of. Behind the 'visits' switch.

CREATE TABLE IF NOT EXISTS public.visits (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id     uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  tenant_id       uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  host_id         uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('in_person', 'video')),
  proposed_times  timestamptz[] NOT NULL CHECK (cardinality(proposed_times) BETWEEN 1 AND 3),
  starts_at       timestamptz,                               -- the confirmed time, one of proposed_times
  status          text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'confirmed', 'declined', 'cancelled', 'done', 'no_show')),
  tenant_note     text CHECK (tenant_note IS NULL OR char_length(tenant_note) <= 500),
  host_note       text CHECK (host_note IS NULL OR char_length(host_note) <= 500),
  video_link      text CHECK (video_link IS NULL OR (char_length(video_link) <= 300 AND video_link ~ '^https://')),
  cancelled_by    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('confirmed', 'done', 'no_show') OR starts_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_visits_tenant ON public.visits (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visits_host ON public.visits (host_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visits_window ON public.visits (property_id, tenant_id, starts_at) WHERE status = 'confirmed';
-- One open visit per tenant per listing.
CREATE UNIQUE INDEX IF NOT EXISTS idx_visits_one_open ON public.visits (property_id, tenant_id) WHERE status IN ('requested', 'confirmed');

ALTER TABLE public.visits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.visits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.visits TO authenticated;
DROP POLICY IF EXISTS visits_select_party ON public.visits;
CREATE POLICY visits_select_party ON public.visits FOR SELECT TO authenticated
  USING (tenant_id = auth.uid() OR host_id = auth.uid() OR public.is_staff());

-- ---------------------------------------------------------------------------
-- Tenant: ask for a visit
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_visit(p_property uuid, p_kind text, p_times timestamptz[], p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  prop properties%ROWTYPE;
  t timestamptz;
  v visits%ROWTYPE;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_on('visits') THEN RAISE EXCEPTION 'Visit booking is not open yet.' USING ERRCODE = 'P0001'; END IF;
  IF p_kind NOT IN ('in_person', 'video') THEN RAISE EXCEPTION 'Choose in person or video' USING ERRCODE = 'P0001'; END IF;
  IF p_times IS NULL OR cardinality(p_times) NOT BETWEEN 1 AND 3 THEN
    RAISE EXCEPTION 'Suggest one to three times' USING ERRCODE = 'P0001';
  END IF;
  FOREACH t IN ARRAY p_times LOOP
    IF t < now() + interval '2 hours' OR t > now() + interval '30 days' THEN
      RAISE EXCEPTION 'Times must be from 2 hours to 30 days from now' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;

  SELECT * INTO prop FROM properties WHERE id = p_property AND status = 'active' AND NOT moderation_hidden;
  IF NOT FOUND THEN RAISE EXCEPTION 'This listing is not available' USING ERRCODE = 'P0001'; END IF;
  IF prop.owner_id = me THEN RAISE EXCEPTION 'This is your own listing' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM blocks WHERE (blocker_id = prop.owner_id AND blocked_id = me) OR (blocker_id = me AND blocked_id = prop.owner_id)) THEN
    RAISE EXCEPTION 'You cannot book a visit here' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM visits WHERE property_id = p_property AND tenant_id = me AND status IN ('requested', 'confirmed')) THEN
    RAISE EXCEPTION 'You already have a visit for this place. Change or cancel it first.' USING ERRCODE = 'P0001';
  END IF;
  -- A tenant looks at a handful of places, not dozens: a cap stops address harvesting through visits.
  IF (SELECT count(*) FROM visits WHERE tenant_id = me AND status IN ('requested', 'confirmed')) >= 5 THEN
    RAISE EXCEPTION 'You have 5 visits open. Finish or cancel one before booking another.' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM visits WHERE tenant_id = me AND created_at > now() - interval '7 days') >= 15 THEN
    RAISE EXCEPTION 'You have booked a lot of visits this week. Please try again later.' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO visits (property_id, tenant_id, host_id, kind, proposed_times, tenant_note)
  VALUES (p_property, me, prop.owner_id, p_kind, (SELECT array_agg(x ORDER BY x) FROM unnest(p_times) x), nullif(left(trim(p_note), 500), ''))
  RETURNING * INTO v;
  RETURN jsonb_build_object('id', v.id, 'host_id', v.host_id, 'title', prop.title);
END;
$$;

-- ---------------------------------------------------------------------------
-- Host: confirm one of the times, or decline
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.respond_visit(p_visit uuid, p_confirm boolean, p_time timestamptz DEFAULT NULL,
                                                p_note text DEFAULT NULL, p_video_link text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); v visits%ROWTYPE;
BEGIN
  SELECT * INTO v FROM visits WHERE id = p_visit FOR UPDATE;
  IF NOT FOUND OR v.host_id IS DISTINCT FROM me THEN RAISE EXCEPTION 'Visit not found' USING ERRCODE = 'P0001'; END IF;
  IF v.status <> 'requested' THEN RAISE EXCEPTION 'This visit was already %', v.status USING ERRCODE = 'P0001'; END IF;

  IF p_confirm THEN
    IF p_time IS NULL OR NOT (p_time = ANY (v.proposed_times)) THEN
      RAISE EXCEPTION 'Pick one of the times the tenant suggested' USING ERRCODE = 'P0001';
    END IF;
    IF p_time < now() THEN RAISE EXCEPTION 'That time has passed. Ask for new times in chat.' USING ERRCODE = 'P0001'; END IF;
    IF v.kind = 'video' AND (p_video_link IS NULL OR p_video_link !~ '^https://') THEN
      RAISE EXCEPTION 'Add the video call link (it starts with https://)' USING ERRCODE = 'P0001';
    END IF;
    UPDATE visits SET status = 'confirmed', starts_at = p_time, host_note = nullif(left(trim(p_note), 500), ''),
                      video_link = CASE WHEN v.kind = 'video' THEN left(p_video_link, 300) END, updated_at = now()
     WHERE id = p_visit;
  ELSE
    UPDATE visits SET status = 'declined', host_note = nullif(left(trim(p_note), 500), ''), updated_at = now() WHERE id = p_visit;
  END IF;
  RETURN jsonb_build_object('id', p_visit, 'tenant_id', v.tenant_id, 'status', CASE WHEN p_confirm THEN 'confirmed' ELSE 'declined' END);
END;
$$;

-- Either side cancels an open visit.
CREATE OR REPLACE FUNCTION public.cancel_visit(p_visit uuid, p_note text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); v visits%ROWTYPE;
BEGIN
  SELECT * INTO v FROM visits WHERE id = p_visit FOR UPDATE;
  IF NOT FOUND OR me NOT IN (v.tenant_id, v.host_id) THEN RAISE EXCEPTION 'Visit not found' USING ERRCODE = 'P0001'; END IF;
  IF v.status NOT IN ('requested', 'confirmed') THEN RAISE EXCEPTION 'This visit was already %', v.status USING ERRCODE = 'P0001'; END IF;
  UPDATE visits SET status = 'cancelled', cancelled_by = me,
                    host_note = CASE WHEN me = v.host_id THEN coalesce(nullif(left(trim(p_note), 500), ''), host_note) ELSE host_note END,
                    tenant_note = CASE WHEN me = v.tenant_id THEN coalesce(nullif(left(trim(p_note), 500), ''), tenant_note) ELSE tenant_note END,
                    updated_at = now()
   WHERE id = p_visit;
  RETURN jsonb_build_object('id', p_visit, 'other_id', CASE WHEN me = v.host_id THEN v.tenant_id ELSE v.host_id END);
END;
$$;

-- Host, after the time: did it happen?
CREATE OR REPLACE FUNCTION public.mark_visit(p_visit uuid, p_outcome text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me uuid := auth.uid(); v visits%ROWTYPE;
BEGIN
  IF p_outcome NOT IN ('done', 'no_show') THEN RAISE EXCEPTION 'Choose done or no show' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO v FROM visits WHERE id = p_visit FOR UPDATE;
  IF NOT FOUND OR v.host_id IS DISTINCT FROM me THEN RAISE EXCEPTION 'Visit not found' USING ERRCODE = 'P0001'; END IF;
  IF v.status <> 'confirmed' THEN RAISE EXCEPTION 'Only a confirmed visit can be marked' USING ERRCODE = 'P0001'; END IF;
  IF v.starts_at > now() THEN RAISE EXCEPTION 'The visit has not happened yet' USING ERRCODE = 'P0001'; END IF;
  UPDATE visits SET status = p_outcome, updated_at = now() WHERE id = p_visit;
END;
$$;

REVOKE ALL ON FUNCTION public.request_visit(uuid, text, timestamptz[], text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_visit(uuid, boolean, timestamptz, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_visit(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_visit(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_visit(uuid, text, timestamptz[], text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_visit(uuid, boolean, timestamptz, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_visit(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_visit(uuid, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- The address window: listing_location() also answers a tenant with a confirmed in-person visit,
-- from 3 hours before the slot until 24 hours after. Logged with reason 'visit'.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.listing_location(p_property_id uuid)
RETURNS TABLE (address text, latitude double precision, longitude double precision)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  p record;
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

  IF EXISTS (SELECT 1 FROM visits v
              WHERE v.property_id = p_property_id AND v.tenant_id = me AND v.status = 'confirmed' AND v.kind = 'in_person'
                AND now() BETWEEN v.starts_at - interval '3 hours' AND v.starts_at + interval '24 hours') THEN
    -- One log line per visitor per day is enough to see who looked.
    IF NOT EXISTS (SELECT 1 FROM address_reveals WHERE property_id = p_property_id AND viewer_id = me AND reason = 'visit'
                     AND created_at > now() - interval '1 day') THEN
      INSERT INTO address_reveals (property_id, viewer_id, reason) VALUES (p_property_id, me, 'visit');
    END IF;
    RETURN QUERY SELECT p.address, p.latitude, p.longitude;
    RETURN;
  END IF;
  RETURN;
END;
$$;
REVOKE ALL ON FUNCTION public.listing_location(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listing_location(uuid) TO authenticated;

-- My visits, with the listing and the other person's first name, for /visits.
CREATE OR REPLACE FUNCTION public.my_visits()
RETURNS TABLE (id uuid, role text, property_id uuid, title text, locality text, city text, kind text, proposed_times timestamptz[],
               starts_at timestamptz, status text, tenant_note text, host_note text, video_link text, other_name text,
               other_user_id uuid, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT v.id, CASE WHEN v.host_id = auth.uid() THEN 'host' ELSE 'tenant' END, v.property_id, p.title, p.locality, p.city,
         v.kind, v.proposed_times, v.starts_at, v.status, v.tenant_note, v.host_note,
         CASE WHEN v.status = 'confirmed' THEN v.video_link END,
         split_part(coalesce(pf.full_name, 'Member'), ' ', 1),
         CASE WHEN v.host_id = auth.uid() THEN v.tenant_id ELSE v.host_id END,
         v.created_at
    FROM visits v
    JOIN properties p ON p.id = v.property_id
    LEFT JOIN profiles pf ON pf.user_id = CASE WHEN v.host_id = auth.uid() THEN v.tenant_id ELSE v.host_id END
   WHERE auth.uid() IN (v.tenant_id, v.host_id)
     AND (v.status IN ('requested', 'confirmed') OR v.updated_at > now() - interval '60 days')
   ORDER BY CASE v.status WHEN 'requested' THEN 0 WHEN 'confirmed' THEN 1 ELSE 2 END, coalesce(v.starts_at, v.proposed_times[1]) ASC
$$;
REVOKE ALL ON FUNCTION public.my_visits() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_visits() TO authenticated;
