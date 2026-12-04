import type { Message } from "@/app/components/shared/types";

/** Stable chronological order for native legal turns across cursor pages. */
export function compareLegalConversationMessages(a: Message, b: Message): number {
    const byTime = (a.created_at ?? "").localeCompare(b.created_at ?? "");
    if (byTime) return byTime;

    // The API pages by created_at DESC, then UUID DESC. Reverse that tie-break
    // for the chronological transcript so equal-time runs stay deterministic.
    const runId = (message: Message) => message.id?.match(/^legal-run-(?:user|result)-([0-9a-f-]{36})$/i)?.[1] ?? null;
    const aRunId = runId(a);
    const bRunId = runId(b);
    if (aRunId && bRunId && aRunId !== bRunId) return aRunId.localeCompare(bRunId);
    if (aRunId && aRunId === bRunId && a.role !== b.role) return a.role === "user" ? -1 : 1;
    return 0;
}
