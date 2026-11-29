import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PlacedonResearchMessage } from "./PlacedonResearchMessage";

describe("PlacedonResearchMessage", () => {
    it("keeps a processing failure separate from a legal answer", () => {
        render(<PlacedonResearchMessage research={{
            status: "FAILED",
            envelope: {
                status: "FAILED",
                text_blocks: [{ text: "This unsupported prose must not be shown.", citation_ids: [] }],
            },
        }} />);
        expect(screen.getByText("Research failed")).toBeInTheDocument();
        expect(screen.getByText("This is a processing status, not a finding about the law.")).toBeInTheDocument();
        expect(screen.queryByText("This unsupported prose must not be shown.")).not.toBeInTheDocument();
        expect(screen.queryByText("Check the cited text before relying on this research.")).not.toBeInTheDocument();
    });

    it("shows cited passage details on demand for an answered envelope", () => {
        render(<PlacedonResearchMessage research={{
            status: "ANSWERED",
            envelope: {
                status: "ANSWERED",
                text_blocks: [{ text: "The board meeting requires quorum.", citation_ids: ["c1"] }],
                citations: [{
                    id: "c1",
                    instrument: "Companies Act, 2013",
                    provision: "Section 174",
                    source: "India Code",
                    fetched_at: "2026-11-29T00:00:00Z",
                    quote: "One-third of its total strength or two directors, whichever is higher.",
                }],
            },
        }} />);

        expect(screen.getByText("The board meeting requires quorum.")).toBeVisible();
        const passage = screen.getByText("1 cited passage").closest("details");
        expect(passage).not.toHaveAttribute("open");
        fireEvent.click(screen.getByText("1 cited passage"));
        expect(passage).toHaveAttribute("open");
        expect(screen.getByText(/One-third of its total strength/)).toBeVisible();
    });

    it("offers a bounded status refresh for a queued run", () => {
        const onRefreshRun = vi.fn(async () => undefined);
        render(<PlacedonResearchMessage research={{ status: "QUEUED", run_id: "run-12345678" }} onRefreshRun={onRefreshRun} />);
        fireEvent.click(screen.getByRole("button", { name: "Refresh research status" }));
        expect(onRefreshRun).toHaveBeenCalledWith("run-12345678");
    });
});
