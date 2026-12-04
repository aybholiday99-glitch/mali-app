-- Migration: 20261204000000_security_hardening_fixes.sql
-- Purpose:
--   1. Enforce MFA Assurance Level 2 (aal2) server-side inside public.mali_is_admin()
--      and report MFA assurance details cleanly in public.mali_check_admin_role().
--   2. Paginate public.mali_admin_get_users(p_limit, p_offset) (max 200 rows/page)
--      and record admin user-directory accesses into public.mali_admin_audit_log.
--   3. Harden search_path and privilege revocations on mali_check_maintenance_gate(),
--      admin RPCs, and storage.foldername().

BEGIN;

CREATE OR REPLACE FUNCTION public.mali_current_jwt_aal()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_claims JSONB;
  v_aal TEXT;
BEGIN
  BEGIN
    v_claims := NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb;
  EXCEPTION WHEN invalid_text_representation THEN
    v_claims := NULL;
  END;

  v_aal := COALESCE(
    v_claims ->> 'aal',
    NULLIF(pg_catalog.current_setting('request.jwt.claim.aal', true), '')
  );
  RETURN lower(NULLIF(pg_catalog.btrim(v_aal), ''));
END;
$$;

REVOKE ALL ON FUNCTION public.mali_current_jwt_aal() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mali_current_jwt_aal() TO authenticated;

CREATE OR REPLACE FUNCTION public.mali_is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_catalog
AS $$
  SELECT auth.uid() IS NOT NULL
    AND public.mali_current_jwt_aal() = 'aal2'
    AND EXISTS (
      SELECT 1
      FROM public.mali_admin_roles
      WHERE user_id = auth.uid()
        AND role IN ('owner', 'admin')
    );
$$;

REVOKE ALL ON FUNCTION public.mali_is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mali_is_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.mali_check_admin_role()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_catalog
AS $$
DECLARE
  v_uid UUID;
  v_role TEXT;
  v_aal TEXT;
  v_has_role BOOLEAN;
  v_mfa_verified BOOLEAN;
  v_is_admin BOOLEAN;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'is_admin', false,
      'has_admin_role', false,
      'mfa_verified', false,
      'aal', null,
      'role', null
    );
  END IF;

  SELECT role INTO v_role
  FROM public.mali_admin_roles
  WHERE user_id = v_uid;

  v_aal := COALESCE(public.mali_current_jwt_aal(), 'aal1');
  v_has_role := v_role IS NOT NULL AND v_role IN ('owner', 'admin');
  v_mfa_verified := v_aal = 'aal2';
  v_is_admin := v_has_role AND v_mfa_verified;

  RETURN jsonb_build_object(
    'is_admin', v_is_admin,
    'has_admin_role', v_has_role,
    'mfa_verified', v_mfa_verified,
    'aal', v_aal,
    'role', CASE WHEN v_is_admin THEN v_role ELSE null END,
    'user_id', v_uid
  );
END;
$$;

REVOKE ALL ON FUNCTION public.mali_check_admin_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mali_check_admin_role() TO authenticated;

-- Drop legacy zero-arg signature before adding bounded default-parameter version
-- so PostgREST / PostgreSQL never sees an ambiguous overload.
DROP FUNCTION IF EXISTS public.mali_admin_get_users();

CREATE OR REPLACE FUNCTION public.mali_admin_get_users(
  p_limit INTEGER DEFAULT 100,
  p_offset INTEGER DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, auth, pg_catalog
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
  v_offset INTEGER := GREATEST(COALESCE(p_offset, 0), 0);
  v_users JSONB;
BEGIN
  IF NOT public.mali_is_admin() THEN
    RAISE EXCEPTION 'غير مصرح لك بالوصول إلى قائمة مستخدمي النظام أو يلزم توثيق MFA (AAL2).'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object(
        'id', page.id,
        'email', COALESCE(page.email, 'لا يوجد بريد'),
        'name', COALESCE(page.raw_user_meta_data->>'name', 'مستخدم مالي'),
        'createdAt', COALESCE(page.created_at, clock_timestamp()),
        'lastActiveAt', COALESCE(page.snapshot_updated_at, page.created_at, clock_timestamp()),
        'status', CASE WHEN page.banned_until IS NOT NULL AND page.banned_until > clock_timestamp() THEN 'locked' ELSE 'active' END,
        'vaultStatus', CASE WHEN page.snapshot_user_id IS NOT NULL THEN 'synced' ELSE 'empty' END,
        'accountsCount', page.accounts_count,
        'transactionsCount', page.transactions_count
      )
      ORDER BY page.created_at DESC NULLS LAST, page.id
    )
    FROM (
      SELECT
        u.id,
        u.email,
        u.raw_user_meta_data,
        u.created_at,
        u.banned_until,
        s.user_id AS snapshot_user_id,
        s.updated_at AS snapshot_updated_at,
        (SELECT COUNT(*) FROM public.mali_accounts a WHERE a.user_id = u.id) AS accounts_count,
        (SELECT COUNT(*) FROM public.mali_transactions t WHERE t.user_id = u.id) AS transactions_count
      FROM auth.users u
      LEFT JOIN LATERAL (
        SELECT ms.user_id, ms.updated_at
        FROM public.mali_vault_snapshots ms
        WHERE ms.user_id = u.id
        ORDER BY ms.updated_at DESC
        LIMIT 1
      ) s ON true
      ORDER BY u.created_at DESC NULLS LAST, u.id
      LIMIT v_limit
      OFFSET v_offset
    ) AS page
  ), '[]'::jsonb) INTO v_users;

  INSERT INTO public.mali_admin_audit_log (actor_id, action, details)
  VALUES (
    v_uid,
    'users_directory_read',
    jsonb_build_object(
      'limit', v_limit,
      'offset', v_offset,
      'returned', jsonb_array_length(v_users)
    )
  );

  RETURN v_users;
END;
$$;

REVOKE ALL ON FUNCTION public.mali_admin_get_users(INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mali_admin_get_users(INTEGER, INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.mali_admin_get_security_events()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_catalog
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
          WHEN recent.action = 'users_directory_read' THEN 'استعراض قائمة المستخدمين (' || COALESCE(recent.details->>'returned', '0') || ' سجل)'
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

CREATE OR REPLACE FUNCTION public.mali_check_maintenance_gate()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.mali_system_settings
    WHERE key = 'maintenance_mode' AND (value->>'active')::boolean = true
  ) THEN
    RAISE EXCEPTION 'نظام مالي في وضع الصيانة المركزية حالياً. العمليات المالية متوقفة مؤقتاً.' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.mali_check_maintenance_gate() FROM PUBLIC, anon;

DO $$
BEGIN
  CREATE OR REPLACE FUNCTION storage.foldername(name TEXT)
  RETURNS TEXT[]
  LANGUAGE plpgsql
  SECURITY INVOKER
  SET search_path = ''
  AS $fn$
  DECLARE
    _parts TEXT[];
  BEGIN
    IF name IS NULL THEN
      RETURN NULL;
    END IF;
    SELECT pg_catalog.string_to_array(name, '/') INTO _parts;
    IF pg_catalog.array_length(_parts, 1) <= 1 THEN
      RETURN ARRAY[]::TEXT[];
    END IF;
    RETURN _parts[1:pg_catalog.array_length(_parts, 1) - 1];
  END;
  $fn$;
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END $$;

COMMIT;
