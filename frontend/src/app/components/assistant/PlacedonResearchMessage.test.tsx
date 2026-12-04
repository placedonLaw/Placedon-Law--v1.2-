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
        expect(screen.getByText("Couldn’t complete")).toBeInTheDocument();
        expect(screen.getByText("This is a processing failure, not a finding about the law.")).toBeInTheDocument();
        expect(screen.queryByText("This unsupported prose must not be shown.")).not.toBeInTheDocument();
        expect(screen.queryByText("Check the cited text before relying on this research.")).not.toBeInTheDocument();
    });

    it("links inline citation numbers to one expandable answer trace", () => {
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
        expect(screen.getByRole("button", { name: "How this answer was built · 1 citation" })).toHaveAttribute("aria-expanded", "false");
        fireEvent.click(screen.getByRole("button", { name: "Open source 1: Companies Act, 2013, Section 174" }));
        expect(screen.getByText(/One-third of its total strength/)).toBeVisible();
        expect(screen.getByRole("region", { name: "Sources and checks" })).toBeVisible();
    });

    it("combines citation, checked-body, and unread-file provenance in one trace", () => {
        render(<PlacedonResearchMessage research={{
            status: "PARTIAL",
            envelope: {
                status: "PARTIAL",
                text_blocks: [{ text: "Some points are supported.", citation_ids: ["c1"] }],
                citations: [{ id: "c1", instrument: "Companies Act, 2013", provision: "Section 174", source: "India Code", fetched_at: "2026-11-29T00:00:00Z", quote: "A company shall not be competent to act." }],
                bodies: [{ name: "Companies Act, 2013", status: "SEARCHED_EMPTY", note: "No point on this issue was found." }],
                files: [{ name: "annexure.pdf", state: "FAILED", reason: "internal parser message" }],
            },
        }} />);
        fireEvent.click(screen.getByRole("button", { name: "How this answer was built · 1 citation" }));
        expect(screen.getByText("Sources checked")).toBeVisible();
        expect(screen.getByText(/Searched · no match/)).toBeVisible();
        expect(screen.getByText("Files not fully reviewed")).toBeVisible();
        expect(screen.getByText(/annexure.pdf.*failed/)).toBeVisible();
        expect(screen.queryByText("internal parser message")).not.toBeInTheDocument();
    });

    it("offers a bounded status refresh for a queued run", () => {
        const onRefreshRun = vi.fn(async () => undefined);
        render(<PlacedonResearchMessage research={{ status: "QUEUED", run_id: "run-12345678" }} onRefreshRun={onRefreshRun} />);
        expect(screen.getByRole("status")).toHaveTextContent("This request is still processing.");
        fireEvent.click(screen.getByRole("button", { name: "Check status" }));
        expect(onRefreshRun).toHaveBeenCalledWith("run-12345678");
    });

    it("offers same-request recovery when the outcome is unknown", async () => {
        const onRetryUnknownRequest = vi.fn(async () => undefined);
        render(<PlacedonResearchMessage research={{
            status: "OUTCOME_UNKNOWN",
            detail: "Placedon could not confirm whether this request was saved.",
            retry: {
                request_id: "request-123",
                chat_id: "chat-123",
                question: "What does section 173 say?",
                task: "held_law",
                source_ids: [],
                public_web_consent: false,
            },
        }} onRetryUnknownRequest={onRetryUnknownRequest} />);

        expect(screen.getByText("Status unknown")).toBeVisible();
        fireEvent.click(screen.getByRole("button", { name: "Check same request" }));
        expect(onRetryUnknownRequest).toHaveBeenCalledOnce();
    });

    it("shows saved workflow steps and labels claims as an unapproved lawyer draft", () => {
        render(<PlacedonResearchMessage research={{
            status: "NEEDS_LAWYER",
            trace: [
                { step: "authorize", status: "COMPLETED" },
                { step: "retrieve_held_law", status: "BLOCKED", reason: "NO_ELIGIBLE_SOURCE" },
            ],
            claims: [{
                text: "The clause needs further review.",
                citations: [{ passageId: "passage-1", quote: "A cited passage." }],
            }],
        }} />);

        expect(screen.getByText("Draft for lawyer review · not approved")).toBeVisible();
        expect(screen.getByText("The clause needs further review.")).toBeVisible();
        fireEvent.click(screen.getByRole("button", { name: "How this answer was built · 2 steps" }));
        expect(screen.getByText("Workflow steps")).toBeVisible();
        expect(screen.getByText("Retrieve Held Law")).toBeVisible();
        expect(screen.getByText("Blocked")).toBeVisible();
        expect(screen.getByText("No approved source was available")).toBeVisible();
    });

    it("shows attributed evidence when generation is blocked, without presenting it as an answer", () => {
        render(<PlacedonResearchMessage research={{
            status: "BLOCKED",
            detail: "Found 1 relevant legislative passage. Answer generation is unavailable until an approved Hyderabad model route is configured.",
            evidence: [{
                id: "IND_central_2114_s135",
                sourceId: "in.central_corporate_law",
                title: "The Companies Act, 2013",
                chapter: "XI",
                sectionNumber: "135",
                sectionTitle: "Corporate Social Responsibility",
                text: "A company shall constitute the Corporate Social Responsibility Committee.",
                sourceUrl: "https://www.indiacode.nic.in/handle/123456789/2114?view_type=browse",
                publisher: "Legislative Department, Ministry of Law and Justice (India Code)",
                sourceVersion: "open-india-law-central-corporate-2026.08.1",
                actStatus: "in_force",
                year: 2013,
            }],
        }} />);

        expect(screen.getByText("Evidence found · answer not generated")).toBeVisible();
        expect(screen.getByText("Retrieved legislation · 1 passage")).toBeVisible();
        expect(screen.getByText("Evidence only · no AI answer generated")).toBeVisible();
        expect(screen.getByText(/Found 1 relevant legislative passage/)).toBeVisible();
        expect(screen.getByText(/A company shall constitute/)).toBeVisible();
        expect(screen.getByRole("link", { name: "Open official source" })).toHaveAttribute("href", "https://www.indiacode.nic.in/handle/123456789/2114?view_type=browse");
        expect(screen.getByRole("button", { name: /Sources and processing · 1 passage/ })).toBeVisible();
    });

    it("opens the recorded research trail when a run is blocked", () => {
        render(<PlacedonResearchMessage research={{
            status: "BLOCKED",
            trace: [
                { step: "task_classification", status: "COMPLETED" },
                { step: "retrieve_held_law", status: "COMPLETED" },
                { step: "model_generation", status: "NOT_RUN", reason: "MODEL_ROUTE_NOT_APPROVED" },
            ],
        }} />);

        expect(screen.getByRole("region", { name: "Sources and checks" })).toBeVisible();
        expect(screen.getByText("Task Classification")).toBeVisible();
        expect(screen.getByText("Retrieve Held Law")).toBeVisible();
        expect(screen.getByText("No approved model route is configured")).toBeVisible();
    });

    it("keeps large research results compact while preserving access to every passage", () => {
        const passages = Array.from({ length: 5 }, (_, index) => ({
            id: `passage-${index + 1}`,
            sourceId: "in.central_corporate_law",
            title: "The Companies Act, 2013",
            chapter: "XI",
            sectionNumber: String(130 + index),
            sectionTitle: `Section ${130 + index}`,
            text: `Passage ${index + 1}`,
            sourceUrl: "https://www.indiacode.nic.in/handle/123456789/2114?view_type=browse",
            publisher: "India Code",
            sourceVersion: "open-india-law-central-corporate-2026.08.1",
            actStatus: "in_force",
            year: 2013,
        }));
        render(<PlacedonResearchMessage research={{ status: "BLOCKED", evidence: passages }} />);

        expect(screen.getByText("Retrieved legislation · 5 passages")).toBeVisible();
        expect(screen.getByText("Passage 1")).toBeVisible();
        expect(screen.getByText("Passage 3")).toBeVisible();
        expect(screen.queryByText("Passage 4")).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Show all 5 passages" }));
        expect(screen.getByText("Passage 4")).toBeVisible();
        expect(screen.getByText("Passage 5")).toBeVisible();
    });
});
