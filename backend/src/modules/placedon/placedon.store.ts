import { createServerSupabase, type Db } from "../../lib/supabase";
import { decryptString, encryptString } from "../../lib/mcp/client";

export type PlacedonSession = {
  token: string;
  actorId: string;
  tenantId: string;
  email: string;
  expiresAt: string;
};

type SessionRow = {
  actor_id: string;
  tenant_id: string;
  account_email: string;
  encrypted_session: string;
  session_iv: string;
  session_tag: string;
  expires_at: string;
};

const SESSION_COLUMNS =
  "actor_id, tenant_id, account_email, encrypted_session, session_iv, session_tag, expires_at";

export type PlacedonTurnStatus =
  | "SENDING"
  | "OUTCOME_UNKNOWN"
  | "QUEUED"
  | "ANSWERED"
  | "PARTIAL"
  | "NEEDS_LAWYER"
  | "ABSTAINED"
  | "UNANSWERED"
  | "FAILED"
  | "CANCELLED"
  | "COMPLETED";

export type PlacedonChatTurn = {
  id: string;
  chat_id: string;
  user_id: string;
  request_id: string;
  placedon_conversation_id: string | null;
  placedon_message_id: string | null;
  placedon_run_id: string | null;
  status: PlacedonTurnStatus;
  created_at: string;
  updated_at: string;
};

const TURN_COLUMNS =
  "id, chat_id, user_id, request_id, placedon_conversation_id, placedon_message_id, placedon_run_id, status, created_at, updated_at";

export async function reservePlacedonTurn(
  userId: string,
  chatId: string,
  requestId: string,
  db: Db = createServerSupabase(),
): Promise<{ created: boolean; turn: PlacedonChatTurn }> {
  const { data, error } = await db
    .from("placedon_chat_turns")
    .insert({
      user_id: userId,
      chat_id: chatId,
      request_id: requestId,
      status: "SENDING",
    })
    .select(TURN_COLUMNS)
    .single();
  if (!error && data) return { created: true, turn: data as PlacedonChatTurn };

  // A unique request key is the duplicate-send boundary. The existing record
  // is returned so callers can resume/poll it, never issue a second legal send.
  if (error?.code === "23505") {
    const existing = await getPlacedonTurn(userId, chatId, requestId, db);
    if (existing) return { created: false, turn: existing };
  }
  throw new Error("Placedon turn could not be reserved");
}

export async function updatePlacedonTurn(
  userId: string,
  chatId: string,
  requestId: string,
  update: Pick<PlacedonChatTurn, "status"> & Partial<Pick<PlacedonChatTurn,
    "placedon_conversation_id" | "placedon_message_id" | "placedon_run_id">>,
  db: Db = createServerSupabase(),
): Promise<void> {
  const { error } = await db
    .from("placedon_chat_turns")
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("chat_id", chatId)
    .eq("request_id", requestId);
  if (error) throw new Error("Placedon turn could not be updated");
}

export async function getPlacedonTurn(
  userId: string,
  chatId: string,
  requestId: string,
  db: Db = createServerSupabase(),
): Promise<PlacedonChatTurn | null> {
  const { data, error } = await db
    .from("placedon_chat_turns")
    .select(TURN_COLUMNS)
    .eq("user_id", userId)
    .eq("chat_id", chatId)
    .eq("request_id", requestId)
    .maybeSingle();
  if (error) throw new Error("Placedon turn could not be loaded");
  return (data as PlacedonChatTurn | null) ?? null;
}

export async function getPlacedonTurnByRunId(
  userId: string,
  runId: string,
  db: Db = createServerSupabase(),
): Promise<PlacedonChatTurn | null> {
  const { data, error } = await db
    .from("placedon_chat_turns")
    .select(TURN_COLUMNS)
    .eq("user_id", userId)
    .eq("placedon_run_id", runId)
    .maybeSingle();
  if (error) throw new Error("Placedon run link could not be loaded");
  return (data as PlacedonChatTurn | null) ?? null;
}

export async function getPlacedonTurnByConversationId(
  userId: string,
  conversationId: string,
  db: Db = createServerSupabase(),
): Promise<PlacedonChatTurn | null> {
  const { data, error } = await db
    .from("placedon_chat_turns")
    .select(TURN_COLUMNS)
    .eq("user_id", userId)
    .eq("placedon_conversation_id", conversationId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Placedon conversation link could not be loaded");
  return (data as PlacedonChatTurn | null) ?? null;
}

export async function listPlacedonTurns(
  userId: string,
  chatId: string,
  db: Db = createServerSupabase(),
): Promise<PlacedonChatTurn[]> {
  const { data, error } = await db
    .from("placedon_chat_turns")
    .select(TURN_COLUMNS)
    .eq("user_id", userId)
    .eq("chat_id", chatId)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) throw new Error("Placedon turns could not be loaded");
  return (data as PlacedonChatTurn[] | null) ?? [];
}

export async function savePlacedonSession(
  userId: string,
  session: PlacedonSession,
  db: Db = createServerSupabase(),
) {
  const encrypted = encryptString(session.token);
  const { error } = await db.from("user_placedon_sessions").upsert(
    {
      user_id: userId,
      actor_id: session.actorId,
      tenant_id: session.tenantId,
      account_email: session.email,
      encrypted_session: encrypted.encrypted,
      session_iv: encrypted.iv,
      session_tag: encrypted.tag,
      expires_at: session.expiresAt,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );
  if (error) throw new Error("Placedon connection could not be saved");
}

export async function loadPlacedonSession(
  userId: string,
  db: Db = createServerSupabase(),
): Promise<PlacedonSession | null> {
  const { data, error } = await db
    .from("user_placedon_sessions")
    .select(SESSION_COLUMNS)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Placedon connection could not be loaded");
  const row = data as SessionRow | null;
  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) {
    await deletePlacedonSession(userId, db);
    return null;
  }
  const token = decryptString(
    row.encrypted_session,
    row.session_iv,
    row.session_tag,
  );
  if (!token) throw new Error("Placedon connection could not be decrypted");
  return {
    token,
    actorId: row.actor_id,
    tenantId: row.tenant_id,
    email: row.account_email,
    expiresAt: row.expires_at,
  };
}

export async function deletePlacedonSession(
  userId: string,
  db: Db = createServerSupabase(),
) {
  const { error } = await db
    .from("user_placedon_sessions")
    .delete()
    .eq("user_id", userId);
  if (error) throw new Error("Placedon connection could not be removed");
}
