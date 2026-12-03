import { describe, expect, it } from "vitest";
import { compareLegalConversationMessages } from "./legalResearchMessageOrder";
import type { Message } from "@/app/components/shared/types";

const runMessage = (runId: string, role: Message["role"]): Message => ({
    id: `legal-run-${role === "user" ? "user" : "result"}-${runId}`,
    role,
    content: "",
    created_at: "2026-11-30T00:00:00.000Z",
});

describe("compareLegalConversationMessages", () => {
    it("uses ascending run UUIDs for equal timestamps and keeps each question before its result", () => {
        const earlierRun = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
        const laterRun = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
        const messages = [
            runMessage(laterRun, "assistant"),
            runMessage(earlierRun, "assistant"),
            runMessage(laterRun, "user"),
            runMessage(earlierRun, "user"),
        ];

        expect(messages.sort(compareLegalConversationMessages).map((message) => message.id)).toEqual([
            `legal-run-user-${earlierRun}`,
            `legal-run-result-${earlierRun}`,
            `legal-run-user-${laterRun}`,
            `legal-run-result-${laterRun}`,
        ]);
    });

    it("keeps native run ordering after timestamps while preserving stable legacy ties", () => {
        const legacy = { id: "legacy", role: "assistant", content: "old", created_at: "2026-11-30T00:00:00.000Z" } satisfies Message;
        const native = runMessage("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "user");

        expect(compareLegalConversationMessages(legacy, native)).toBe(0);
        expect(compareLegalConversationMessages(native, { ...native, created_at: "2026-11-30T00:00:01.000Z" })).toBeLessThan(0);
    });
});
