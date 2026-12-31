-- ============================================================================
-- myRet Upgrade — Stage 4 Additive Migration: Central Expenditure & HARDCORE
-- File: supabase/migrations/20261231000400_central_expenditure_and_hardcore.sql
--
-- Purpose:
--   1. Creates `public.central_expenditure_tables` for Admin/Project Manager
--      centrally managed expenditure tables (Date, Description, Amount).
--      Site Engineers have read-only access to tables matching their site.
--   2. Creates `public.hardcore_tables` for independent HARDCORE tables
--      (Rate, Trips, calculated Amount = Rate × Trips). Each user strictly
--      owns and manages their own HARDCORE tables.
--   3. Keeps both tables completely independent from retirements, funding
--      breakdowns, disbursements, and artisan tables.
--
-- Safety:
--   - Strictly additive and idempotent. Does not alter or drop any existing
--     tables, columns, functions, triggers, or RLS policies.
-- ============================================================================

BEGIN;

-- Idempotent Admin check helper (same contract as existing migrations)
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

-- Helper: check whether the authenticated user matches a table's site name
-- via profile placement or an active retirement they own/have access to.
CREATE OR REPLACE FUNCTION public.current_user_matches_central_site(p_site_name TEXT)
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

REVOKE ALL ON FUNCTION public.current_user_matches_central_site(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_matches_central_site(TEXT) TO authenticated;

-- 1. Central Expenditure tables
CREATE TABLE IF NOT EXISTS public.central_expenditure_tables (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT 'Central Expenditure',
  site_name TEXT NOT NULL DEFAULT '',
  entries JSONB NOT NULL DEFAULT '[]'::jsonb,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_name TEXT NOT NULL DEFAULT '',
  owner_designation TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_central_expenditure_owner_id
  ON public.central_expenditure_tables(owner_id);
CREATE INDEX IF NOT EXISTS idx_central_expenditure_site_name
  ON public.central_expenditure_tables(LOWER(TRIM(site_name)));

ALTER TABLE public.central_expenditure_tables ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins and matching site engineers can view central expenditure" ON public.central_expenditure_tables;
CREATE POLICY "Admins and matching site engineers can view central expenditure"
  ON public.central_expenditure_tables
  FOR SELECT
  TO authenticated
  USING (
    owner_id = auth.uid()
    OR public.current_user_is_admin()
    OR public.current_user_matches_central_site(site_name)
  );

DROP POLICY IF EXISTS "Admins can insert central expenditure" ON public.central_expenditure_tables;
CREATE POLICY "Admins can insert central expenditure"
  ON public.central_expenditure_tables
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_is_admin()
    AND owner_id = auth.uid()
  );

DROP POLICY IF EXISTS "Admins can update own central expenditure" ON public.central_expenditure_tables;
CREATE POLICY "Admins can update own central expenditure"
  ON public.central_expenditure_tables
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

DROP POLICY IF EXISTS "Admins can delete own central expenditure" ON public.central_expenditure_tables;
CREATE POLICY "Admins can delete own central expenditure"
  ON public.central_expenditure_tables
  FOR DELETE
  TO authenticated
  USING (
    public.current_user_is_admin()
    AND owner_id = auth.uid()
  );

REVOKE ALL ON TABLE public.central_expenditure_tables FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.central_expenditure_tables TO authenticated;

-- 2. HARDCORE tables (strictly owner-isolated)
CREATE TABLE IF NOT EXISTS public.hardcore_tables (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT 'HARDCORE',
  site_name TEXT NOT NULL DEFAULT '',
  entries JSONB NOT NULL DEFAULT '[]'::jsonb,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_name TEXT NOT NULL DEFAULT '',
  owner_designation TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hardcore_tables_owner_id
  ON public.hardcore_tables(owner_id);
CREATE INDEX IF NOT EXISTS idx_hardcore_tables_site_name
  ON public.hardcore_tables(LOWER(TRIM(site_name)));

ALTER TABLE public.hardcore_tables ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own hardcore tables" ON public.hardcore_tables;
CREATE POLICY "Users can view own hardcore tables"
  ON public.hardcore_tables
  FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "Users can insert own hardcore tables" ON public.hardcore_tables;
CREATE POLICY "Users can insert own hardcore tables"
  ON public.hardcore_tables
  FOR INSERT
  TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "Users can update own hardcore tables" ON public.hardcore_tables;
CREATE POLICY "Users can update own hardcore tables"
  ON public.hardcore_tables
  FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "Users can delete own hardcore tables" ON public.hardcore_tables;
CREATE POLICY "Users can delete own hardcore tables"
  ON public.hardcore_tables
  FOR DELETE
  TO authenticated
  USING (owner_id = auth.uid());

REVOKE ALL ON TABLE public.hardcore_tables FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.hardcore_tables TO authenticated;

COMMIT;
