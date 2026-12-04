import type { Db } from "../../lib/supabase";
import { chunkArray } from "../../lib/arrays";
import { mapWithConcurrency } from "../../lib/concurrency";
import { createDocumentAccessChecker } from "../../lib/access";
import { attachActiveVersionPaths, attachLatestVersionNumbers } from "../../lib/documentVersions";
import { failure, internalFailure, ok, type ServiceResult } from "../../lib/serviceResult";
import { canManageDocument } from "./documents.access";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A polling batch discloses only readable, active documents, just like detail. */
export async function getDocumentStatuses(db: Db, args: {
    documentIds: unknown; userId: string; userEmail?: string;
}): Promise<ServiceResult<Record<string, unknown>[]>> {
    if (!Array.isArray(args.documentIds) || args.documentIds.length > 100
        || args.documentIds.some(id => typeof id !== "string" || !UUID.test(id))) {
        return failure("validation", "Supply at most 100 document IDs.");
    }
    const check = createDocumentAccessChecker(args.userId, args.userEmail, db);
    const result: Record<string, unknown>[] = [];
    try {
        for (const ids of chunkArray([...new Set(args.documentIds as string[])], 50)) {
            const { data, error } = await db.from("documents").select("*").in("id", ids).is("archived_at", null);
            if (error) return internalFailure(error);
            type Row = Parameters<typeof check>[0] & { id: string; current_version_id?: string | null };
            const rows = (data ?? []) as Row[];
            const verdicts = await mapWithConcurrency(rows, 5, check);
            const visible = rows.flatMap((doc, i) => {
                const access = verdicts[i];
                if (!access.ok) return [];
                const editable = canManageDocument(access, doc);
                return [{ ...doc, can_edit: editable, can_delete: editable }];
            });
            await attachLatestVersionNumbers(db, visible);
            await attachActiveVersionPaths(db, visible);
            const currentVersionIds = [...new Set(visible.flatMap((doc) =>
                typeof doc.current_version_id === "string" ? [doc.current_version_id] : [],
            ))];
            const versions = currentVersionIds.length
                ? await db.from("document_versions")
                    .select("id, document_id, text_revision, textless_page_count, storage_path, file_type")
                    .in("id", currentVersionIds)
                    .is("deleted_at", null)
                : { data: [], error: null };
            if (versions.error) return internalFailure(versions.error);
            const visibleDocumentIds = new Set(visible.map((doc) => doc.id));
            const versionById = new Map((versions.data ?? [])
                .filter((version) => visibleDocumentIds.has(version.document_id))
                .map((version) => [version.id, version]));
            const versionIds = [...versionById.keys()];
            const extracted = versionIds.length
                ? await db.from("document_version_texts")
                    .select("version_id, source_revision, extractor_version, status")
                    .in("version_id", versionIds)
                : { data: [], error: null };
            if (extracted.error) return internalFailure(extracted.error);
            const textByVersionId = new Map((extracted.data ?? []).map((text) => [text.version_id, text]));
            result.push(...visible.map((doc) => {
                const candidateVersion = typeof doc.current_version_id === "string"
                    ? versionById.get(doc.current_version_id)
                    : undefined;
                const version = candidateVersion?.document_id === doc.id ? candidateVersion : undefined;
                const text = version ? textByVersionId.get(version.id) : undefined;
                const extractionCurrent = !!version && !!text &&
                    text.source_revision === version.text_revision && text.extractor_version === 1;
                const extractionStatus = extractionCurrent ? text.status : "pending";
                const extractionReady = extractionStatus === "ready";
                return {
                    ...doc,
                    processing: {
                        upload: version?.storage_path ? "complete" : "pending",
                        extraction: extractionStatus,
                        indexing: extractionReady ? "ready" : extractionStatus === "failed" ? "blocked" : "pending",
                        review_ready: extractionReady &&
                            (version?.file_type !== "pdf" || version.textless_page_count === 0),
                    },
                };
            }));
        }
        return ok(result);
    } catch (error) { return internalFailure(error); }
}
