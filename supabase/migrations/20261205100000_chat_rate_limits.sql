-- Shared (cross-instance) rate limit for the gemini-chat edge function.
-- Replaces the per-instance in-memory counter. Fixed window, one row per user.
-- Rollback: supabase/rollbacks/20261205100000_chat_rate_limits.rollback.sql

CREATE TABLE IF NOT EXISTS public.chat_rate_limits (
  user_id uuid PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  hits integer NOT NULL DEFAULT 0
);

-- Service-role only: RLS on with no policies, no API-role grants.
ALTER TABLE public.chat_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_rate_limits FROM PUBLIC, anon, authenticated;

-- Atomically counts one request; returns false when the user is over the limit.
CREATE OR REPLACE FUNCTION public.consume_chat_quota(
  p_user_id uuid,
  p_max integer DEFAULT 12,
  p_window_seconds integer DEFAULT 60
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_hits integer;
BEGIN
  INSERT INTO public.chat_rate_limits AS r (user_id, window_start, hits)
  VALUES (p_user_id, now(), 1)
  ON CONFLICT (user_id) DO UPDATE SET
    window_start = CASE
      WHEN r.window_start <= now() - make_interval(secs => p_window_seconds) THEN now()
      ELSE r.window_start
    END,
    hits = CASE
      WHEN r.window_start <= now() - make_interval(secs => p_window_seconds) THEN 1
      ELSE r.hits + 1
    END
  RETURNING r.hits INTO v_hits;

  RETURN v_hits <= p_max;
END;
$function$;

REVOKE ALL ON FUNCTION public.consume_chat_quota(uuid, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_chat_quota(uuid, integer, integer) TO service_role;
