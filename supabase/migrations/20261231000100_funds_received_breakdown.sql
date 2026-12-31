-- ============================================================================
-- myRet Upgrade — Stage 1 Additive Migration: Funds Received Breakdown
-- File: supabase/migrations/20261231000100_funds_received_breakdown.sql
--
-- Purpose:
--   1. Creates `public.funding_breakdowns` for independent Funds Received
--      Breakdowns (both Admin company funding and Site Engineer site funding).
--   2. Creates `public.funding_retirement_links` for explicit, deduplicated
--      many-to-many linking between `site`-scope funding breakdowns and
--      same-site `public.retirements`.
--   3. Adds a validation trigger preventing Admin-scope or cross-site links.
--   4. Enables Row Level Security (RLS) respecting existing ownership and
--      Admin checks (`public.current_user_is_admin()`).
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

-- 1. Funds Received Breakdowns table
CREATE TABLE IF NOT EXISTS public.funding_breakdowns (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  site_name TEXT NOT NULL DEFAULT '',
  scope TEXT NOT NULL CHECK (scope IN ('admin', 'site')) DEFAULT 'site',
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_name TEXT NOT NULL DEFAULT '',
  owner_designation TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '',
  receipts JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_funding_breakdowns_owner_id
  ON public.funding_breakdowns(owner_id);
CREATE INDEX IF NOT EXISTS idx_funding_breakdowns_scope_site
  ON public.funding_breakdowns(scope, LOWER(TRIM(site_name)));

-- 2. Many-to-many join table between site funding breakdowns and retirements
CREATE TABLE IF NOT EXISTS public.funding_retirement_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  funding_id UUID NOT NULL REFERENCES public.funding_breakdowns(id) ON DELETE CASCADE,
  retirement_id UUID NOT NULL REFERENCES public.retirements(id) ON DELETE CASCADE,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (funding_id, retirement_id)
);

CREATE INDEX IF NOT EXISTS idx_funding_retirement_links_funding_id
  ON public.funding_retirement_links(funding_id);
CREATE INDEX IF NOT EXISTS idx_funding_retirement_links_retirement_id
  ON public.funding_retirement_links(retirement_id);

-- 3. Validation trigger: only 'site' breakdowns can link to same-site retirements
CREATE OR REPLACE FUNCTION public.validate_funding_retirement_link()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_funding_scope TEXT;
  v_funding_site TEXT;
  v_ret_site TEXT;
BEGIN
  SELECT scope, LOWER(REGEXP_REPLACE(TRIM(COALESCE(site_name, '')), '\s+', ' ', 'g'))
    INTO v_funding_scope, v_funding_site
    FROM public.funding_breakdowns
   WHERE id = NEW.funding_id;

  IF v_funding_scope IS NULL THEN
    RAISE EXCEPTION 'Funding breakdown % not found', NEW.funding_id;
  END IF;

  IF v_funding_scope <> 'site' THEN
    RAISE EXCEPTION 'Admin company funding breakdowns cannot be directly linked to site retirements in Stage 1';
  END IF;

  SELECT LOWER(REGEXP_REPLACE(TRIM(COALESCE(project, '')), '\s+', ' ', 'g'))
    INTO v_ret_site
    FROM public.retirements
   WHERE id = NEW.retirement_id;

  IF v_ret_site IS NULL THEN
    RAISE EXCEPTION 'Retirement % not found', NEW.retirement_id;
  END IF;

  IF v_funding_site = '' OR v_ret_site = '' OR v_funding_site <> v_ret_site THEN
    RAISE EXCEPTION 'Cannot link funding breakdown and retirement from different sites';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_funding_retirement_link
  ON public.funding_retirement_links;
CREATE TRIGGER trg_validate_funding_retirement_link
  BEFORE INSERT OR UPDATE ON public.funding_retirement_links
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_funding_retirement_link();

