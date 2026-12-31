-- ============================================================================
-- myRet Upgrade — Stage 6 Additive Migration: Overall Summary & Executive Summary
-- File: supabase/migrations/20261231000700_overall_summary.sql
--
-- Purpose:
--   Creates `public.overall_summaries` for Admin/Project Manager consolidation of
--   manually linked expenditure tables (Overall Sites Retirement, Artisan,
--   Central Expenditure, Supply) and manually linked Admin Funds Received
--   Breakdowns, along with the Executive Summary comment.
--
-- Access Control:
--   - Strictly Admin/Project Manager only via existing `public.current_user_is_admin()`.
--   - Site Engineers cannot read, insert, update, or delete rows in this table.
--
-- Safety:
--   - Strictly additive and idempotent. Does not alter or drop any existing
--     tables, columns, triggers, functions, or RLS policies.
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

CREATE TABLE IF NOT EXISTS public.overall_summaries (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT 'Overall Summary',
  expenditure_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  funding_links JSONB NOT NULL DEFAULT '[]'::jsonb,
  comment TEXT NOT NULL DEFAULT '',
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_name TEXT NOT NULL DEFAULT '',
  owner_designation TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_overall_summaries_owner_id
  ON public.overall_summaries(owner_id);

ALTER TABLE public.overall_summaries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can view own overall summaries" ON public.overall_summaries;
CREATE POLICY "Admins can view own overall summaries"
  ON public.overall_summaries
  FOR SELECT
  TO authenticated
  USING (
    public.current_user_is_admin()
    AND owner_id = auth.uid()
  );

DROP POLICY IF EXISTS "Admins can insert overall summaries" ON public.overall_summaries;
CREATE POLICY "Admins can insert overall summaries"
  ON public.overall_summaries
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_is_admin()
    AND owner_id = auth.uid()
  );

DROP POLICY IF EXISTS "Admins can update own overall summaries" ON public.overall_summaries;
CREATE POLICY "Admins can update own overall summaries"
  ON public.overall_summaries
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

DROP POLICY IF EXISTS "Admins can delete own overall summaries" ON public.overall_summaries;
CREATE POLICY "Admins can delete own overall summaries"
  ON public.overall_summaries
  FOR DELETE
  TO authenticated
  USING (
    public.current_user_is_admin()
    AND owner_id = auth.uid()
  );

REVOKE ALL ON TABLE public.overall_summaries FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.overall_summaries TO authenticated;

COMMIT;
