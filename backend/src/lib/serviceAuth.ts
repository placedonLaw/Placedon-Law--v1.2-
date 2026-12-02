import { createHmac, timingSafeEqual } from "node:crypto";
import type { EngineSession } from "./legalEnginePort";

const ALGORITHM = "sha256";
const TOKEN_VERSION = "s1";
const MAX_CLOCK_SKEW_S = 30;
const DEFAULT_TTL_S = 300;

type ServiceAuthConfig = {
  secret: string;
  defaultTenantId: string;
};

let _config: ServiceAuthConfig | null = null;

export function configureServiceAuth(env: NodeJS.ProcessEnv = process.env): void {
  const secret = env.PLACEDON_SERVICE_SECRET?.trim();
  const tenantId = env.PLACEDON_DEFAULT_TENANT_ID?.trim();
  if (!secret || !tenantId) {
    _config = null;
    return;
  }
  if (secret.length < 32) {
    throw new Error("PLACEDON_SERVICE_SECRET must be at least 32 characters");
  }
  _config = { secret, defaultTenantId: tenantId };
}

export function isServiceAuthConfigured(): boolean {
  return _config !== null;
}

function sign(payload: string, secret: string): string {
  return createHmac(ALGORITHM, secret).update(payload).digest("base64url");
}

function validateTokenField(value: string, name: string): void {
  if (!value || value.length > 128 || value.includes(".")) {
    throw new Error(`${name} must be 1-128 chars and must not contain '.'`);
  }
}

export function createServiceToken(
  actorId: string,
  tenantId?: string,
  ttlSeconds = DEFAULT_TTL_S,
): string {
  if (!_config) throw new Error("Service auth not configured");
  validateTokenField(actorId, "actorId");
  const tid = tenantId ?? _config.defaultTenantId;
  validateTokenField(tid, "tenantId");
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + ttlSeconds;
  const payload = `${TOKEN_VERSION}.${actorId}.${tid}.${iat}.${exp}`;
  const sig = sign(payload, _config.secret);
  return `${payload}.${sig}`;
}

export type VerifiedClaims = {
  actorId: string;
  tenantId: string;
  iat: number;
  exp: number;
};

export function verifyServiceToken(
  token: string,
  secret: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): VerifiedClaims | null {
  const parts = token.split(".");
  if (parts.length !== 6 || parts[0] !== TOKEN_VERSION) return null;
  const [, actorId, tenantId, iatStr, expStr, sig] = parts;
  const iat = parseInt(iatStr, 10);
  const exp = parseInt(expStr, 10);
  if (!Number.isFinite(iat) || !Number.isFinite(exp)) return null;
  if (nowSeconds > exp + MAX_CLOCK_SKEW_S) return null;
  if (nowSeconds < iat - MAX_CLOCK_SKEW_S) return null;
  const payload = `${TOKEN_VERSION}.${actorId}.${tenantId}.${iat}.${exp}`;
  const expected = sign(payload, secret);
  const sigBuf = Buffer.from(sig, "base64url");
  const expBuf = Buffer.from(expected, "base64url");
  if (sigBuf.length !== expBuf.length) return null;
  if (!timingSafeEqual(sigBuf, expBuf)) return null;
  return { actorId, tenantId, iat, exp };
}

export function createServiceSession(
  actorId: string,
  tenantId?: string,
): EngineSession {
  const token = createServiceToken(actorId, tenantId);
  const tid = tenantId ?? _config?.defaultTenantId ?? "";
  return { token, actorId, tenantId: tid };
}
