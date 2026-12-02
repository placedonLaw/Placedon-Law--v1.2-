import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const SCHEMA = readFileSync(resolve(__dirname, "../../schema.sql"), "utf-8");

const STORE_PATH = resolve(
  __dirname,
  "../modules/placedon/placedon.store.ts",
);
const STORE = existsSync(STORE_PATH)
  ? readFileSync(STORE_PATH, "utf-8")
  : "";

const AUDIT_PATH = resolve(__dirname, "../lib/audit.ts");
const AUDIT = existsSync(AUDIT_PATH)
  ? readFileSync(AUDIT_PATH, "utf-8")
  : "";

describe("G3: Query lifecycle invariants", () => {
  it("placedon_chat_turns has idempotency constraint on (user_id, chat_id, request_id)", () => {
    expect(SCHEMA).toContain("UNIQUE (user_id, chat_id, request_id)");
  });

  it("placedon_chat_turns has unique index on (user_id, placedon_run_id)", () => {
    expect(SCHEMA).toContain("idx_placedon_chat_turns_user_run");
  });

  it("placedon_chat_turns has per-chat-created index for history queries", () => {
    expect(SCHEMA).toContain("idx_placedon_chat_turns_chat_created");
  });

  it("placedon_chat_turns has per-user-updated index for recent activity", () => {
    expect(SCHEMA).toContain("idx_placedon_chat_turns_user_updated");
  });

  it("request_id has length bounds (8-128)", () => {
    expect(SCHEMA).toContain(
      "length(request_id) BETWEEN 8 AND 128",
    );
  });

  it("status is constrained to known values", () => {
    for (const s of [
      "SENDING",
      "OUTCOME_UNKNOWN",
      "ANSWERED",
      "PARTIAL",
      "NEEDS_LAWYER",
      "ABSTAINED",
      "FAILED",
      "CANCELLED",
    ]) {
      expect(SCHEMA).toContain(`'${s}'`);
    }
  });

  it("store handles duplicate request_id via 23505 (unique violation)", () => {
    expect(STORE).toContain("23505");
    expect(STORE).toContain("created: false");
  });

  it("store scopes all queries by user_id", () => {
    const fnLines = STORE.split("\n").filter(
      (l) => l.includes(".eq(") && l.includes("user_id"),
    );
    expect(fnLines.length).toBeGreaterThanOrEqual(5);
  });

  it("store limits list queries", () => {
    expect(STORE).toContain(".limit(200)");
  });

  it("audit system has durable chat_turn enqueue", () => {
    expect(AUDIT).toContain("enqueueChatTurnAudit");
    expect(AUDIT).toContain("audit.chat_turn");
  });
});
