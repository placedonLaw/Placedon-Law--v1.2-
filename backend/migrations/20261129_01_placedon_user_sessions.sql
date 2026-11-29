-- Per-Mike-user Placedon sessions. Credentials are written only by the API
-- service role; browser roles must never read or write session material.
CREATE TABLE IF NOT EXISTS public.user_placedon_sessions (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_id text NOT NULL,
  tenant_id text NOT NULL,
  account_email text NOT NULL,
  encrypted_session text NOT NULL,
  session_iv text NOT NULL,
  session_tag text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_placedon_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_placedon_sessions FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.user_placedon_sessions TO service_role;

CREATE INDEX IF NOT EXISTS idx_user_placedon_sessions_expiry
  ON public.user_placedon_sessions(expires_at);
