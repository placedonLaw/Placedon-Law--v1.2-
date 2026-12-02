import { z } from "zod";
import { deletePlacedonSession, loadPlacedonSession, savePlacedonSession, reservePlacedonTurn, updatePlacedonTurn, type PlacedonSession } from "./placedon.store";
import { createServiceSession, isServiceAuthConfigured } from "../../lib/serviceAuth";

export { reservePlacedonTurn, updatePlacedonTurn, loadPlacedonSession };
export type { PlacedonSession } from "./placedon.store";
export { createLegalEngine } from "./placedon.engine";
export { createServiceSession, isServiceAuthConfigured, configureServiceAuth } from "../../lib/serviceAuth";
export { handlePlacedonSessionCleanup } from "./placedonSessionCleanup";

const MAX_RESPONSE_BYTES = 256 * 1024;
const MAX_RESEARCH_RESPONSE_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 5_000;
const CONVERSATION_TIMEOUT_MS = 60_000;

const termsSchema = z.object({
  url: z
    .string()
    .max(2_048)
    .url()
    .refine((value) => {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    })
    .nullable()
    .optional(),
  read: z.string().max(80).nullable().optional(),
  clauses: z.record(z.string(), z.string().max(80)).optional(),
});

const sourceSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(240),
  tier: z.enum(["HELD", "LICENSED", "PUBLIC"]),
  status: z.string().min(1).max(80),
  reason: z.string().max(2_000),
  switchable: z.boolean(),
  terms: termsSchema.optional(),
});

const sourcesResponseSchema = z.object({
  picker: z.array(sourceSchema).max(200),
});

export type PlacedonSource = z.infer<typeof sourceSchema>;

export type PlacedonIntegrationStatus = {
  configured: boolean;
  mode: "user_session" | "not_configured";
  detail?: string;
};

export type PlacedonSourcesResult =
  | { configured: false; sources: [] }
  | { configured: true; sources: PlacedonSource[] };

export type PlacedonConversationRequest = {
  text: string;
  requestId: string;
  conversationId?: string;
  asOf?: string;
  sources?: string[];
};

type PlacedonConfig = {
  baseUrl: URL;
};

class PlacedonUnavailableError extends Error {
  constructor() {
    super("Placedon upstream unavailable");
    this.name = "PlacedonUnavailableError";
  }
}

function integrationConfig(
  env: NodeJS.ProcessEnv = process.env,
): PlacedonConfig | null {
  const rawUrl = env.PLACEDON_API_URL?.trim();
  if (!rawUrl) return null;

  let baseUrl: URL;
  try {
    baseUrl = new URL(rawUrl);
  } catch {
    return null;
  }

  // Compose services cannot reach a host-run gateway through loopback: from
  // inside the backend container, localhost is the container itself. Permit
  // Docker Desktop's host alias only for local development/test; production
  // still requires HTTPS regardless of the configured hostname.
  const localDevelopmentHost = ["localhost", "127.0.0.1", "[::1]", "host.docker.internal"].includes(baseUrl.hostname);
  if (
    (baseUrl.protocol !== "https:" && !(baseUrl.protocol === "http:" && localDevelopmentHost && env.NODE_ENV !== "production")) ||
    baseUrl.username ||
    baseUrl.password ||
    baseUrl.search ||
    baseUrl.hash
  ) {
    return null;
  }

  if (!baseUrl.pathname.endsWith("/")) baseUrl.pathname += "/";
  return { baseUrl };
}

export function placedonIntegrationStatus(
  env: NodeJS.ProcessEnv = process.env,
): PlacedonIntegrationStatus {
  if (!integrationConfig(env)) {
    return {
      configured: false,
      mode: "not_configured",
      detail: "Placedon API URL is not configured for this workspace.",
    };
  }
  return { configured: true, mode: "user_session" };
}

export type PlacedonConnectionStatus =
  | { connected: false }
  | { connected: true; email: string; expiresAt: string };

export async function placedonConnectionStatus(
  userId: string,
): Promise<PlacedonConnectionStatus> {
  const session = await loadPlacedonSession(userId);
  return session
    ? { connected: true, email: session.email, expiresAt: session.expiresAt }
    : { connected: false };
}

