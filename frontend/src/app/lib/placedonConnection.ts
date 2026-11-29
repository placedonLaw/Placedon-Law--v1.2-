import { authenticatedFetch } from "@/app/lib/authEvents";

export type PlacedonGatewayStatus = {
  configured: boolean;
  mode: "user_session" | "not_configured";
  detail?: string;
};

export type PlacedonConnection =
  | { connected: false }
  | { connected: true; email: string; expiresAt: string };

export type PlacedonDisconnectResult = {
  disconnected: true;
  upstreamRevoked: boolean;
  detail?: string;
};

export type PlacedonSource = {
  id: string;
  label: string;
  tier: "HELD" | "LICENSED" | "OFFICIAL_LIVE" | "PUBLIC";
  status: string;
  reason: string;
  switchable: boolean;
  icon: "case" | "legislation" | "web";
};

export type LegalResearchSources = {
  /** False until Ask posts to the native research-run route. */
  researchReady: false;
  sources: PlacedonSource[];
};

export type PlacedonChatTurn = {
  id: string;
  chat_id: string;
  user_id: string;
  request_id: string;
  placedon_conversation_id: string | null;
  placedon_message_id: string | null;
  placedon_run_id: string | null;
  status: string;
  created_at: string;
  updated_at: string;
};

export type PlacedonConversationMessage = {
  message_id?: string;
  role?: string;
  text?: string;
  envelope?: Record<string, unknown> | null;
  metadata?: Record<string, unknown> | null;
  run_id?: string | null;
};

export type PlacedonConversation = {
  conversation?: Record<string, unknown>;
  messages?: PlacedonConversationMessage[];
};

async function requestJson<T>(path: string, init?: RequestInit, basePath = "/api/placedon"): Promise<T> {
  const response = await authenticatedFetch(`${basePath}${path}`, {
    cache: "no-store",
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const detail =
      body && typeof body === "object" && "detail" in body &&
      typeof body.detail === "string"
        ? body.detail
        : "Placedon connection could not be completed. Try again.";
    throw new Error(detail);
  }
  return body as T;
}

export async function getPlacedonGatewayStatus() {
  return requestJson<PlacedonGatewayStatus>("/status");
}

export async function getPlacedonConnection() {
  return requestJson<PlacedonConnection>("/connection");
}

export async function connectPlacedon(email: string, password: string) {
  return requestJson<PlacedonConnection>("/connect", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export async function disconnectPlacedon() {
  return requestJson<PlacedonDisconnectResult>("/connection", {
    method: "DELETE",
  });
}

export async function getPlacedonSources() {
  return requestJson<{ configured: boolean; sources: PlacedonSource[] }>("/sources");
}

type NativeLegalSource = {
  id: string;
  name: string;
  tier: PlacedonSource["tier"];
  availability: "AVAILABLE" | "NOT_CONNECTED" | "LICENSE_REQUIRED" | "TEMPORARILY_UNAVAILABLE";
  rights: {
    commercialUse: "ALLOWED" | "PERMISSION_REQUIRED" | "PROHIBITED" | "UNKNOWN";
    aiProcessing: "ALLOWED" | "PERMISSION_REQUIRED" | "PROHIBITED" | "UNKNOWN";
    display: "ALLOWED" | "PERMISSION_REQUIRED" | "PROHIBITED" | "UNKNOWN";
  };
};

export async function getLegalResearchSources(): Promise<LegalResearchSources> {
  const response = await requestJson<{
    research_ready: boolean;
    sources: NativeLegalSource[];
  }>("/sources", undefined, "/api/legal-research");

  return {
    // Ask still submits through the legacy connector. A catalog response must
    // never enable that path, even if a server accidentally reports ready.
    researchReady: false,
    sources: response.sources.map((source) => {
      const rights = [source.rights.commercialUse, source.rights.aiProcessing, source.rights.display];
      const availability = source.availability === "AVAILABLE"
        ? "Available"
        : source.availability === "LICENSE_REQUIRED"
          ? "Licence required"
          : source.availability === "TEMPORARILY_UNAVAILABLE"
            ? "Temporarily unavailable"
            : "Not connected";
      const status = rights.includes("PROHIBITED")
        ? "Not permitted"
        : rights.includes("PERMISSION_REQUIRED")
          ? "Permission required"
          : rights.includes("UNKNOWN")
            ? source.availability === "AVAILABLE"
              ? "Rights unconfirmed"
              : `${availability} · rights unconfirmed`
            : availability;
      return {
        id: source.id,
        label: source.name,
        tier: source.tier,
        status,
        reason: status,
        switchable: false,
        icon: source.id.includes("court") ? "case" as const
          : source.tier === "PUBLIC" ? "web" as const : "legislation" as const,
      };
    }),
  };
}

export async function sendPlacedonQuestion(input: {
  chatId: string;
  text: string;
  requestId: string;
  conversationId?: string;
  asOf?: string;
  sources?: string[];
}) {
  return requestJson<{
    turn: PlacedonChatTurn;
    result?: Record<string, unknown>;
    replay?: boolean;
    detail?: string;
  }>("/conversation/send", {
    method: "POST",
    body: JSON.stringify({
      chat_id: input.chatId,
      text: input.text,
      request_id: input.requestId,
      ...(input.conversationId ? { conversation_id: input.conversationId } : {}),
      ...(input.asOf ? { as_of: input.asOf } : {}),
      ...(input.sources ? { sources: input.sources } : {}),
    }),
  });
}

export async function getPlacedonChatTurns(chatId: string) {
  return requestJson<{ turns: PlacedonChatTurn[] }>(`/chats/${encodeURIComponent(chatId)}/turns`);
}

export async function getPlacedonConversation(conversationId: string) {
  return requestJson<PlacedonConversation>(`/conversation/${encodeURIComponent(conversationId)}`);
}

export async function getPlacedonRun(runId: string) {
  return requestJson<Record<string, unknown>>(`/runs/${encodeURIComponent(runId)}`);
}
