import { describe, it, expect, vi, beforeEach } from "vitest";
import { handlePlacedonSessionCleanup } from "../modules/placedon/placedonSessionCleanup";
import type { DbJob } from "../lib/dbq/types";

const STUB_JOB: DbJob = {
  id: "job-1",
  kind: "placedon.cleanup_sessions",
  payload: {},
  status: "running",
  attempts: 1,
  max_attempts: 2,
  run_at: new Date().toISOString(),
  claimed_at: new Date().toISOString(),
  finished_at: null,
  last_error: null,
  dedupe_key: "placedon.cleanup_sessions",
  result: null,
  created_at: new Date().toISOString(),
};

describe("placedon.cleanup_sessions job handler", () => {
  let mockDb: { rpc: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    mockDb = { rpc: vi.fn() };
  });

  it("calls cleanup_expired_placedon_sessions RPC and returns deleted count", async () => {
    mockDb.rpc.mockResolvedValue({ data: 42, error: null });
    const result = await handlePlacedonSessionCleanup(mockDb as any, STUB_JOB);
    expect(mockDb.rpc).toHaveBeenCalledWith("cleanup_expired_placedon_sessions", { batch_size: 1000 });
    expect(result).toEqual({ deleted: 42 });
  });

  it("returns deleted: 0 when RPC returns null data", async () => {
    mockDb.rpc.mockResolvedValue({ data: null, error: null });
    const result = await handlePlacedonSessionCleanup(mockDb as any, STUB_JOB);
    expect(result).toEqual({ deleted: 0 });
  });

  it("throws on RPC error for retry", async () => {
    mockDb.rpc.mockResolvedValue({ data: null, error: { message: "db down" } });
    await expect(handlePlacedonSessionCleanup(mockDb as any, STUB_JOB)).rejects.toThrow(
      "[placedon.cleanup_sessions] db down",
    );
  });
});
