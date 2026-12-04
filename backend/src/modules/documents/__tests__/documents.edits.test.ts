import { afterEach, describe, expect, it, vi } from "vitest";
import { scriptedDb } from "../../../__tests__/helpers/scriptedDb";

const storage = vi.hoisted(() => ({
  downloadFile: vi.fn(),
  uploadFile: vi.fn(),
  deleteFile: vi.fn(),
  deleteFileBestEffort: vi.fn(),
  versionStorageKey: vi.fn((_user: string, _doc: string, slug: string) => `new/${slug}.docx`),
  assertStorageConfigured: vi.fn(),
}));
const dbq = vi.hoisted(() => ({
  enqueueStorageCleanup: vi.fn(),
  requestDocumentCleanupDelivery: vi.fn(),
}));
const docx = vi.hoisted(() => ({ resolveTrackedChange: vi.fn() }));
const access = vi.hoisted(() => ({ ensureDocAccess: vi.fn() }));

vi.mock("../../../lib/storage", () => ({
  ...storage,
  extractedTextKey: (id: string) => `extracted-text/${id}.txt`,
}));
vi.mock("../../../lib/dbq/enqueue", () => dbq);
vi.mock("../../../lib/docxTrackedChanges", () => docx);
vi.mock("../../../lib/access", () => access);
vi.mock("../../../lib/permissions", () => ({ can: () => true }));
vi.mock("../../../lib/downloadTokens", () => ({
  buildDownloadUrl: () => "https://example.test/download",
}));
vi.mock("../../../lib/documentVersions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadActiveVersion: vi.fn(async () => ({
    id: "v1",
    storage_path: "docs/v1.docx",
    filename: "Clause.docx",
    version_number: 2,
    source: "assistant_edit",
  })),
}));

import { loadActiveVersion } from "../../../lib/documentVersions";
import { resolveEdit } from "../documents.edits";

