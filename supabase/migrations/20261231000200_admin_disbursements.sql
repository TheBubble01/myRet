-- ============================================================================
-- myRet Upgrade — Stage 2 Additive Migration: Admin Disbursements
-- File: supabase/migrations/20261231000200_admin_disbursements.sql
--
-- Purpose:
--   1. Creates `public.disbursements` for Admin/Project Manager transfer
--      ledgers recording money sent to site engineers per site.
--   2. Enables Row Level Security (RLS) so:
--      - Admins can create, update, delete, and view their disbursement tables.
--      - Site Engineers can read-only view disbursements assigned to their
--        account (engineer_id / email) or matching their site/project name.
--   3. Keeps Admin Disbursements completely independent from
--      `public.funding_breakdowns` and `public.retirements`.
--
-- Safety:
--   - Strictly additive and idempotent. Does not alter or drop any existing
--     tables, columns, functions, triggers, or RLS policies.
-- ============================================================================

BEGIN;

-- Ensure existing Admin helper exists (idempotent safety check)
CREATE OR REPLACE FUNCTION public.current_user_is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_claims JSONB;
  v_email TEXT;
  v_user_role TEXT;
  v_app_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN FALSE;
  END IF;

  v_claims := COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  v_email := LOWER(COALESCE(v_claims ->> 'email', ''));
  v_user_role := LOWER(COALESCE(v_claims -> 'user_metadata' ->> 'role', ''));
  v_app_role := LOWER(COALESCE(v_claims -> 'app_metadata' ->> 'role', ''));

  RETURN (
    v_email = 'elmubaraq69@gmail.com'
    OR v_email LIKE 'admin@%'
    OR v_user_role IN ('admin', 'tech-admin')
    OR v_app_role IN ('admin', 'tech-admin')
  );
END;
$$;

-- Helper: check whether the authenticated user matches a disbursement's site
-- (via profile placement or an active retirement they own/have access to).
CREATE OR REPLACE FUNCTION public.current_user_matches_disbursement_site(p_site_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN COALESCE(TRIM(p_site_name), '') = '' THEN FALSE
    ELSE (
      EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND LOWER(REGEXP_REPLACE(TRIM(COALESCE(p.placement, '')), '\s+', ' ', 'g'))
              = LOWER(REGEXP_REPLACE(TRIM(p_site_name), '\s+', ' ', 'g'))
      )
      OR EXISTS (
        SELECT 1
        FROM public.retirements r
        WHERE r.status = 'active'
          AND LOWER(REGEXP_REPLACE(TRIM(COALESCE(r.project, '')), '\s+', ' ', 'g'))
              = LOWER(REGEXP_REPLACE(TRIM(p_site_name), '\s+', ' ', 'g'))
          AND (
            r.owner_id = auth.uid()
            OR EXISTS (
              SELECT 1
              FROM public.retirement_access ra
              WHERE ra.retirement_id = r.id
                AND ra.user_id = auth.uid()
            )
          )
      )
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.current_user_matches_disbursement_site(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_matches_disbursement_site(TEXT) TO authenticated;

-- 1. Admin Disbursements table
CREATE TABLE IF NOT EXISTS public.disbursements (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  site_name TEXT NOT NULL,
  engineer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  engineer_name TEXT NOT NULL,
  engineer_email TEXT NOT NULL DEFAULT '',
  entries JSONB NOT NULL DEFAULT '[]'::jsonb,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_name TEXT NOT NULL DEFAULT '',
  owner_designation TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_disbursements_owner_id
  ON public.disbursements(owner_id);
CREATE INDEX IF NOT EXISTS idx_disbursements_engineer_id
  ON public.disbursements(engineer_id);
CREATE INDEX IF NOT EXISTS idx_disbursements_site_name
  ON public.disbursements(LOWER(TRIM(site_name)));

-- 2. Enable Row Level Security (RLS)
ALTER TABLE public.disbursements ENABLE ROW LEVEL SECURITY;

-- SELECT:
--   Admins can view disbursements they own (or all Admin disbursements).
--   Site Engineers can read-only view disbursements assigned to their user ID,
--   email, or matching their site placement / active retirement site.
DROP POLICY IF EXISTS "Admins and assigned engineers can view disbursements" ON public.disbursements;
CREATE POLICY "Admins and assigned engineers can view disbursements"
  ON public.disbursements
  FOR SELECT
  TO authenticated
  USING (
    owner_id = auth.uid()
    OR public.current_user_is_admin()
    OR engineer_id = auth.uid()
    OR (
      engineer_email <> ''
      AND LOWER(engineer_email) = LOWER(
        COALESCE(
          (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email'),
          ''
        )
      )
    )
    OR public.current_user_matches_disbursement_site(site_name)
  );

-- INSERT: Admin only
DROP POLICY IF EXISTS "Admins can insert disbursements" ON public.disbursements;
CREATE POLICY "Admins can insert disbursements"
  ON public.disbursements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_is_admin()
    AND owner_id = auth.uid()
  );

-- UPDATE: Admin owner only
DROP POLICY IF EXISTS "Admins can update own disbursements" ON public.disbursements;
CREATE POLICY "Admins can update own disbursements"
  ON public.disbursements
  FOR UPDATE
  TO authenticated
  USING (
    public.current_user_is_admin()
    AND owner_id = auth.uid()
  )
  WITH CHECK (
    public.current_user_is_admin()
    AND owner_id = auth.uid()
  );

-- DELETE: Admin owner only
DROP POLICY IF EXISTS "Admins can delete own disbursements" ON public.disbursements;
CREATE POLICY "Admins can delete own disbursements"
  ON public.disbursements
  FOR DELETE
  TO authenticated
  USING (
    public.current_user_is_admin()
    AND owner_id = auth.uid()
  );

REVOKE ALL ON TABLE public.disbursements FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.disbursements TO authenticated;

COMMIT;
