-- A private association between a Mike chat turn and its authoritative
-- Placedon conversation/run. No prompt, document text, or legal answer is
-- duplicated in Mike's database.
CREATE TABLE IF NOT EXISTS public.placedon_chat_turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  request_id text NOT NULL CHECK (length(request_id) BETWEEN 8 AND 128),
  placedon_conversation_id text CHECK (
    placedon_conversation_id IS NULL OR length(placedon_conversation_id) BETWEEN 1 AND 128
  ),
  placedon_message_id text CHECK (
    placedon_message_id IS NULL OR length(placedon_message_id) BETWEEN 1 AND 128
  ),
  placedon_run_id text CHECK (
    placedon_run_id IS NULL OR length(placedon_run_id) BETWEEN 1 AND 128
  ),
  status text NOT NULL CHECK (status IN (
    'SENDING', 'OUTCOME_UNKNOWN', 'QUEUED', 'ANSWERED', 'PARTIAL',
    'NEEDS_LAWYER', 'ABSTAINED', 'UNANSWERED', 'FAILED', 'CANCELLED', 'COMPLETED'
  )),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, chat_id, request_id)
);

ALTER TABLE public.placedon_chat_turns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.placedon_chat_turns FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.placedon_chat_turns TO service_role;

CREATE INDEX IF NOT EXISTS idx_placedon_chat_turns_chat_created
  ON public.placedon_chat_turns(chat_id, created_at, id);
CREATE INDEX IF NOT EXISTS idx_placedon_chat_turns_user_updated
  ON public.placedon_chat_turns(user_id, updated_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_placedon_chat_turns_user_run
  ON public.placedon_chat_turns(user_id, placedon_run_id)
  WHERE placedon_run_id IS NOT NULL;
