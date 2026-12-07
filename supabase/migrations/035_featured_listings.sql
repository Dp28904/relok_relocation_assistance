-- 035_featured_listings.sql  (MASTER_PLAN.md step 2.2)
-- Featured listings: ₹99 for 7 days, ₹299 for 30 days. Shown first in Explore, with a badge.
--
--   * Buying grants a 'featured' entitlement (migration 033). A trigger copies its end onto
--     properties.featured_until, so Explore can sort by it in the same query. Members can read the column
--     but never write it (it is not in the UPDATE grant), and the trigger is the only writer.
--   * An expired date is cleared by the daily job (clear_expired_featured); the app also treats a past date
--     as not featured, so a listing never shows the badge after its time.
--   * Only a live, visible listing can be boosted (BEFORE INSERT trigger on orders).
--   * Admins can feature a listing for free (launch offers, support) with grant_entitlement_admin().

ALTER TABLE public.properties ADD COLUMN IF NOT EXISTS featured_until timestamptz;
COMMENT ON COLUMN public.properties.featured_until IS 'End of the current featured period. Written only by the entitlements trigger (migration 035).';
CREATE INDEX IF NOT EXISTS idx_properties_featured ON public.properties (featured_until DESC NULLS LAST) WHERE status = 'active';
GRANT SELECT (featured_until) ON public.properties TO authenticated;

-- Keep featured_until in step with the listing's featured entitlements.
CREATE OR REPLACE FUNCTION public.entitlements_sync_featured()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pid uuid := coalesce(NEW.subject_id, OLD.subject_id);
BEGIN
  IF coalesce(NEW.kind, OLD.kind) <> 'featured' OR pid IS NULL THEN RETURN NULL; END IF;
  UPDATE properties
     SET featured_until = (SELECT max(valid_until) FROM entitlements
                            WHERE kind = 'featured' AND subject_id = pid AND revoked_at IS NULL AND valid_until > now())
   WHERE id = pid;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS entitlements_sync_featured ON public.entitlements;
CREATE TRIGGER entitlements_sync_featured AFTER INSERT OR UPDATE OR DELETE ON public.entitlements
  FOR EACH ROW EXECUTE FUNCTION public.entitlements_sync_featured();

-- Only a live, visible listing can be boosted: paying for a hidden or paused one would buy nothing.
CREATE OR REPLACE FUNCTION public.orders_check_featured()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.product_code IN ('featured_7d', 'featured_30d')
     AND NOT EXISTS (SELECT 1 FROM properties WHERE id = NEW.subject_id AND status = 'active' AND NOT moderation_hidden) THEN
    RAISE EXCEPTION 'Only a live listing can be featured. Put it live first.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS orders_check_featured ON public.orders;
CREATE TRIGGER orders_check_featured BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_check_featured();

CREATE OR REPLACE FUNCTION public.clear_expired_featured() RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH x AS (UPDATE properties SET featured_until = NULL WHERE featured_until IS NOT NULL AND featured_until <= now() RETURNING 1)
  SELECT count(*)::int FROM x
$$;
REVOKE ALL ON FUNCTION public.clear_expired_featured() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_expired_featured() TO service_role;

-- On sale now.
UPDATE public.products SET active = true, updated_at = now() WHERE code IN ('featured_7d', 'featured_30d');
