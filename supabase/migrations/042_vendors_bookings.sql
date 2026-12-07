-- 042_vendors_bookings.sql  (MASTER_PLAN.md step 4.3)
-- Move-in services: Relok works with vetted local vendors (movers, furniture on rent, cleaning, airport pickup…).
-- Members request a booking; Relok staff confirm it with the vendor and a quote; when it is done, Relok records
-- the final amount and its commission.
--
--   vendors           managed by staff. Members can read the listing columns, NEVER the vendor's phone or email
--                     (column privileges). The contact is shared per booking once Relok confirms it, so the
--                     booking, and the commission, stay on Relok.
--   service_bookings  one request. Created by the member (request_service), moved on by staff (staff_update_booking).
--                     commission_paise = final amount × the vendor's commission %, fixed when completed.
-- Behind the 'movein' switch.

CREATE TABLE IF NOT EXISTS public.vendors (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
  category        text NOT NULL CHECK (category IN ('movers', 'furniture', 'cleaning', 'airport_pickup', 'interpreter', 'driver', 'broadband', 'painting')),
  cities          text[] NOT NULL DEFAULT ARRAY['Gandhinagar']::text[],
  description     text CHECK (description IS NULL OR char_length(description) <= 600),
  price_from      integer CHECK (price_from IS NULL OR price_from BETWEEN 0 AND 10000000),   -- rupees, "from ₹…"
  price_unit      text CHECK (price_unit IS NULL OR char_length(price_unit) <= 40),            -- "per move", "per month"
  commission_pct  numeric(4,1) NOT NULL DEFAULT 10 CHECK (commission_pct BETWEEN 0 AND 50),
  contact_phone   text CHECK (contact_phone IS NULL OR contact_phone ~ '^[0-9+ ]{8,16}$'),
  contact_email   text CHECK (contact_email IS NULL OR char_length(contact_email) <= 254),
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vendors_category ON public.vendors (category) WHERE active;

CREATE TABLE IF NOT EXISTS public.service_bookings (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid REFERENCES public.users(id) ON DELETE SET NULL,
  vendor_id         uuid REFERENCES public.vendors(id) ON DELETE SET NULL,
  case_id           uuid REFERENCES public.relocation_cases(id) ON DELETE SET NULL,
  category          text NOT NULL,
  preferred_date    date,
  details           text CHECK (details IS NULL OR char_length(details) <= 1000),
  status            text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'confirmed', 'completed', 'cancelled')),
  quoted_amount     integer CHECK (quoted_amount IS NULL OR quoted_amount BETWEEN 0 AND 10000000),
  final_amount      integer CHECK (final_amount IS NULL OR final_amount BETWEEN 0 AND 10000000),
  commission_pct    numeric(4,1),
  commission_paise  integer,
  staff_note        text CHECK (staff_note IS NULL OR char_length(staff_note) <= 500),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON public.service_bookings (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON public.service_bookings (status, created_at DESC);

ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_bookings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vendors, public.service_bookings FROM PUBLIC, anon, authenticated;
-- Listing columns only: never the contact.
GRANT SELECT (id, name, category, cities, description, price_from, price_unit, active) ON public.vendors TO authenticated;
GRANT SELECT ON public.service_bookings TO authenticated;

DROP POLICY IF EXISTS vendors_select ON public.vendors;
CREATE POLICY vendors_select ON public.vendors FOR SELECT TO authenticated USING (active OR public.is_staff());
DROP POLICY IF EXISTS bookings_select ON public.service_bookings;
CREATE POLICY bookings_select ON public.service_bookings FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_staff() OR (case_id IS NOT NULL AND public.case_role(case_id) IS NOT NULL));

