import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChatInput } from "./ChatInput";

vi.mock("@/app/lib/mikeApi", () => ({
    listWorkflows: vi.fn(async () => []),
    uploadProjectDocument: vi.fn(),
    uploadStandaloneDocument: vi.fn(),
}));
vi.mock("./AddDocButton", () => ({ AddDocButton: () => null }));
vi.mock("./UploadOverlay", () => ({ UploadOverlay: () => null }));
vi.mock("../shared/FileTypeIcon", () => ({ FileTypeIcon: () => null }));
vi.mock("../modals/AddDocumentsModal", () => ({
    AddDocumentsModal: () => null,
}));
vi.mock("./AssistantWorkflowModal", () => ({
    AssistantWorkflowModal: () => null,
}));

class ResizeObserverMock {
    observe() {}
    disconnect() {}
}

describe("ChatInput backend-managed model selection", () => {
    it("hides model controls and leaves model routing to the chat backend", async () => {
        vi.stubGlobal("ResizeObserver", ResizeObserverMock);
        const onSubmit = vi.fn();

        render(
            <ChatInput
                onSubmit={onSubmit}
                onCancel={vi.fn()}
                isLoading={false}
            />,
        );

        expect(screen.queryByText("Llama3 (Latest)")).not.toBeInTheDocument();
        expect(screen.queryByText("Reasoning")).not.toBeInTheDocument();

        fireEvent.change(screen.getByRole("combobox"), {
            target: { value: "Check this clause" },
        });
        fireEvent.click(screen.getByRole("button", { name: "Send message" }));

        await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
        expect(onSubmit).toHaveBeenCalledWith(
            expect.objectContaining({ role: "user", content: "Check this clause" }),
        );
        const submitted = onSubmit.mock.calls[0]?.[0];
        expect(submitted).not.toHaveProperty("model");
        expect(submitted).not.toHaveProperty("reasoning");
    });
});
