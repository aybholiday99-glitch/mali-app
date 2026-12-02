-- Migration: 20261202000000_security_and_admin_fixes.sql
-- Purpose:
--   1. Fix mali_admin_get_security_events() LIMIT placement so the 50 most recent
--      audit entries are bounded BEFORE jsonb_agg serialization.
--   2. Harden mali_validation.require_strings() for receipt attachment arrays:
--      enforce max 4 entries, disallow arbitrary external/executable URIs, and
--      require private 'mali-receipt://<auth.uid()>/...' owner prefix or bounded
--      base64 raster image data URLs.

BEGIN;

CREATE OR REPLACE FUNCTION public.mali_admin_get_security_events()
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.mali_is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالوصول إلى سجل أحداث الأمان.' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'id', 'evt_' || recent.log_id::text,
        'timestamp', recent.timestamp,
        'eventType', recent.action,
        'severity', CASE
          WHEN recent.action IN ('unauthorized_attempt', 'concurrency_conflict') THEN 'warning'
          WHEN recent.action = 'emergency_lock' THEN 'critical'
          ELSE 'info'
        END,
        'details', CASE
          WHEN recent.action = 'maintenance_toggle' THEN 'تغيير وضع الصيانة المركزي: ' || COALESCE(recent.details->'current'->>'reason', 'بدون سبب')
          ELSE recent.details::text
        END,
        'userEmail', recent.actor_id::text
      )
      ORDER BY recent.log_id DESC
    )
    FROM (
      SELECT log_id, timestamp, action, details, actor_id
      FROM public.mali_admin_audit_log
      ORDER BY log_id DESC
      LIMIT 50
    ) AS recent
  ), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.mali_admin_get_security_events() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mali_admin_get_security_events() TO authenticated;

CREATE OR REPLACE FUNCTION mali_validation.require_strings(p_value JSONB, p_label TEXT)
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_item JSONB;
  v_text TEXT;
  v_uid TEXT := auth.uid()::TEXT;
BEGIN
  IF jsonb_typeof(p_value) IS DISTINCT FROM 'array'
     OR jsonb_array_length(p_value) > 4 THEN
    RAISE EXCEPTION 'Invalid receipt collection: %', p_label USING ERRCODE = '22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_value) LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'Invalid string collection: %', p_label USING ERRCODE = '22023';
    END IF;
    v_text := v_item #>> '{}';
    IF length(btrim(v_text)) = 0 OR length(v_text) > 410000 THEN
      RAISE EXCEPTION 'Invalid receipt length: %', p_label USING ERRCODE = '22023';
    END IF;
    IF v_text LIKE 'mali-receipt://%' THEN
      IF v_uid IS NULL OR v_text NOT LIKE ('mali-receipt://' || v_uid || '/%')
         OR strpos(v_text, '..') > 0 OR strpos(v_text, '\') > 0
         OR v_text !~ '^mali-receipt://[0-9a-fA-F-]+/[A-Za-z0-9._/-]+$' THEN
        RAISE EXCEPTION 'Unauthorized receipt path: %', p_label USING ERRCODE = '22023';
      END IF;
    ELSIF v_text !~* '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$' THEN
      RAISE EXCEPTION 'Unsupported receipt format: %', p_label USING ERRCODE = '22023';
    END IF;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION mali_validation.require_strings(JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION mali_validation.require_strings(JSONB, TEXT) TO authenticated;

COMMIT;
