-- Migration date: 2026-12-03
-- Scheduled cleanup function for expired Placedon sessions.
-- Called by the worker or pg_cron; uses the existing expires_at index.

CREATE OR REPLACE FUNCTION public.cleanup_expired_placedon_sessions(
  batch_size int DEFAULT 1000
)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_count int;
BEGIN
  WITH expired AS (
    SELECT user_id
    FROM user_placedon_sessions
    WHERE expires_at < now()
    LIMIT batch_size
    FOR UPDATE SKIP LOCKED
  )
  DELETE FROM user_placedon_sessions
  WHERE user_id IN (SELECT user_id FROM expired);

  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;

COMMENT ON FUNCTION public.cleanup_expired_placedon_sessions IS
  'Deletes expired Placedon sessions in batches. Returns count of rows removed.';
