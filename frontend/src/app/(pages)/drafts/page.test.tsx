import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DraftsPage from "./page";
import { listDrafts } from "@/app/lib/mikeApi";

vi.mock("@/app/lib/mikeApi", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/app/lib/mikeApi")>()),
    API_BASE: "/api",
    listDrafts: vi.fn(),
}));

const draft = {
    id: "draft-1",
    project_id: null,
    org_id: null,
    status: "ready",
    created_at: "2026-11-30T10:00:00.000Z",
    updated_at: "2026-11-30T10:00:00.000Z",
    version: {
        id: "version-1",
        filename: "Board resolution.docx",
        source: "generated" as const,
        version_number: 1,
        created_at: "2026-11-30T10:00:00.000Z",
    },
};

describe("Drafts page", () => {
    beforeEach(() => vi.clearAllMocks());

    it("shows saved drafts and loads the next page", async () => {
        vi.mocked(listDrafts)
            .mockResolvedValueOnce({ drafts: [draft], hasMore: true })
            .mockResolvedValueOnce({ drafts: [{ ...draft, id: "draft-2" }], hasMore: false });
        const user = userEvent.setup();
        render(<DraftsPage />);

        expect(await screen.findByText("Board resolution.docx")).toBeInTheDocument();
        expect(screen.getByText(/a saved draft is not a legal approval/i)).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Load more drafts" }));

        await waitFor(() => expect(screen.getAllByText("Board resolution.docx")).toHaveLength(2));
        expect(listDrafts).toHaveBeenNthCalledWith(1, { limit: 25, offset: 0, signal: expect.any(AbortSignal) });
        expect(listDrafts).toHaveBeenNthCalledWith(2, { limit: 25, offset: 1 });
        expect(screen.getAllByRole("link", { name: /Board resolution\.docx/ })[0]).toHaveAttribute(
            "href",
            "/api/single-documents/draft-1/file?version_id=version-1",
        );
    });

    it("shows a retryable error instead of an empty-state lie", async () => {
        vi.mocked(listDrafts).mockRejectedValueOnce(new Error("offline"));
        render(<DraftsPage />);
        expect(await screen.findByRole("alert")).toHaveTextContent("Drafts could not be loaded. Try again.");
        expect(screen.queryByText("No saved drafts yet")).not.toBeInTheDocument();
    });
});
