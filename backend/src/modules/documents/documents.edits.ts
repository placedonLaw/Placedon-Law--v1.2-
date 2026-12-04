// Tracked-change (assistant edit) operations: accepting / rejecting an
// individual edit in the active DOCX.

import { randomUUID } from "node:crypto";
import { downloadFile, uploadFile, deleteFileBestEffort, versionStorageKey } from "../../lib/storage";
import { resolveTrackedChange } from "../../lib/docxTrackedChanges";
import { buildDownloadUrl } from "../../lib/downloadTokens";
import { contentSha256, loadActiveVersion } from "../../lib/documentVersions";
import { ensureDocAccess } from "../../lib/access";
import { can, DOCUMENT_EDIT_FORBIDDEN } from "../../lib/permissions";
import { safeError } from "../../lib/safeError";
import { logError } from "../../lib/log";
import { processDocumentTextInline } from "./documents.indexing";
import { downloadFilenameForVersion, type Db } from "./documents.shared";
// devLog comes from lib/chat/types (a leaf file — importing the whole chat
// barrel here just for a logger would be a heavy dependency edge).
import { devLog } from "../../lib/log";

// ---------------------------------------------------------------------------
// Accept / reject a tracked-change edit
// ---------------------------------------------------------------------------

type ResolveEditResult =
    | { ok: true; body: Record<string, unknown> }
    | { ok: false; detail: string; status?: number; error?: unknown };

// Each lost swap means exactly one competing review landed, so N reviews fired
// together need up to N attempts. Five covers a burst of clicks; the short,
// jittered pause keeps the losers from retrying in step with each other
// (the same shape as Kubernetes client-go's retry.DefaultRetry).
const RESOLVE_ATTEMPTS = 5;
const RETRY_PAUSE_MS = 15;
const VERSION_CONFLICT = {
    ok: false,
    status: 409,
    detail: "This document changed. Reopen the latest version and try again.",
} as const;

export async function resolveEdit(
    mode: "accept" | "reject",
    documentId: string,
    editId: string,
    userId: string,
    userEmail: string | undefined,
    db: Db,
): Promise<ResolveEditResult> {
    // Another card may have won the byte swap. Re-read the edit and bytes,
    // but only redo a change that still exists: a competing accept/reject
    // can remove it before its separate status write becomes visible.
    for (let attempt = 1; attempt <= RESOLVE_ATTEMPTS; attempt++) {
        const result = await resolveEditOnce(mode, documentId, editId, userId, userEmail, db);
        if (result !== "retry") return result;
        if (attempt < RESOLVE_ATTEMPTS) {
            await new Promise((resolve) =>
                setTimeout(resolve, RETRY_PAUSE_MS * attempt * (0.5 + Math.random())),
            );
        }
    }
    return VERSION_CONFLICT;
}

