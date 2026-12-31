-- ============================================================================
-- myRet Upgrade — Stage 3 Additive Migration: Independent Artisan Tables
-- File: supabase/migrations/20261231000300_artisan_tables.sql
--
-- Purpose:
--   1. Creates `public.artisan_tables` storing independent, customisable
--      Artisan tables (table name, site association, stable column definitions
--      in `columns` JSONB, and entry values in `rows` JSONB).
--   2. Enables Row Level Security (RLS) keeping each user's working Artisan
--      tables strictly separated (`owner_id = auth.uid()`).
--   3. Preserves all existing retirement, funding, disbursement, and global
--      customisation tables and policies untouched.
--
-- Safety:
--   - Strictly additive and idempotent. Does not alter or drop any existing
--     tables, columns, functions, triggers, or RLS policies.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.artisan_tables (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT 'Artisan',
  site_name TEXT NOT NULL DEFAULT '',
  columns JSONB NOT NULL DEFAULT '[]'::jsonb,
  rows JSONB NOT NULL DEFAULT '[]'::jsonb,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_name TEXT NOT NULL DEFAULT '',
  owner_designation TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_artisan_tables_owner_id
  ON public.artisan_tables(owner_id);
CREATE INDEX IF NOT EXISTS idx_artisan_tables_site_name
  ON public.artisan_tables(LOWER(TRIM(site_name)));

-- Enable Row Level Security (RLS)
ALTER TABLE public.artisan_tables ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own artisan tables" ON public.artisan_tables;
CREATE POLICY "Users can view own artisan tables"
  ON public.artisan_tables
  FOR SELECT
  TO authenticated
  USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "Users can insert own artisan tables" ON public.artisan_tables;
CREATE POLICY "Users can insert own artisan tables"
  ON public.artisan_tables
  FOR INSERT
  TO authenticated
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "Users can update own artisan tables" ON public.artisan_tables;
CREATE POLICY "Users can update own artisan tables"
  ON public.artisan_tables
  FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "Users can delete own artisan tables" ON public.artisan_tables;
CREATE POLICY "Users can delete own artisan tables"
  ON public.artisan_tables
  FOR DELETE
  TO authenticated
  USING (owner_id = auth.uid());

REVOKE ALL ON TABLE public.artisan_tables FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.artisan_tables TO authenticated;

COMMIT;
