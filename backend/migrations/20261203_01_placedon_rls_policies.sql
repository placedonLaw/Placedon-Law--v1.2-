-- Migration date: 2026-12-03
-- Add explicit RLS policies for Placedon tables as defense-in-depth.
-- The backend connects as service_role which bypasses RLS, but these
-- policies ensure that if the runtime role ever changes or a client-side
-- query reaches these tables, default-deny is enforced at the row level.

-- user_placedon_sessions: each user can only see/modify their own session
DROP POLICY IF EXISTS placedon_sessions_user_select ON public.user_placedon_sessions;
CREATE POLICY placedon_sessions_user_select ON public.user_placedon_sessions
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS placedon_sessions_user_insert ON public.user_placedon_sessions;
CREATE POLICY placedon_sessions_user_insert ON public.user_placedon_sessions
  FOR INSERT WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS placedon_sessions_user_update ON public.user_placedon_sessions;
CREATE POLICY placedon_sessions_user_update ON public.user_placedon_sessions
  FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS placedon_sessions_user_delete ON public.user_placedon_sessions;
CREATE POLICY placedon_sessions_user_delete ON public.user_placedon_sessions
  FOR DELETE USING (user_id = auth.uid());

-- placedon_chat_turns: each user can only see their own turns
DROP POLICY IF EXISTS placedon_turns_user_select ON public.placedon_chat_turns;
CREATE POLICY placedon_turns_user_select ON public.placedon_chat_turns
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS placedon_turns_user_insert ON public.placedon_chat_turns;
CREATE POLICY placedon_turns_user_insert ON public.placedon_chat_turns
  FOR INSERT WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS placedon_turns_user_update ON public.placedon_chat_turns;
CREATE POLICY placedon_turns_user_update ON public.placedon_chat_turns
  FOR UPDATE USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS placedon_turns_user_delete ON public.placedon_chat_turns;
CREATE POLICY placedon_turns_user_delete ON public.placedon_chat_turns
  FOR DELETE USING (user_id = auth.uid());
