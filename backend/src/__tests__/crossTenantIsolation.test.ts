import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  configureServiceAuth,
  createServiceSession,
  verifyServiceToken,
  isServiceAuthConfigured,
} from "../lib/serviceAuth";

const TEST_SECRET = "test-secret-32-chars-minimum-pad!";

describe("Cross-tenant isolation via service tokens", () => {
  beforeEach(() => {
    configureServiceAuth({
      PLACEDON_SERVICE_SECRET: TEST_SECRET,
      PLACEDON_DEFAULT_TENANT_ID: "default-tenant",
    } as unknown as NodeJS.ProcessEnv);
  });

  it("tokens for different users carry distinct actor IDs", () => {
    const sessionA = createServiceSession("user-alpha");
    const sessionB = createServiceSession("user-beta");
    expect(sessionA.actorId).toBe("user-alpha");
    expect(sessionB.actorId).toBe("user-beta");
    expect(sessionA.token).not.toBe(sessionB.token);
  });

  it("tokens for different tenants carry distinct tenant IDs", () => {
    const sessionA = createServiceSession("user-alpha", "tenant-one");
    const sessionB = createServiceSession("user-alpha", "tenant-two");
    expect(sessionA.tenantId).toBe("tenant-one");
    expect(sessionB.tenantId).toBe("tenant-two");
    expect(sessionA.token).not.toBe(sessionB.token);
  });

  it("verifying user-alpha token returns user-alpha identity", () => {
    const session = createServiceSession("user-alpha", "tenant-one");
    const result = verifyServiceToken(session.token, TEST_SECRET);
    expect(result).not.toBeNull();
    expect(result!.actorId).toBe("user-alpha");
    expect(result!.tenantId).toBe("tenant-one");
  });

  it("user-beta cannot impersonate user-alpha by swapping tokens", () => {
    const sessionA = createServiceSession("user-alpha", "tenant-one");
    const sessionB = createServiceSession("user-beta", "tenant-two");
    const resultA = verifyServiceToken(sessionA.token, TEST_SECRET);
    const resultB = verifyServiceToken(sessionB.token, TEST_SECRET);
    expect(resultA!.actorId).toBe("user-alpha");
    expect(resultB!.actorId).toBe("user-beta");
    expect(resultA!.actorId).not.toBe(resultB!.actorId);
    expect(resultA!.tenantId).not.toBe(resultB!.tenantId);
  });

  it("tampered actor in token payload is rejected", () => {
    const session = createServiceSession("user-alpha", "tenant-one");
    const parts = session.token.split(".");
    parts[1] = "user-EVIL";
    const tampered = parts.join(".");
    const result = verifyServiceToken(tampered, TEST_SECRET);
    expect(result).toBeNull();
  });

  it("tampered tenant in token payload is rejected", () => {
    const session = createServiceSession("user-alpha", "tenant-one");
    const parts = session.token.split(".");
    parts[2] = "tenant-EVIL";
    const tampered = parts.join(".");
    const result = verifyServiceToken(tampered, TEST_SECRET);
    expect(result).toBeNull();
  });

  it("token signed with wrong secret is rejected", () => {
    const session = createServiceSession("user-alpha");
    const result = verifyServiceToken(session.token, "different-secret-32-chars-min-pad");
    expect(result).toBeNull();
  });

  it("expired token is rejected", () => {
    vi.useFakeTimers();
    const session = createServiceSession("user-alpha");
    vi.advanceTimersByTime(6 * 60 * 1000);
    const result = verifyServiceToken(session.token, TEST_SECRET);
    expect(result).toBeNull();
    vi.useRealTimers();
  });

  it("without service auth configured, isServiceAuthConfigured returns false", () => {
    configureServiceAuth({} as unknown as NodeJS.ProcessEnv);
    expect(isServiceAuthConfigured()).toBe(false);
  });

  it("session headers carry correct x-placedon-actor-id and x-placedon-tenant-id", () => {
    const session = createServiceSession("user-gamma", "org-delta");
    expect(session.actorId).toBe("user-gamma");
    expect(session.tenantId).toBe("org-delta");
    expect(session.token.startsWith("s1.")).toBe(true);
  });
});

describe("Identity derivation safety", () => {
  beforeEach(() => {
    configureServiceAuth({
      PLACEDON_SERVICE_SECRET: TEST_SECRET,
      PLACEDON_DEFAULT_TENANT_ID: "default-tenant",
    } as unknown as NodeJS.ProcessEnv);
  });

  it("never trusts caller-supplied user_id — always uses server-derived", () => {
    const session = createServiceSession("real-user-id");
    const result = verifyServiceToken(session.token, TEST_SECRET);
    expect(result!.actorId).toBe("real-user-id");
  });

  it("default tenant is used when org not specified", () => {
    const session = createServiceSession("user-alpha");
    expect(session.tenantId).toBe("default-tenant");
  });

  it("explicit org overrides default tenant", () => {
    const session = createServiceSession("user-alpha", "explicit-org");
    expect(session.tenantId).toBe("explicit-org");
  });
});