async function resolveEditOnce(
    mode: "accept" | "reject",
    documentId: string,
    editId: string,
    userId: string,
    userEmail: string | undefined,
    db: Db,
): Promise<ResolveEditResult | "retry"> {
    devLog(`[edit-resolution] incoming ${mode}`, {
        userId,
        documentId,
        editId,
    });

    const { data: edit, error: editErr } = await db
        .from("document_edits")
        .select("id, document_id, change_id, del_w_id, ins_w_id, status, resolved_by")
        .eq("id", editId)
        .eq("document_id", documentId)
        .single();
    devLog(`[edit-resolution] fetched edit row`, { edit, editErr });
    // Selecting the new audit column here is an intentional migration
    // preflight: fail before touching DOCX bytes if the schema is not ready.
    if (editErr) return { ok: false, detail: "Failed to load edit", error: editErr };
    if (!edit) {
        devLog(`[edit-resolution] edit not found, returning 404`);
        return { ok: false, detail: "Edit not found" };
    }
    // Idempotent: if the edit is already resolved, return the current doc
    // state so stale UI (e.g. an old chat reloaded in a new session) can
    // reconcile without throwing.
    if (edit.status !== "pending") {
        devLog(`[edit-resolution] edit already resolved`, {
            editId,
            status: edit.status,
        });
        const { data: doc } = await db
            .from("documents")
            .select("current_version_id, user_id, project_id, org_id, workflow_id")
            .eq("id", documentId)
            .single();
        if (!doc) {
            devLog(`[edit-resolution] doc not found for resolved edit`);
            return { ok: false, detail: "Document not found" };
        }
        const accessResolved = await ensureDocAccess(doc, userId, userEmail, db);
        if (!accessResolved.ok) {
            devLog(`[edit-resolution] doc access denied for resolved edit`);
            return { ok: false, detail: "Document not found" };
        }
        const activeForResolved = await loadActiveVersion(documentId, db);
        const payload = {
            ok: true,
            already_resolved: true,
            status: edit.status,
            resolved_by: edit.resolved_by ?? null,
            version_id: doc.current_version_id ?? null,
            download_url: activeForResolved
                ? buildDownloadUrl(
                      activeForResolved.storage_path,
                      downloadFilenameForVersion(
                          activeForResolved.filename,
                          activeForResolved.version_number,
                          activeForResolved.source === "assistant_edit",
                      ),
                  )
                : null,
            remaining_pending: 0,
        };
        devLog(`[edit-resolution] returning already-resolved payload`, payload);
        return { ok: true, body: payload };
    }

    const { data: doc, error: docErr } = await db
        .from("documents")
        .select("id, current_version_id, user_id, project_id, org_id, workflow_id")
        .eq("id", documentId)
        .single();
    devLog(`[edit-resolution] fetched doc`, { doc, docErr });
    if (!doc) return { ok: false, detail: "Document not found" };
    const access = await ensureDocAccess(doc, userId, userEmail, db);
    // Resolving an edit rewrites the version's bytes, so read access is not
    // enough. A stranger still gets 404; a Viewer who can open the document
    // is told why instead of being told it is missing.
    if (!access.ok) return { ok: false, detail: "Document not found" };
    if (!can(access.projectRole, "content.edit"))
        return { ok: false, status: 403, detail: DOCUMENT_EDIT_FORBIDDEN };

    const active = await loadActiveVersion(documentId, db);
    const latestPath = active?.storage_path ?? null;
    devLog(`[edit-resolution] resolved latestPath`, {
        latestPath,
        current_version_id: doc.current_version_id,
    });
    if (!active || !latestPath) return { ok: false, detail: "No file to edit" };

    const raw = await downloadFile(latestPath);
    devLog(`[edit-resolution] downloaded bytes`, {
        byteLength: raw?.byteLength ?? 0,
    });
    if (!raw) return { ok: false, detail: "Document bytes not available" };

    const wIds = [edit.del_w_id, edit.ins_w_id].filter(
        (v): v is string => typeof v === "string" && v.length > 0,
    );
    const { bytes: resolvedBytes, found } = await resolveTrackedChange(
        Buffer.from(raw),
        wIds,
        mode,
    );
    devLog(`[edit-resolution] resolveTrackedChange result`, {
        mode,
        change_id: edit.change_id,
        wIds,
        found,
        resolvedByteLength: resolvedBytes?.byteLength ?? 0,
    });
    if (!found) {
        // Another reviewer may have consumed this change with the opposite
        // decision. Without a durable resolution row, do not infer or write
        // the winner's status from this caller's requested action.
        return VERSION_CONFLICT;
    }

    // Upload immutable bytes first, then atomically append/activate a new
    // version and resolve the edit. A failed or stale CAS never rewrites an
    // existing version.
    const ab = resolvedBytes.buffer.slice(
        resolvedBytes.byteOffset,
        resolvedBytes.byteOffset + resolvedBytes.byteLength,
    ) as ArrayBuffer;
    const nextPath = versionStorageKey(userId, documentId, randomUUID(), active?.filename || "document.docx");
    await uploadFile(nextPath, ab, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    const nextStatus = mode === "accept" ? "accepted" : "rejected";
    const resolution = await db.rpc("resolve_document_edit", {
        p_document_id: documentId,
        p_edit_id: editId,
        p_version_id: active.id,
        p_expected_storage_path: latestPath,
        p_new_storage_path: nextPath,
        p_content_sha256: contentSha256(ab),
        p_size_bytes: ab.byteLength,
        p_resolved_by: userId,
        p_status: nextStatus,
    });
    let resolved = resolution.data as {
        outcome?: string;
        status?: string;
        resolved_by?: string | null;
        version_id?: string;
        version_number?: number;
        filename?: string;
        source?: string;
    } | null;
    if (resolution.error) {
        // A transport error can happen after the transaction committed. Read
        // both durable records before deciding whether the uploaded object is
        // orphaned or the action succeeded; never delete on an ambiguous read.
        const [editState, documentState, versionState] = await Promise.all([
            db.from("document_edits").select("status, resolved_by")
                .eq("id", editId).eq("document_id", documentId).maybeSingle(),
            db.from("documents").select("current_version_id")
                .eq("id", documentId).maybeSingle(),
            db.from("document_versions").select("id, storage_path, version_number, filename, source")
                .eq("document_id", documentId).eq("storage_path", nextPath)
                .is("deleted_at", null).maybeSingle(),
        ]);
        if (!editState.error && !documentState.error && !versionState.error && editState.data && documentState.data && versionState.data) {
            if (documentState.data.current_version_id === versionState.data.id &&
                versionState.data.storage_path === nextPath &&
                editState.data.status === nextStatus && editState.data.resolved_by === userId) {
                resolved = {
                    outcome: "resolved",
                    status: nextStatus,
                    resolved_by: userId,
                    version_id: versionState.data.id,
                    version_number: versionState.data.version_number,
                    filename: versionState.data.filename,
                    source: versionState.data.source,
                };
            }
        }
        if (resolved?.outcome !== "resolved") {
            // A read showing the old path cannot prove an in-flight database
            // transaction will not commit after this response. Retain the
            // uploaded object on every ambiguous transport outcome.
            return { ok: false, detail: "Review outcome could not be confirmed; reopen the latest document", error: resolution.error };
        }
    }

    if (resolved?.outcome === "version_conflict") {
        await deleteFileBestEffort(nextPath, "edit-resolution-conflict");
        return "retry";
    }
    if (resolved?.outcome === "document_not_found" || resolved?.outcome === "edit_not_found" || resolved?.outcome === "already_resolved") {
        await deleteFileBestEffort(nextPath, "edit-resolution-conflict");
        return resolved.outcome === "document_not_found" || resolved.outcome === "edit_not_found"
            ? { ok: false, detail: "Edit not found" }
            : VERSION_CONFLICT;
    }
    if (resolved?.outcome !== "resolved" || resolved.status !== nextStatus || resolved.resolved_by !== userId || !resolved.version_id) {
        return { ok: false, detail: "Review outcome could not be confirmed; reopen the latest document" };
    }
    await processDocumentTextInline(db, [resolved.version_id]).catch((err) => logError("document-text", safeError(err)));
    const { count: remainingPending } = await db
        .from("document_edits")
        .select("id", { count: "exact", head: true })
        .eq("document_id", documentId)
        .eq("status", "pending");
    devLog(`[edit-resolution] remaining pending count`, { remainingPending });

    const payload = {
        ok: true,
        status: nextStatus,
        resolved_by: userId,
        version_id: resolved.version_id,
        download_url: buildDownloadUrl(
            nextPath,
            downloadFilenameForVersion(
                resolved.filename ?? active?.filename,
                resolved.version_number ?? null,
                resolved.source === "assistant_edit",
            ),
        ),
        remaining_pending: remainingPending ?? 0,
    };
    devLog(`[edit-resolution] returning success payload`, payload);
    return { ok: true, body: payload };
}
