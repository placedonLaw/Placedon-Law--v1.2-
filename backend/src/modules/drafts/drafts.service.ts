import type { Db } from "../../lib/supabase";
import type { PaginationParams } from "../../lib/pagination";

const DRAFT_VERSION_SOURCES = ["generated", "assistant_edit", "user_accept"] as const;

export type DraftListItem = {
  id: string;
  project_id: string | null;
  org_id: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  version: {
    id: string;
    filename: string | null;
    source: (typeof DRAFT_VERSION_SOURCES)[number];
    version_number: number | null;
    created_at: string;
  };
};

export type DraftListResult =
  | { ok: true; data: { drafts: DraftListItem[]; hasMore: boolean } }
  | { ok: false; error: unknown };

/**
 * List the caller's saved generated/edited documents as drafts. Identity is
 * taken only from the authenticated route; filtering happens in Postgres
 * before offset/limit so another user's rows cannot consume this page.
 */
export async function listDrafts(
  db: Db,
  userId: string,
  pagination: PaginationParams,
): Promise<DraftListResult> {
  const { data, error } = await db
    .from("documents")
    .select(
      "id, project_id, org_id, status, created_at, updated_at, version:document_versions!documents_current_version_id_fkey!inner(id, filename, source, version_number, created_at, deleted_at)",
    )
    .eq("user_id", userId)
    .not("current_version_id", "is", null)
    .in("version.source", [...DRAFT_VERSION_SOURCES])
    .is("version.deleted_at", null)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: false })
    .range(pagination.offset, pagination.offset + pagination.limit);

  if (error) return { ok: false, error };
  const rows = (data ?? []) as unknown as (Omit<DraftListItem, "version"> & {
    version: DraftListItem["version"] | DraftListItem["version"][] | null;
  })[];
  const hasMore = rows.length > pagination.limit;
  const drafts = rows.slice(0, pagination.limit).flatMap((row) => {
    const version = Array.isArray(row.version) ? row.version[0] : row.version;
    if (!version || !DRAFT_VERSION_SOURCES.includes(version.source)) return [];
    return [{
      id: row.id,
      project_id: row.project_id,
      org_id: row.org_id,
      status: row.status,
      created_at: row.created_at,
      updated_at: row.updated_at,
      version: {
        id: version.id,
        filename: version.filename,
        source: version.source,
        version_number: version.version_number,
        created_at: version.created_at,
      },
    }];
  });
  return { ok: true, data: { drafts, hasMore } };
}