async function upstreamJson(
  response: Response,
  maxBytes = MAX_RESPONSE_BYTES,
): Promise<Record<string, unknown>> {
  if (!response.ok) throw new PlacedonUnavailableError();
  const body = await readBoundedBody(response, maxBytes);
  const parsed: unknown = JSON.parse(body);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new PlacedonUnavailableError();
  }
  return parsed as Record<string, unknown>;
}

export async function connectPlacedonUser(
  userId: string,
  email: string,
  password: string,
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetch = fetch,
): Promise<PlacedonConnectionStatus> {
  const config = integrationConfig(env);
  if (!config) throw new PlacedonUnavailableError();
  let token: string | undefined;
  try {
    const loginResponse = await fetcher(new URL("v2/auth/login", config.baseUrl), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    });
    const login = await upstreamJson(loginResponse);
    const loginToken = login.token;
    if (login.status !== "ok" || typeof loginToken !== "string" || !/^[A-Za-z0-9_-]{40,100}$/.test(loginToken)) {
      throw new PlacedonUnavailableError();
    }
    // Retain the short-lived token only in memory so invalid identity/session
    // metadata can still trigger best-effort revocation below.
    token = loginToken;
    const expiresAt = login.expires_at;
    if (
      typeof login.actor_id !== "string" ||
      typeof login.tenant_id !== "string" ||
      typeof expiresAt !== "string" ||
      !z.string().datetime({ offset: true }).safeParse(expiresAt).success ||
      !Number.isFinite(Date.parse(expiresAt)) ||
      Date.parse(expiresAt) <= Date.now()
    ) throw new PlacedonUnavailableError();

    const meResponse = await fetcher(new URL("v2/auth/me", config.baseUrl), {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    });
    const me = await upstreamJson(meResponse);
    if (me.actor_id !== login.actor_id || me.tenant_id !== login.tenant_id || typeof me.email !== "string") {
      throw new PlacedonUnavailableError();
    }
    const session: PlacedonSession = {
      token: loginToken,
      actorId: login.actor_id,
      tenantId: login.tenant_id,
      email: me.email,
      expiresAt,
    };
    await savePlacedonSession(userId, session);
    return { connected: true, email: session.email, expiresAt: session.expiresAt };
  } catch {
    // Never retain a session we could not verify and persist. The user's
    // password is never written to Mike's database or returned to the browser.
    if (token) await revokePlacedonSession(config, token, fetcher).catch(() => undefined);
    throw new PlacedonUnavailableError();
  }
}

