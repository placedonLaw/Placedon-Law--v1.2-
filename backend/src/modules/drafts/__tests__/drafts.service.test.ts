import { describe, expect, it } from "vitest";
import type { Db } from "../../../lib/supabase";
import { scriptedDb } from "../../../__tests__/helpers/scriptedDb";
import { listDrafts } from "../drafts.service";

describe("listDrafts", () => {
  it("scopes the authenticated author before filtering and pagination", async () => {
    const row = {
      id: "draft-1",
      project_id: null,
      org_id: null,
      status: "ready",
      created_at: "2026-11-30T10:00:00Z",
      updated_at: "2026-11-30T10:00:00Z",
      version: [{
        id: "version-1",
        filename: "Board resolution.docx",
        source: "generated",
        version_number: 1,
        created_at: "2026-11-30T10:00:00Z",
        deleted_at: null,
      }],
    };
    const fake = scriptedDb([{ table: "documents", data: [row] }]);
    const result = await listDrafts(fake.db, "authenticated-user", { limit: 1, offset: 1 });

    expect(result).toEqual({
      ok: true,
      data: {
        drafts: [{
          id: "draft-1",
          project_id: null,
          org_id: null,
          status: "ready",
          created_at: row.created_at,
          updated_at: row.updated_at,
          version: {
            id: "version-1",
            filename: "Board resolution.docx",
            source: "generated",
            version_number: 1,
            created_at: row.created_at,
          },
        }],
        hasMore: false,
      },
    });
    expect(fake.calls[0]).toMatchObject({
      table: "documents",
      filters: [
        ["eq", "user_id", "authenticated-user"],
        ["not", "current_version_id", "is", null],
        ["in", "version.source", ["generated", "assistant_edit", "user_accept"]],
        ["is", "version.deleted_at", null],
        ["order", "updated_at", { ascending: false }],
        ["order", "id", { ascending: false }],
        ["range", 1, 2],
      ],
    });
    fake.done();
  });

  it("returns only one page and reports a next page", async () => {
    const rows = Array.from({ length: 3 }, (_, index) => ({
      id: `draft-${index}`,
      status: "ready",
      version: { id: `v-${index}`, source: "assistant_edit" },
    }));
    const fake = scriptedDb([{ table: "documents", data: rows }]);
    const result = await listDrafts(fake.db, "user", { limit: 2, offset: 0 });
    expect(result.ok && result.data.drafts).toHaveLength(2);
    expect(result.ok && result.data.hasMore).toBe(true);
    fake.done();
  });

  it("propagates database failures to the route boundary", async () => {
    const error = { message: "database unavailable" };
    const fake = scriptedDb([{ table: "documents", error }]);
    expect(await listDrafts(fake.db as Db, "user", { limit: 20, offset: 0 })).toEqual({ ok: false, error });
    fake.done();
  });
});