const PENDING_EDIT = {
  id: "edit-1",
  document_id: "doc-1",
  change_id: "c1",
  del_w_id: "w-del",
  ins_w_id: "w-ins",
  status: "pending",
};
const DOC = {
  id: "doc-1",
  current_version_id: "v1",
  user_id: "user-1",
  project_id: null,
  org_id: null,
  workflow_id: null,
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

function arrange() {
  docx.resolveTrackedChange.mockReset();
  storage.versionStorageKey.mockReset().mockImplementation((_user, _doc, slug) => `new/${slug}.docx`);
  storage.downloadFile.mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
  storage.uploadFile.mockResolvedValue(undefined);
  storage.deleteFile.mockResolvedValue(undefined);
  dbq.requestDocumentCleanupDelivery.mockResolvedValue(0);
  docx.resolveTrackedChange.mockResolvedValue({
    bytes: new Uint8Array([9, 9, 9]),
    found: true,
  });
  access.ensureDocAccess.mockResolvedValue({ ok: true, projectRole: "owner" });
}

const run = (db: Parameters<typeof resolveEdit>[5]) =>
  resolveEdit("accept", "doc-1", "edit-1", "user-1", "u@example.test", db);

describe("resolving a tracked edit", () => {
  it("publishes a new immutable version and resolves the edit atomically", async () => {
    arrange();
    const fake = scriptedDb([
      { table: "document_edits", data: PENDING_EDIT },
      { table: "documents", data: DOC },
      { rpc: "resolve_document_edit", data: { outcome: "resolved", status: "accepted", resolved_by: "user-1", version_id: "v2", version_number: 3, filename: "Clause.docx", source: "user_accept" } },
      { table: "document_edits", data: [] },
    ]);
    storage.uploadFile.mockImplementation(async (key) => {
      expect(key).not.toBe("docs/v1.docx");
      expect(fake.calls.filter(call => call.table === "resolve_document_edit")).toHaveLength(0);
    });
    expect(await run(fake.db)).toMatchObject({
      ok: true,
      body: { status: "accepted", resolved_by: "user-1", version_id: "v2" },
    });
    const resolution = fake.calls.find(call => call.table === "resolve_document_edit");
    expect(resolution?.args).toMatchObject({
      p_document_id: "doc-1",
      p_edit_id: "edit-1",
      p_version_id: "v1",
      p_expected_storage_path: "docs/v1.docx",
      p_new_storage_path: storage.uploadFile.mock.calls[0][0],
      p_content_sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      p_size_bytes: 3,
      p_resolved_by: "user-1",
      p_status: "accepted",
    });
    fake.done();
  });

  it("fails before changing document bytes when the resolver audit migration is missing", async () => {
    arrange();
    const schemaError = { message: "column resolved_by does not exist" };
    const fake = scriptedDb([{ table: "document_edits", error: schemaError }]);

    expect(await run(fake.db)).toMatchObject({ ok: false, error: schemaError });
    expect(storage.downloadFile).not.toHaveBeenCalled();
    expect(storage.uploadFile).not.toHaveBeenCalled();
    fake.done();
  });

  it("retains uploaded bytes when an RPC error leaves commit state uncertain", async () => {
    arrange();
    const statusError = { message: "database connection interrupted" };
    const fake = scriptedDb([
      { table: "document_edits", data: PENDING_EDIT },
      { table: "documents", data: DOC },
      { rpc: "resolve_document_edit", error: statusError },
      { table: "document_edits", data: PENDING_EDIT },
      { table: "documents", data: { current_version_id: "v1" } },
      { table: "document_versions", data: { id: "v1", storage_path: "docs/v1.docx" } },
    ]);

    expect(await run(fake.db)).toMatchObject({ ok: false, error: statusError });
    expect(storage.uploadFile).toHaveBeenCalledOnce();
    expect(storage.deleteFileBestEffort).not.toHaveBeenCalled();
    fake.done();
  });

  it("reconciles an unknown RPC outcome from both durable records", async () => {
    arrange();
    storage.versionStorageKey.mockReturnValue("new/review.docx");
    const fake = scriptedDb([
      { table: "document_edits", data: PENDING_EDIT },
      { table: "documents", data: DOC },
      { rpc: "resolve_document_edit", error: { message: "connection lost after commit" } },
      { table: "document_edits", data: { status: "accepted", resolved_by: "user-1" } },
      { table: "documents", data: { current_version_id: "v2" } },
      { table: "document_versions", data: { id: "v2", storage_path: "new/review.docx", version_number: 3, filename: "Clause.docx", source: "user_accept" } },
      { table: "document_edits", data: [] },
    ]);

    expect(await run(fake.db)).toMatchObject({ ok: true, body: { status: "accepted", resolved_by: "user-1" } });
    expect(storage.deleteFileBestEffort).not.toHaveBeenCalled();
    fake.done();
  });

  it("returns a conflict rather than guessing when a tracked change is missing", async () => {
    arrange();
    docx.resolveTrackedChange.mockResolvedValue({
      bytes: new Uint8Array([1, 2, 3]),
      found: false,
    });
    const fake = scriptedDb([
      { table: "document_edits", data: PENDING_EDIT },
      { table: "documents", data: DOC },
    ]);

    expect(await run(fake.db)).toMatchObject({
      ok: false,
      status: 409,
      detail: "This document changed. Reopen the latest version and try again.",
    });
    expect(fake.calls.some(call => call.table === "document_edits" && call.op === "update")).toBe(false);
    expect(storage.uploadFile).not.toHaveBeenCalled();
    fake.done();
  });

  it("redoes the resolution on the newer bytes when a concurrent review wins the swap", async () => {
    arrange();
    vi.mocked(loadActiveVersion)
      .mockResolvedValueOnce({ id: "v1", storage_path: "docs/v1.docx", filename: "Clause.docx", version_number: 2, source: "assistant_edit" } as never)
      .mockResolvedValueOnce({ id: "v1", storage_path: "docs/v1-other.docx", filename: "Clause.docx", version_number: 2, source: "assistant_edit" } as never);
    storage.downloadFile.mockImplementation(async (key: string) =>
      new Uint8Array(key === "docs/v1-other.docx" ? [7, 7] : [1, 2, 3]).buffer);
    const fake = scriptedDb([
      { table: "document_edits", data: PENDING_EDIT },
      { table: "documents", data: DOC },
      // Another document edit wins the version compare-and-swap.
      { rpc: "resolve_document_edit", data: { outcome: "version_conflict" } },
      { table: "document_edits", data: PENDING_EDIT },
      { table: "documents", data: DOC },
      { rpc: "resolve_document_edit", data: { outcome: "resolved", status: "accepted", resolved_by: "user-1", version_id: "v2", version_number: 3, filename: "Clause.docx", source: "user_accept" } },
      { table: "document_edits", data: [] },
    ]);
    expect((await run(fake.db)).ok).toBe(true);
    expect(storage.downloadFile.mock.calls.map(([key]) => key)).toEqual(["docs/v1.docx", "docs/v1-other.docx"]);
    expect([...docx.resolveTrackedChange.mock.calls[1][0]]).toEqual([7, 7]);
    const writes = fake.calls.filter(call => call.table === "resolve_document_edit");
    expect(writes[1]?.args).toMatchObject({
      p_expected_storage_path: "docs/v1-other.docx",
      p_new_storage_path: storage.uploadFile.mock.calls[1][0],
    });
    expect(storage.deleteFileBestEffort.mock.calls).toEqual([[storage.uploadFile.mock.calls[0][0], "edit-resolution-conflict"]]);
    fake.done();
  });

  it.each(["accept", "reject"] as const)("returns the recorded winner's status after a competing %s consumed the edit", async (mode) => {
    arrange();
    vi.mocked(loadActiveVersion)
      .mockResolvedValueOnce({ id: "v1", storage_path: "docs/v1.docx" } as never)
      .mockResolvedValueOnce({ id: "v1", storage_path: "docs/winner.docx" } as never);
    docx.resolveTrackedChange
      .mockResolvedValueOnce({ bytes: new Uint8Array([9]), found: true })
      .mockResolvedValueOnce({ bytes: new Uint8Array([1]), found: false });
    const fake = scriptedDb([
      { table: "document_edits", data: PENDING_EDIT },
      { table: "documents", data: DOC },
      { rpc: "resolve_document_edit", data: { outcome: "version_conflict" } },
      // The winner's atomic transaction records the opposite result.
      { table: "document_edits", data: { ...PENDING_EDIT, status: "rejected", resolved_by: "reviewer-2" } },
      { table: "documents", data: DOC },
    ]);
    expect(await resolveEdit(mode, "doc-1", "edit-1", "user-1", undefined, fake.db))
      .toMatchObject({ ok: true, body: { already_resolved: true, status: "rejected", resolved_by: "reviewer-2" } });
    expect(storage.downloadFile.mock.calls.map(([key]) => key)).toEqual(["docs/v1.docx"]);
    expect(storage.uploadFile).toHaveBeenCalledOnce();
    expect(storage.deleteFileBestEffort).toHaveBeenCalledWith(storage.uploadFile.mock.calls[0][0], "edit-resolution-conflict");
    fake.done();
  });

  it("returns the winner's recorded decision when the retry sees it resolved", async () => {
    arrange();
    const fake = scriptedDb([
      { table: "document_edits", data: PENDING_EDIT },
      { table: "documents", data: DOC },
      { rpc: "resolve_document_edit", data: { outcome: "version_conflict" } },
      { table: "document_edits", data: { ...PENDING_EDIT, status: "rejected", resolved_by: "reviewer-2" } },
      { table: "documents", data: DOC },
    ]);
    expect(await run(fake.db)).toMatchObject({ ok: true, body: { already_resolved: true, status: "rejected", resolved_by: "reviewer-2" } });
    expect(docx.resolveTrackedChange).toHaveBeenCalledOnce();
    fake.done();
  });

  it("answers 409 when every attempt loses the swap", async () => {
    arrange();
    // Another writer changed storage_path while each attempt's bytes uploaded.
    const lostAttempt = [
      { table: "document_edits", data: PENDING_EDIT },
      { table: "documents", data: DOC },
      { rpc: "resolve_document_edit", data: { outcome: "version_conflict" } },
    ] as const;
    const fake = scriptedDb(Array.from({ length: 5 }, () => lostAttempt).flat());
    expect(await run(fake.db)).toEqual({ ok: false, status: 409, detail: "This document changed. Reopen the latest version and try again." });
    expect(storage.uploadFile).toHaveBeenCalledTimes(5);
    expect(storage.deleteFileBestEffort.mock.calls).toEqual(storage.uploadFile.mock.calls.map(([key]) => [key, "edit-resolution-conflict"]));
    fake.done();
  });

  it("returns an error when the transaction outcome cannot be confirmed", async () => {
    arrange();
    const rpcError = { message: "database connection interrupted" };
    const fake = scriptedDb([
      { table: "document_edits", data: PENDING_EDIT },
      { table: "documents", data: DOC },
      { rpc: "resolve_document_edit", error: rpcError },
      { table: "document_edits", error: { message: "edit state unavailable" } },
      { table: "documents", error: { message: "document state unavailable" } },
      { table: "document_versions", error: { message: "version state unavailable" } },
    ]);
    expect(await run(fake.db)).toMatchObject({ ok: false, error: rpcError });
    expect(storage.uploadFile.mock.calls[0][0]).not.toBe("docs/v1.docx");
    expect(storage.deleteFileBestEffort).not.toHaveBeenCalled();
    fake.done();
  });

  it("keeps the prior immutable version when jobs are disabled", async () => {
    arrange(); vi.stubEnv("DB_JOBS_ENABLED", "false");
    const fake = scriptedDb([
      { table: "document_edits", data: PENDING_EDIT },
      { table: "documents", data: DOC },
      { rpc: "resolve_document_edit", data: { outcome: "resolved", status: "accepted", resolved_by: "user-1", version_id: "v2", version_number: 3, filename: "Clause.docx", source: "user_accept" } },
      { table: "db_jobs", data: [] },
      { table: "document_edits", data: [] },
    ]);
    expect((await run(fake.db)).ok).toBe(true);
    expect(storage.deleteFile).not.toHaveBeenCalled();
    expect(storage.deleteFileBestEffort).not.toHaveBeenCalled();
    fake.done();
  });
});