async function revokePlacedonSession(config: PlacedonConfig, token: string, fetcher: typeof fetch): Promise<boolean> {
  const response = await fetcher(new URL("v2/auth/logout", config.baseUrl), {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw new PlacedonUnavailableError();
  const result = await upstreamJson(response);
  return result.status === "ok" && result.revoked === true;
}

export async function disconnectPlacedonUser(
  userId: string,
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetch = fetch,
): Promise<{ disconnected: true; upstreamRevoked: boolean }> {
  const session = await loadPlacedonSession(userId);
  if (!session) return { disconnected: true, upstreamRevoked: true };
  const config = integrationConfig(env);
  let upstreamRevoked = false;
  if (config) {
    try {
      upstreamRevoked = await revokePlacedonSession(config, session.token, fetcher);
    } catch {
      // Local removal is the user's immediate control; the remote session has
      // a bounded expiry if Placedon cannot confirm revocation.
    }
  }
  await deletePlacedonSession(userId);
  return { disconnected: true, upstreamRevoked };
}

async function readBoundedBody(
  response: Response,
  maxBytes = MAX_RESPONSE_BYTES,
): Promise<string> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new PlacedonUnavailableError();
  }
  if (!response.body) throw new PlacedonUnavailableError();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new PlacedonUnavailableError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function resolveAuthHeaders(userId: string): Promise<Record<string, string> | null> {
  if (isServiceAuthConfigured()) {
    const svc = createServiceSession(userId);
    return {
      authorization: `Bearer ${svc.token}`,
      "x-placedon-actor-id": svc.actorId,
      "x-placedon-tenant-id": svc.tenantId,
    };
  }
  const session = await loadPlacedonSession(userId);
  if (!session) return null;
  return { authorization: `Bearer ${session.token}` };
}

export async function listPlacedonSources(
  userId: string,
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetch = fetch,
  requestId?: string,
): Promise<PlacedonSourcesResult> {
  const config = integrationConfig(env);
  if (!config) return { configured: false, sources: [] };

  try {
    const auth = await resolveAuthHeaders(userId);
    if (!auth) return { configured: false, sources: [] };
    const response = await fetcher(new URL("v2/sources/list", config.baseUrl), {
      method: "POST",
      headers: {
        ...auth,
        "content-type": "application/json",
        accept: "application/json",
        ...(requestId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
          ? { "x-request-id": requestId }
          : {}),
      },
      body: "{}",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    });
    if (!response.ok) throw new PlacedonUnavailableError();

    const body = await readBoundedBody(response);
    const parsed = sourcesResponseSchema.safeParse(JSON.parse(body));
    if (!parsed.success) throw new PlacedonUnavailableError();
    return { configured: true, sources: parsed.data.picker };
  } catch {
    // Do not expose gateway details, credentials, or provider errors to the browser.
    throw new PlacedonUnavailableError();
  }
}

export async function sendPlacedonConversation(
  userId: string,
  input: PlacedonConversationRequest,
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetch = fetch,
  requestId?: string,
): Promise<Record<string, unknown>> {
  const config = integrationConfig(env);
  if (!config) throw new PlacedonUnavailableError();
  const auth = await resolveAuthHeaders(userId);
  if (!auth) throw new PlacedonUnavailableError();
  try {
    const response = await fetcher(new URL("v2/conversation/send", config.baseUrl), {
      method: "POST",
      headers: {
        ...auth,
        "content-type": "application/json",
        accept: "application/json",
        ...(requestId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
          ? { "x-request-id": requestId }
          : {}),
      },
      body: JSON.stringify({
        text: input.text,
        request_id: input.requestId,
        ...(input.conversationId ? { conversation_id: input.conversationId } : {}),
        ...(input.asOf ? { as_of: input.asOf } : {}),
        ...(input.sources ? { sources: input.sources } : {}),
      }),
      signal: AbortSignal.timeout(CONVERSATION_TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    });
    return await upstreamJson(response, MAX_RESEARCH_RESPONSE_BYTES);
  } catch {
    // The legal envelope is returned unchanged when present. Network and
    // gateway failures remain transport failures and never become a legal result.
    throw new PlacedonUnavailableError();
  }
}

async function readPlacedonResource(
  userId: string,
  path: string,
  env: NodeJS.ProcessEnv,
  fetcher: typeof fetch,
  requestId?: string,
) {
  const config = integrationConfig(env);
  if (!config) throw new PlacedonUnavailableError();
  const auth = await resolveAuthHeaders(userId);
  if (!auth) throw new PlacedonUnavailableError();
  try {
    const response = await fetcher(new URL(path, config.baseUrl), {
      method: "GET",
      headers: {
        ...auth,
        accept: "application/json",
        ...(requestId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
          ? { "x-request-id": requestId }
          : {}),
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    });
    return await upstreamJson(response, MAX_RESEARCH_RESPONSE_BYTES);
  } catch {
    throw new PlacedonUnavailableError();
  }
}

export function getPlacedonConversation(
  userId: string,
  conversationId: string,
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetch = fetch,
  requestId?: string,
) {
  return readPlacedonResource(
    userId,
    `v2/conversation/${encodeURIComponent(conversationId)}`,
    env,
    fetcher,
    requestId,
  );
}

export function getPlacedonRun(
  userId: string,
  runId: string,
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetch = fetch,
  requestId?: string,
) {
  return readPlacedonResource(
    userId,
    `v2/runs/${encodeURIComponent(runId)}`,
    env,
    fetcher,
    requestId,
  );
}
