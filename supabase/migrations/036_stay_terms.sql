-- 036_stay_terms.sql  (MASTER_PLAN.md step 2.3)
-- Furnished monthly stays: a listing can also be offered as a ready-to-move-in stay for people relocating for
-- work (GIFT City, Infocity, Sanand…), with the terms that matter to them in one place.
--
--   stay_terms   one row per listing that is offered as a furnished monthly stay.
--                Readable by anyone who can see the listing (the policy reuses the listings' own row rules).
--                Written only by the listing's owner, and only while the 'stays' switch is on.
--
-- Only 30-day-and-longer stays: shorter (nightly) stays need homestay registration and society approval, which
-- is Phase 7. So min_months is at least 1.
--
-- Travel times to workplaces are not stored: the app works them out from the listing's area (lib/commute.ts),
-- so no exact address is ever used.

CREATE TABLE IF NOT EXISTS public.stay_terms (
  property_id        uuid PRIMARY KEY REFERENCES public.properties(id) ON DELETE CASCADE,
  furnished_level    text NOT NULL DEFAULT 'full' CHECK (furnished_level IN ('full', 'semi')),
  monthly_price      integer NOT NULL CHECK (monthly_price BETWEEN 1000 AND 1000000),   -- rupees, all-inclusive
  includes           text[] NOT NULL DEFAULT '{}' CHECK (includes <@ ARRAY['electricity','water','wifi','maintenance','housekeeping','meals','laundry','parking']::text[]),
  wifi_mbps          smallint CHECK (wifi_mbps IS NULL OR wifi_mbps BETWEEN 1 AND 10000),
  power_backup       boolean NOT NULL DEFAULT false,
  housekeeping       text NOT NULL DEFAULT 'none' CHECK (housekeeping IN ('none', 'weekly', 'twice_weekly', 'daily')),
  kitchen            boolean NOT NULL DEFAULT true,
  min_months         smallint NOT NULL DEFAULT 1 CHECK (min_months BETWEEN 1 AND 11),
  max_months         smallint CHECK (max_months IS NULL OR max_months BETWEEN 1 AND 36),
  gst_invoice        boolean NOT NULL DEFAULT false,      -- the owner can give a GST invoice (companies ask for it)
  foreign_guests_ok  boolean NOT NULL DEFAULT false,      -- the owner agrees to the police paperwork for foreign guests
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (max_months IS NULL OR max_months >= min_months)
);
CREATE INDEX IF NOT EXISTS idx_stay_terms_price ON public.stay_terms (monthly_price);

ALTER TABLE public.stay_terms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stay_terms FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stay_terms TO authenticated;

-- Visible exactly when the listing is visible to this member (properties' own row rules apply in the subquery).
DROP POLICY IF EXISTS stay_terms_select ON public.stay_terms;
CREATE POLICY stay_terms_select ON public.stay_terms FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.properties p WHERE p.id = property_id));

DROP POLICY IF EXISTS stay_terms_owner_insert ON public.stay_terms;
CREATE POLICY stay_terms_owner_insert ON public.stay_terms FOR INSERT TO authenticated
  WITH CHECK (public.feature_on('stays')
              AND EXISTS (SELECT 1 FROM public.properties p WHERE p.id = property_id AND p.owner_id = auth.uid() AND p.status <> 'deleted'));
DROP POLICY IF EXISTS stay_terms_owner_update ON public.stay_terms;
CREATE POLICY stay_terms_owner_update ON public.stay_terms FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.properties p WHERE p.id = property_id AND p.owner_id = auth.uid()))
  WITH CHECK (public.feature_on('stays')
              AND EXISTS (SELECT 1 FROM public.properties p WHERE p.id = property_id AND p.owner_id = auth.uid() AND p.status <> 'deleted'));
DROP POLICY IF EXISTS stay_terms_owner_delete ON public.stay_terms;
CREATE POLICY stay_terms_owner_delete ON public.stay_terms FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.properties p WHERE p.id = property_id AND p.owner_id = auth.uid()));

CREATE OR REPLACE FUNCTION public.stay_terms_touch()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS stay_terms_touch ON public.stay_terms;
CREATE TRIGGER stay_terms_touch BEFORE UPDATE ON public.stay_terms FOR EACH ROW EXECUTE FUNCTION public.stay_terms_touch();
