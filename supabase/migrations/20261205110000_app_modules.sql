-- Enable/disable switches for application modules (Odoo-style apps).
-- Everyone signed in can read the state (the UI needs it); only a system admin can change it.
-- Core modules can never be disabled (enforced here as well as in the UI).
-- Rollback: supabase/rollbacks/20261205110000_app_modules.rollback.sql

CREATE TABLE IF NOT EXISTS public.app_modules (
  id text PRIMARY KEY CHECK (id IN ('dashboard', 'warehouse', 'procurement', 'analytics', 'administration', 'support')),
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT app_modules_core_always_enabled CHECK (enabled OR id NOT IN ('dashboard', 'administration', 'support'))
);

INSERT INTO public.app_modules (id) VALUES
  ('dashboard'), ('warehouse'), ('procurement'), ('analytics'), ('administration'), ('support')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.app_modules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_modules_read ON public.app_modules;
CREATE POLICY app_modules_read ON public.app_modules FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS app_modules_admin_update ON public.app_modules;
CREATE POLICY app_modules_admin_update ON public.app_modules FOR UPDATE TO authenticated
  USING ((SELECT public.is_system_admin()))
  WITH CHECK ((SELECT public.is_system_admin()));

REVOKE ALL ON public.app_modules FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.app_modules TO authenticated;
GRANT ALL ON public.app_modules TO service_role;

-- Stamp who/when on every change, regardless of what the client sends.
CREATE OR REPLACE FUNCTION public.trg_app_modules_stamp()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := (SELECT auth.uid());
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS app_modules_stamp ON public.app_modules;
CREATE TRIGGER app_modules_stamp BEFORE UPDATE ON public.app_modules
  FOR EACH ROW EXECUTE FUNCTION public.trg_app_modules_stamp();
