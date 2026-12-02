import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SCHEMA = readFileSync(
  resolve(__dirname, "../../schema.sql"),
  "utf-8",
);

const RLS_MIGRATION = readFileSync(
  resolve(__dirname, "../../migrations/20261203_01_placedon_rls_policies.sql"),
  "utf-8",
);

const CLEANUP_MIGRATION = readFileSync(
  resolve(__dirname, "../../migrations/20261203_02_placedon_session_cleanup.sql"),
  "utf-8",
);

describe("Placedon schema defense-in-depth", () => {
  it("user_placedon_sessions has RLS enabled in schema.sql", () => {
    expect(SCHEMA).toContain(
      "ALTER TABLE public.user_placedon_sessions ENABLE ROW LEVEL SECURITY",
    );
  });

  it("placedon_chat_turns has RLS enabled in schema.sql", () => {
    expect(SCHEMA).toContain(
      "ALTER TABLE public.placedon_chat_turns ENABLE ROW LEVEL SECURITY",
    );
  });

  it("user_placedon_sessions revokes anon and authenticated", () => {
    expect(SCHEMA).toContain(
      "REVOKE ALL ON public.user_placedon_sessions FROM anon, authenticated",
    );
  });

  it("placedon_chat_turns revokes anon and authenticated", () => {
    expect(SCHEMA).toContain(
      "REVOKE ALL ON public.placedon_chat_turns FROM anon, authenticated",
    );
  });

  it("RLS migration defines SELECT/INSERT/UPDATE/DELETE policies for sessions", () => {
    for (const op of ["select", "insert", "update", "delete"]) {
      expect(RLS_MIGRATION).toContain(`placedon_sessions_user_${op}`);
    }
  });

  it("RLS migration defines SELECT/INSERT/UPDATE/DELETE policies for chat turns", () => {
    for (const op of ["select", "insert", "update", "delete"]) {
      expect(RLS_MIGRATION).toContain(`placedon_turns_user_${op}`);
    }
  });

  it("all RLS policies scope to auth.uid()", () => {
    const policyLines = RLS_MIGRATION.split("\n").filter(
      (l) => l.includes("USING") || l.includes("WITH CHECK"),
    );
    expect(policyLines.length).toBeGreaterThan(0);
    for (const line of policyLines) {
      expect(line).toContain("auth.uid()");
    }
  });

  it("user_placedon_sessions has an index on expires_at for cleanup", () => {
    expect(SCHEMA).toContain("idx_user_placedon_sessions_expiry");
    expect(SCHEMA).toContain("expires_at");
  });

  it("cleanup function exists in migration", () => {
    expect(CLEANUP_MIGRATION).toContain("cleanup_expired_placedon_sessions");
  });

  it("cleanup function uses SKIP LOCKED for safe concurrency", () => {
    expect(CLEANUP_MIGRATION).toContain("SKIP LOCKED");
  });

  it("cleanup function is SECURITY DEFINER with explicit search_path", () => {
    expect(CLEANUP_MIGRATION).toContain("SECURITY DEFINER");
    expect(CLEANUP_MIGRATION).toContain("SET search_path = public");
  });

  it("user_placedon_sessions grants only to service_role", () => {
    const grants = SCHEMA.split("\n").filter(
      (l) =>
        l.includes("user_placedon_sessions") &&
        l.toUpperCase().includes("GRANT"),
    );
    for (const g of grants) {
      expect(g).toContain("service_role");
      expect(g).not.toMatch(/\b(anon|authenticated)\b/);
    }
  });

  it("placedon_chat_turns grants only to service_role", () => {
    const grants = SCHEMA.split("\n").filter(
      (l) =>
        l.includes("placedon_chat_turns") &&
        l.toUpperCase().includes("GRANT"),
    );
    for (const g of grants) {
      expect(g).toContain("service_role");
      expect(g).not.toMatch(/\b(anon|authenticated)\b/);
    }
  });
});
