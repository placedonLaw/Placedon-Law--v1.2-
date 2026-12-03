-- Migration date: 2026-11-30

-- Native Placedon legal-orchestration runs. Chat authorization is checked by
-- the API before service-role access; browser roles never read these rows.
CREATE TABLE IF NOT EXISTS public.legal_research_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  request_hash char(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  question text NOT NULL CHECK (length(question) BETWEEN 1 AND 4000),
  task text CHECK (task IS NULL OR task IN (
    'held_law', 'case_discovery', 'live_docket', 'document_review',
    'drafting', 'public_research'
  )),
  classification jsonb NOT NULL,
  requested_source_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  public_web_consent boolean NOT NULL DEFAULT false,
  status text NOT NULL CHECK (status IN (
    'NEEDS_CLARIFICATION', 'BLOCKED', 'QUEUED', 'RUNNING', 'VERIFIED',
    'PARTIAL', 'NEEDS_LAWYER', 'ABSTAINED', 'UNANSWERED', 'FAILED', 'CANCELLED'
  )),
  blocked_reason text,
  orchestration jsonb,
  result jsonb,
  trace jsonb NOT NULL DEFAULT '[]'::jsonb,
  execution_token uuid,
  lease_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, chat_id, request_id),
  CHECK (
    (status = 'RUNNING' AND execution_token IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR (status <> 'RUNNING' AND execution_token IS NULL AND lease_expires_at IS NULL)
  )
);

COMMENT ON TABLE public.legal_research_runs IS
  'Legal questions and traces are retained with their parent chat and cascade on chat, user, organization, or project deletion. No independent TTL is configured; organization retention controls must be defined before production use.';

ALTER TABLE public.legal_research_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.legal_research_runs FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.legal_research_runs TO service_role;

CREATE INDEX IF NOT EXISTS legal_research_runs_chat_created_idx
  ON public.legal_research_runs(chat_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS legal_research_runs_actor_history_idx
  ON public.legal_research_runs(chat_id, user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS legal_research_runs_org_created_idx
  ON public.legal_research_runs(organization_id, created_at DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS legal_research_runs_project_created_idx
  ON public.legal_research_runs(project_id, created_at DESC)
  WHERE project_id IS NOT NULL;

INSERT INTO public.schema_migrations (filename)
VALUES ('20261130_01_legal_research_runs.sql')
ON CONFLICT (filename) DO NOTHING;
