-- Server-side enforcement of module switches.
-- A RESTRICTIVE policy is ANDed with the existing policies, so nothing that already works is rewritten:
-- when a module is disabled, signed-in users (including system admins) lose access to its tables
-- until it is enabled again. service_role and SECURITY DEFINER functions are not affected by RLS.
-- Requires: 20261205110000_app_modules.sql
-- Rollback: supabase/rollbacks/20261205120000_module_rls_gate.rollback.sql

-- Missing row = enabled, matching the client behaviour.
CREATE OR REPLACE FUNCTION public.is_module_enabled(p_module text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE((SELECT enabled FROM public.app_modules WHERE id = p_module), true);
$function$;

REVOKE ALL ON FUNCTION public.is_module_enabled(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_module_enabled(text) TO authenticated, service_role;

-- ── warehouse ──
DROP POLICY IF EXISTS module_gate ON public.custody_items;
CREATE POLICY module_gate ON public.custody_items AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('warehouse')))
  WITH CHECK ((SELECT public.is_module_enabled('warehouse')));
DROP POLICY IF EXISTS module_gate ON public.disbursement_requests;
CREATE POLICY module_gate ON public.disbursement_requests AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('warehouse')))
  WITH CHECK ((SELECT public.is_module_enabled('warehouse')));
DROP POLICY IF EXISTS module_gate ON public.technical_inspections;
CREATE POLICY module_gate ON public.technical_inspections AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('warehouse')))
  WITH CHECK ((SELECT public.is_module_enabled('warehouse')));
DROP POLICY IF EXISTS module_gate ON public.inventory_settlements;
CREATE POLICY module_gate ON public.inventory_settlements AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('warehouse')))
  WITH CHECK ((SELECT public.is_module_enabled('warehouse')));
DROP POLICY IF EXISTS module_gate ON public.asset_movement_log;
CREATE POLICY module_gate ON public.asset_movement_log AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('warehouse')))
  WITH CHECK ((SELECT public.is_module_enabled('warehouse')));

-- ── procurement ──
DROP POLICY IF EXISTS module_gate ON public.suppliers;
CREATE POLICY module_gate ON public.suppliers AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('procurement')))
  WITH CHECK ((SELECT public.is_module_enabled('procurement')));
DROP POLICY IF EXISTS module_gate ON public.purchase_requests;
CREATE POLICY module_gate ON public.purchase_requests AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('procurement')))
  WITH CHECK ((SELECT public.is_module_enabled('procurement')));
DROP POLICY IF EXISTS module_gate ON public.purchase_request_items;
CREATE POLICY module_gate ON public.purchase_request_items AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('procurement')))
  WITH CHECK ((SELECT public.is_module_enabled('procurement')));
DROP POLICY IF EXISTS module_gate ON public.purchase_request_approvals;
CREATE POLICY module_gate ON public.purchase_request_approvals AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('procurement')))
  WITH CHECK ((SELECT public.is_module_enabled('procurement')));
DROP POLICY IF EXISTS module_gate ON public.supplier_quotes;
CREATE POLICY module_gate ON public.supplier_quotes AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('procurement')))
  WITH CHECK ((SELECT public.is_module_enabled('procurement')));
DROP POLICY IF EXISTS module_gate ON public.purchase_orders;
CREATE POLICY module_gate ON public.purchase_orders AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('procurement')))
  WITH CHECK ((SELECT public.is_module_enabled('procurement')));
DROP POLICY IF EXISTS module_gate ON public.supplier_contracts;
CREATE POLICY module_gate ON public.supplier_contracts AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('procurement')))
  WITH CHECK ((SELECT public.is_module_enabled('procurement')));

-- ── analytics ──
DROP POLICY IF EXISTS module_gate ON public.financial_reports;
CREATE POLICY module_gate ON public.financial_reports AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('analytics')))
  WITH CHECK ((SELECT public.is_module_enabled('analytics')));
DROP POLICY IF EXISTS module_gate ON public.budget_plans;
CREATE POLICY module_gate ON public.budget_plans AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('analytics')))
  WITH CHECK ((SELECT public.is_module_enabled('analytics')));
DROP POLICY IF EXISTS module_gate ON public.inventory_analytics_snapshots;
CREATE POLICY module_gate ON public.inventory_analytics_snapshots AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.is_module_enabled('analytics')))
  WITH CHECK ((SELECT public.is_module_enabled('analytics')));
