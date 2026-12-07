-- 044_gst_overflow_fix.sql
-- The GST part of a price was computed as integer × integer: price_paise × gst_rate_bp. Above about Rs 11,930
-- (1,193,046 paise × 1800) that exceeds the 32-bit integer range and the order fails. Nothing on sale costs that
-- much yet, but prices are data an admin can change. Both order functions now compute it in numeric.
-- Same rules otherwise: the bodies are those of migrations 032 (create_order) and 038 (create_agreement_order).

CREATE OR REPLACE FUNCTION private.gst_part(p_amount_paise integer, p_rate_bp integer) RETURNS integer
LANGUAGE sql IMMUTABLE AS $$ SELECT round(p_amount_paise::numeric * p_rate_bp / (10000 + p_rate_bp))::integer $$;

DO $$
DECLARE src text;
BEGIN
  -- Rewrite only the one expression in each function, keeping everything else exactly as deployed.
  SELECT pg_get_functiondef('public.create_order(text, uuid)'::regprocedure) INTO src;
  IF position('round(amount * prod.gst_rate_bp / (10000.0 + prod.gst_rate_bp))::integer' IN src) = 0 THEN
    RAISE EXCEPTION 'create_order changed since migration 032; update 044 by hand';
  END IF;
  EXECUTE replace(src, 'round(amount * prod.gst_rate_bp / (10000.0 + prod.gst_rate_bp))::integer', 'private.gst_part(amount, prod.gst_rate_bp)');

  SELECT pg_get_functiondef('public.create_agreement_order(uuid, boolean)'::regprocedure) INTO src;
  IF position('round(prod.price_paise * prod.gst_rate_bp / (10000.0 + prod.gst_rate_bp))::integer' IN src) = 0 THEN
    RAISE EXCEPTION 'create_agreement_order changed since migration 038; update 044 by hand';
  END IF;
  EXECUTE replace(src, 'round(prod.price_paise * prod.gst_rate_bp / (10000.0 + prod.gst_rate_bp))::integer', 'private.gst_part(prod.price_paise, prod.gst_rate_bp)');
END $$;