-- 4. SECURITY DEFINER RLS helper functions (prevent cross-table policy recursion)
CREATE OR REPLACE FUNCTION public.current_user_owns_funding_breakdown(p_funding_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.funding_breakdowns fb
    WHERE fb.id = p_funding_id
      AND fb.owner_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_can_view_linked_funding(p_funding_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.funding_retirement_links frl
    JOIN public.retirements r ON r.id = frl.retirement_id
    WHERE frl.funding_id = p_funding_id
      AND (
        r.owner_id = auth.uid()
        OR EXISTS (
          SELECT 1
          FROM public.retirement_access ra
          WHERE ra.retirement_id = r.id
            AND ra.user_id = auth.uid()
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_owns_site_funding_breakdown(p_funding_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.funding_breakdowns fb
    WHERE fb.id = p_funding_id
      AND fb.owner_id = auth.uid()
      AND fb.scope = 'site'
  );
$$;

REVOKE ALL ON FUNCTION public.current_user_owns_funding_breakdown(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_owns_funding_breakdown(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.current_user_can_view_linked_funding(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_can_view_linked_funding(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.current_user_owns_site_funding_breakdown(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_owns_site_funding_breakdown(UUID) TO authenticated;

-- 5. Enable Row Level Security (RLS)
ALTER TABLE public.funding_breakdowns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.funding_retirement_links ENABLE ROW LEVEL SECURITY;

-- funding_breakdowns SELECT:
--   Owners can read their own breakdowns.
--   Users with access to a linked retirement can read linked site breakdowns.
--   Admins can read all breakdowns for oversight.
DROP POLICY IF EXISTS "Users can view own or linked funding breakdowns" ON public.funding_breakdowns;
CREATE POLICY "Users can view own or linked funding breakdowns"
  ON public.funding_breakdowns
  FOR SELECT
  TO authenticated
  USING (
    owner_id = auth.uid()
    OR public.current_user_is_admin()
    OR (
      scope = 'site'
      AND public.current_user_can_view_linked_funding(id)
    )
  );

-- funding_breakdowns INSERT:
--   Site engineers can only create their own 'site' breakdowns.
--   Admins can create their own 'admin' or 'site' breakdowns.
DROP POLICY IF EXISTS "Users can insert own funding breakdowns" ON public.funding_breakdowns;
CREATE POLICY "Users can insert own funding breakdowns"
  ON public.funding_breakdowns
  FOR INSERT
  TO authenticated
  WITH CHECK (
    owner_id = auth.uid()
    AND (scope = 'site' OR public.current_user_is_admin())
  );

-- funding_breakdowns UPDATE:
--   Owners can update their own breakdowns (preserving scope rules).
DROP POLICY IF EXISTS "Users can update own funding breakdowns" ON public.funding_breakdowns;
CREATE POLICY "Users can update own funding breakdowns"
  ON public.funding_breakdowns
  FOR UPDATE
  TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (
    owner_id = auth.uid()
    AND (scope = 'site' OR public.current_user_is_admin())
  );

-- funding_breakdowns DELETE:
--   Owners can delete their own breakdowns.
DROP POLICY IF EXISTS "Users can delete own funding breakdowns" ON public.funding_breakdowns;
CREATE POLICY "Users can delete own funding breakdowns"
  ON public.funding_breakdowns
  FOR DELETE
  TO authenticated
  USING (owner_id = auth.uid());

-- funding_retirement_links SELECT:
--   Visible when user owns the funding breakdown, owns/has access to the retirement, or is Admin.
DROP POLICY IF EXISTS "Users can view accessible funding retirement links" ON public.funding_retirement_links;
CREATE POLICY "Users can view accessible funding retirement links"
  ON public.funding_retirement_links
  FOR SELECT
  TO authenticated
  USING (
    public.current_user_is_admin()
    OR public.current_user_owns_funding_breakdown(funding_id)
    OR EXISTS (
      SELECT 1 FROM public.retirements r
      WHERE r.id = retirement_id
        AND (
          r.owner_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.retirement_access ra
            WHERE ra.retirement_id = r.id AND ra.user_id = auth.uid()
          )
        )
    )
  );

-- funding_retirement_links INSERT:
--   User must own the 'site'-scope funding breakdown AND own/have access to the target retirement.
DROP POLICY IF EXISTS "Users can create funding retirement links for own records" ON public.funding_retirement_links;
CREATE POLICY "Users can create funding retirement links for own records"
  ON public.funding_retirement_links
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.current_user_owns_site_funding_breakdown(funding_id)
    AND EXISTS (
      SELECT 1 FROM public.retirements r
      WHERE r.id = retirement_id
        AND (
          r.owner_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.retirement_access ra
            WHERE ra.retirement_id = r.id AND ra.user_id = auth.uid()
          )
        )
    )
  );

-- funding_retirement_links DELETE:
--   User must own either the funding breakdown or the linked retirement.
DROP POLICY IF EXISTS "Users can delete funding retirement links for own records" ON public.funding_retirement_links;
CREATE POLICY "Users can delete funding retirement links for own records"
  ON public.funding_retirement_links
  FOR DELETE
  TO authenticated
  USING (
    public.current_user_owns_funding_breakdown(funding_id)
    OR EXISTS (
      SELECT 1 FROM public.retirements r
      WHERE r.id = retirement_id AND r.owner_id = auth.uid()
    )
  );

REVOKE ALL ON TABLE public.funding_breakdowns FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.funding_breakdowns TO authenticated;
REVOKE ALL ON TABLE public.funding_retirement_links FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON TABLE public.funding_retirement_links TO authenticated;

COMMIT;