-- Member: request a booking (optionally for a move they are on).
CREATE OR REPLACE FUNCTION public.request_service(p_vendor uuid, p_date date, p_details text, p_case uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v vendors%ROWTYPE; new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT public.feature_on('movein') THEN RAISE EXCEPTION 'Move-in services are not open yet.' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO v FROM vendors WHERE id = p_vendor AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'This service is not available' USING ERRCODE = 'P0001'; END IF;
  IF p_date IS NOT NULL AND p_date NOT BETWEEN current_date AND current_date + 120 THEN
    RAISE EXCEPTION 'Pick a date in the next 4 months' USING ERRCODE = 'P0001';
  END IF;
  IF p_case IS NOT NULL AND public.case_role(p_case) IS NULL THEN RAISE EXCEPTION 'Move not found' USING ERRCODE = 'P0001'; END IF;
  IF (SELECT count(*) FROM service_bookings WHERE user_id = auth.uid() AND status = 'requested') >= 10 THEN
    RAISE EXCEPTION 'You have 10 requests waiting. We will get back to you on those first.' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO service_bookings (user_id, vendor_id, case_id, category, preferred_date, details)
  VALUES (auth.uid(), p_vendor, p_case, v.category, p_date, nullif(left(trim(p_details), 1000), ''))
  RETURNING id INTO new_id;
  RETURN new_id;
END;
$$;

-- Member: cancel a request that is not done yet.
CREATE OR REPLACE FUNCTION public.cancel_service(p_booking uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE service_bookings SET status = 'cancelled', updated_at = now()
   WHERE id = p_booking AND user_id = auth.uid() AND status IN ('requested', 'confirmed');
  IF NOT FOUND THEN RAISE EXCEPTION 'This booking cannot be cancelled here' USING ERRCODE = 'P0001'; END IF;
END;
$$;

-- The vendor's contact, for the member's confirmed booking only.
CREATE OR REPLACE FUNCTION public.booking_vendor_contact(p_booking uuid)
RETURNS TABLE (name text, phone text, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT v.name, v.contact_phone, v.contact_email
    FROM service_bookings b JOIN vendors v ON v.id = b.vendor_id
   WHERE b.id = p_booking AND b.status IN ('confirmed', 'completed')
     AND (b.user_id = auth.uid() OR public.is_staff())
$$;

-- Staff: confirm with a quote, complete with the final amount (commission fixed then), or cancel.
CREATE OR REPLACE FUNCTION public.staff_update_booking(p_booking uuid, p_status text, p_quoted integer DEFAULT NULL,
                                                       p_final integer DEFAULT NULL, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b service_bookings%ROWTYPE; pct numeric;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM service_bookings WHERE id = p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found' USING ERRCODE = 'P0001'; END IF;
  IF p_status NOT IN ('requested', 'confirmed', 'completed', 'cancelled') THEN RAISE EXCEPTION 'Unknown status' USING ERRCODE = 'P0001'; END IF;
  IF b.status = 'completed' AND p_status <> 'completed' THEN RAISE EXCEPTION 'A completed booking stays completed' USING ERRCODE = 'P0001'; END IF;
  IF p_status = 'confirmed' AND coalesce(p_quoted, b.quoted_amount) IS NULL THEN RAISE EXCEPTION 'Add the quote you agreed with the vendor' USING ERRCODE = 'P0001'; END IF;
  IF p_status = 'completed' AND coalesce(p_final, b.final_amount, p_quoted, b.quoted_amount) IS NULL THEN RAISE EXCEPTION 'Add the final amount' USING ERRCODE = 'P0001'; END IF;
  SELECT commission_pct INTO pct FROM vendors WHERE id = b.vendor_id;
  UPDATE service_bookings SET
    status = p_status,
    quoted_amount = coalesce(p_quoted, quoted_amount),
    final_amount = CASE WHEN p_status = 'completed' THEN coalesce(p_final, final_amount, p_quoted, quoted_amount) ELSE final_amount END,
    commission_pct = CASE WHEN p_status = 'completed' THEN coalesce(commission_pct, pct) ELSE commission_pct END,
    commission_paise = CASE WHEN p_status = 'completed'
                            THEN round(coalesce(p_final, final_amount, p_quoted, quoted_amount) * 100 * coalesce(commission_pct, pct) / 100)::integer
                            ELSE commission_paise END,
    staff_note = coalesce(nullif(left(trim(p_note), 500), ''), staff_note),
    updated_at = now()
  WHERE id = p_booking;
END;
$$;

-- Staff: add or edit a vendor.
CREATE OR REPLACE FUNCTION public.staff_save_vendor(p_id uuid, p_vendor jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO vendors (name, category, cities, description, price_from, price_unit, commission_pct, contact_phone, contact_email, active)
    VALUES (trim(p_vendor ->> 'name'), p_vendor ->> 'category',
            coalesce(ARRAY(SELECT jsonb_array_elements_text(p_vendor -> 'cities')), ARRAY['Gandhinagar']),
            nullif(trim(p_vendor ->> 'description'), ''), (p_vendor ->> 'price_from')::int, nullif(trim(p_vendor ->> 'price_unit'), ''),
            coalesce((p_vendor ->> 'commission_pct')::numeric, 10), nullif(trim(p_vendor ->> 'contact_phone'), ''),
            nullif(lower(trim(p_vendor ->> 'contact_email')), ''), coalesce((p_vendor ->> 'active')::boolean, true))
    RETURNING id INTO new_id;
    RETURN new_id;
  END IF;
  UPDATE vendors SET
    name = coalesce(trim(p_vendor ->> 'name'), name), category = coalesce(p_vendor ->> 'category', category),
    description = CASE WHEN p_vendor ? 'description' THEN nullif(trim(p_vendor ->> 'description'), '') ELSE description END,
    price_from = CASE WHEN p_vendor ? 'price_from' THEN (p_vendor ->> 'price_from')::int ELSE price_from END,
    price_unit = CASE WHEN p_vendor ? 'price_unit' THEN nullif(trim(p_vendor ->> 'price_unit'), '') ELSE price_unit END,
    commission_pct = coalesce((p_vendor ->> 'commission_pct')::numeric, commission_pct),
    contact_phone = CASE WHEN p_vendor ? 'contact_phone' THEN nullif(trim(p_vendor ->> 'contact_phone'), '') ELSE contact_phone END,
    contact_email = CASE WHEN p_vendor ? 'contact_email' THEN nullif(lower(trim(p_vendor ->> 'contact_email')), '') ELSE contact_email END,
    active = coalesce((p_vendor ->> 'active')::boolean, active), updated_at = now()
  WHERE id = p_id;
  RETURN p_id;
END;
$$;

-- Staff: bookings with member and vendor, and the commission earned.
CREATE OR REPLACE FUNCTION public.staff_list_bookings(p_status text DEFAULT NULL)
RETURNS TABLE (id uuid, status text, category text, vendor_name text, member_name text, member_email text, preferred_date date,
               details text, quoted_amount integer, final_amount integer, commission_paise integer, staff_note text, case_id uuid, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff access required' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT b.id, b.status, b.category, v.name, pf.full_name, u.email, b.preferred_date, b.details, b.quoted_amount,
                      b.final_amount, b.commission_paise, b.staff_note, b.case_id, b.created_at
    FROM service_bookings b LEFT JOIN vendors v ON v.id = b.vendor_id LEFT JOIN users u ON u.id = b.user_id
    LEFT JOIN profiles pf ON pf.user_id = b.user_id
   WHERE p_status IS NULL OR b.status = p_status
   ORDER BY (b.status = 'requested') DESC, b.created_at DESC LIMIT 200;
END;
$$;

REVOKE ALL ON FUNCTION public.request_service(uuid, date, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_service(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.booking_vendor_contact(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.staff_update_booking(uuid, text, integer, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.staff_save_vendor(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.staff_list_bookings(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_service(uuid, date, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_service(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.booking_vendor_contact(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_update_booking(uuid, text, integer, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_save_vendor(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.staff_list_bookings(text) TO authenticated;
