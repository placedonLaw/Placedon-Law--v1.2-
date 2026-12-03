"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ChevronRight, FileText, Loader2, RefreshCw } from "lucide-react";
import { PageHeader } from "@/app/components/shared/PageHeader";
import { PAGE_HEADER_TITLE_CLASS } from "@/app/components/shared/pageHeaderStyles";
import { API_BASE, listDrafts, type DraftListItem } from "@/app/lib/mikeApi";
import { userFacingApiError } from "@/app/lib/userFacingError";

const PAGE_SIZE = 25;

function formattedDate(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? "Date unavailable"
        : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

export default function DraftsPage() {
    const [drafts, setDrafts] = useState<DraftListItem[]>([]);
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const loadFirstPage = useCallback(async (signal?: AbortSignal) => {
        setLoading(true);
        setError(null);
        try {
            const page = await listDrafts({ limit: PAGE_SIZE, offset: 0, signal });
            if (signal?.aborted) return;
            setDrafts(page.drafts);
            setHasMore(page.hasMore);
        } catch (cause) {
            if (signal?.aborted) return;
            setError(userFacingApiError(cause, "Drafts could not be loaded. Try again."));
        } finally {
            if (!signal?.aborted) setLoading(false);
        }
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        void loadFirstPage(controller.signal);
        return () => controller.abort();
    }, [loadFirstPage]);

    const loadMore = async () => {
        if (loadingMore || !hasMore) return;
        setLoadingMore(true);
        setError(null);
        try {
            const page = await listDrafts({ limit: PAGE_SIZE, offset: drafts.length });
            setDrafts((current) => [...current, ...page.drafts]);
            setHasMore(page.hasMore);
        } catch (cause) {
            setError(userFacingApiError(cause, "More drafts could not be loaded. Try again."));
        } finally {
            setLoadingMore(false);
        }
    };

    return (
        <div className="flex h-full min-h-0 flex-col">
            <PageHeader>
                <h1 className={`${PAGE_HEADER_TITLE_CLASS} text-gray-900`}>Drafts</h1>
            </PageHeader>
            <div className="mx-auto w-full max-w-5xl flex-1 overflow-y-auto px-4 pb-10 md:px-6">
                <p className="mb-5 text-sm text-gray-500">Saved documents you generated or edited. A saved draft is not a legal approval.</p>

                {error && (
                    <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-app-surface px-4 py-3 text-sm text-red-800">
                        <span className="flex items-center gap-2"><AlertCircle aria-hidden="true" className="size-4 shrink-0" />{error}</span>
                        <button type="button" onClick={() => void loadFirstPage()} className="inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 font-medium hover:bg-app-surface-hover">
                            <RefreshCw aria-hidden="true" className="size-4" /> Retry
                        </button>
                    </div>
                )}

                {loading ? (
                    <div role="status" className="flex items-center gap-2 py-12 text-sm text-gray-500"><Loader2 aria-hidden="true" className="size-4 animate-spin" />Loading drafts…</div>
                ) : error ? (
                    <p className="rounded-xl border border-gray-200 bg-app-surface px-4 py-5 text-sm text-gray-600">Your saved drafts could not be checked, so this list may be incomplete.</p>
                ) : drafts.length === 0 ? (
                    <div className="rounded-2xl border border-gray-200 bg-app-surface px-6 py-12 text-center">
                        <FileText aria-hidden="true" className="mx-auto mb-3 size-8 text-gray-400" />
                        <h2 className="font-serif text-xl text-gray-900">No saved drafts yet</h2>
                        <p className="mt-2 text-sm text-gray-500">Documents created or edited in Placedon will appear here.</p>
                    </div>
                ) : (
                    <ul aria-label="Saved drafts" className="divide-y divide-gray-200 overflow-hidden rounded-2xl border border-gray-200 bg-app-surface">
                        {drafts.map((draft) => (
                            <li key={draft.id}>
                                <a href={`${API_BASE}/single-documents/${encodeURIComponent(draft.id)}/file?version_id=${encodeURIComponent(draft.version.id)}`} className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-app-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40">
                                    <FileText aria-hidden="true" className="size-5 shrink-0 text-gray-500" />
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-medium text-gray-900">{draft.version.filename || "Untitled draft"}</span>
                                        <span className="mt-1 block text-xs text-gray-500">Saved {formattedDate(draft.updated_at)} · Version {draft.version.version_number ?? "—"}</span>
                                    </span>
                                    <span className="hidden text-xs text-gray-500 sm:inline">Needs your review</span>
                                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-gray-400" />
                                </a>
                            </li>
                        ))}
                    </ul>
                )}

                {!loading && hasMore && (
                    <div className="flex justify-center py-5">
                        <button type="button" onClick={() => void loadMore()} disabled={loadingMore} className="inline-flex h-9 items-center gap-2 rounded-full border border-gray-300 bg-app-surface px-4 text-sm font-medium text-gray-800 transition-colors hover:bg-app-surface-hover disabled:opacity-60">
                            {loadingMore && <Loader2 aria-hidden="true" className="size-4 animate-spin" />}
                            Load more drafts
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}
