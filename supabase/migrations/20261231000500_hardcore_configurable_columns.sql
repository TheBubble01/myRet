-- ============================================================================
-- myRet — Stage 4 Correction Additive Migration: Configurable HARDCORE Columns
-- File: supabase/migrations/20261231000500_hardcore_configurable_columns.sql
--
-- Purpose:
--   Adds an optional JSONB `columns` column to `public.hardcore_tables` so
--   configured column definitions (labels, types, order, and built-in role
--   locks for Rate/Trips/Amount) sync across devices.
--
-- Compatibility & Safety:
--   - Strictly additive and idempotent.
--   - Existing rows receive `'[]'::jsonb`; the application supplies default
--     Rate / Trips / Amount columns automatically whenever `columns` is empty.
--   - Does not modify or drop any existing columns, entries, RLS policies,
--     or unrelated tables.
-- ============================================================================

BEGIN;

ALTER TABLE public.hardcore_tables
  ADD COLUMN IF NOT EXISTS columns JSONB NOT NULL DEFAULT '[]'::jsonb;

COMMIT;
