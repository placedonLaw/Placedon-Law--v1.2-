import { describe, it, expect, beforeEach } from "vitest";
import {
  configureServiceAuth,
  isServiceAuthConfigured,
  createServiceToken,
  verifyServiceToken,
  createServiceSession,
} from "../lib/serviceAuth";

const TEST_SECRET = "a]3kF!9zR@mP#2wQ$8vL^6nB&4xJ*0tY";
const TEST_TENANT = "tenant-001";

function makeEnv(secret = TEST_SECRET, tenant = TEST_TENANT) {
  return {
    PLACEDON_SERVICE_SECRET: secret,
    PLACEDON_DEFAULT_TENANT_ID: tenant,
  } as unknown as NodeJS.ProcessEnv;
}

describe("serviceAuth", () => {
  beforeEach(() => {
    configureServiceAuth({} as NodeJS.ProcessEnv);
  });

  describe("configureServiceAuth", () => {
    it("marks configured when both vars present", () => {
      configureServiceAuth(makeEnv());
      expect(isServiceAuthConfigured()).toBe(true);
    });

    it("stays unconfigured when secret missing", () => {
      configureServiceAuth({ PLACEDON_DEFAULT_TENANT_ID: TEST_TENANT } as unknown as NodeJS.ProcessEnv);
      expect(isServiceAuthConfigured()).toBe(false);
    });

    it("stays unconfigured when tenant missing", () => {
      configureServiceAuth({ PLACEDON_SERVICE_SECRET: TEST_SECRET } as unknown as NodeJS.ProcessEnv);
      expect(isServiceAuthConfigured()).toBe(false);
    });

    it("throws when secret too short", () => {
      expect(() => configureServiceAuth(makeEnv("short"))).toThrow("at least 32 characters");
    });
  });

  describe("createServiceToken / verifyServiceToken", () => {
    beforeEach(() => configureServiceAuth(makeEnv()));

    it("round-trips a valid token", () => {
      const token = createServiceToken("user-42");
      const claims = verifyServiceToken(token, TEST_SECRET);
      expect(claims).not.toBeNull();
      expect(claims!.actorId).toBe("user-42");
      expect(claims!.tenantId).toBe(TEST_TENANT);
      expect(claims!.exp).toBeGreaterThan(claims!.iat);
    });

    it("uses explicit tenant over default", () => {
      const token = createServiceToken("user-42", "tenant-999");
      const claims = verifyServiceToken(token, TEST_SECRET);
      expect(claims!.tenantId).toBe("tenant-999");
    });

    it("rejects expired token", () => {
      const token = createServiceToken("user-42", undefined, 0);
      const future = Math.floor(Date.now() / 1000) + 60;
      expect(verifyServiceToken(token, TEST_SECRET, future)).toBeNull();
    });

    it("rejects wrong secret", () => {
      const token = createServiceToken("user-42");
      expect(verifyServiceToken(token, "x".repeat(32))).toBeNull();
    });

    it("rejects tampered actorId", () => {
      const token = createServiceToken("user-42");
      const parts = token.split(".");
      parts[1] = "user-EVIL";
      expect(verifyServiceToken(parts.join("."), TEST_SECRET)).toBeNull();
    });

    it("rejects malformed tokens", () => {
      expect(verifyServiceToken("garbage", TEST_SECRET)).toBeNull();
      expect(verifyServiceToken("s1.a.b.c", TEST_SECRET)).toBeNull();
      expect(verifyServiceToken("s2.a.b.1.2.sig", TEST_SECRET)).toBeNull();
    });
  });

  describe("createServiceSession", () => {
    beforeEach(() => configureServiceAuth(makeEnv()));

    it("returns a valid EngineSession", () => {
      const session = createServiceSession("user-42");
      expect(session.actorId).toBe("user-42");
      expect(session.tenantId).toBe(TEST_TENANT);
      expect(session.token).toMatch(/^s1\./);
      const claims = verifyServiceToken(session.token, TEST_SECRET);
      expect(claims).not.toBeNull();
    });

    it("throws when not configured", () => {
      configureServiceAuth({} as NodeJS.ProcessEnv);
      expect(() => createServiceSession("user-42")).toThrow("not configured");
    });
  });
});
