import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLegalResearchRun, getLegalResearchRun, getLegalResearchRuns, getLegalResearchSources, legalResearchSourceLabel, resetResearchSelection, resolveLegalTaskForSubmission } from "./legalResearch";

describe("legalResearchSourceLabel", () => {
    it("keeps known source names stable and preserves unknown source IDs", () => {
        expect([
            legalResearchSourceLabel("in.central_corporate_law"),
            legalResearchSourceLabel("in.supreme_court"),
            legalResearchSourceLabel("in.high_courts"),
            legalResearchSourceLabel("in.public_web"),
            legalResearchSourceLabel("in.custom_source"),
        ]).toEqual([
            "Indian corporate & commercial legislation",
            "Supreme Court judgments",
            "High Court judgments",
            "Public web",
            "in.custom_source",
        ]);
    });
});

describe("resetResearchSelection", () => {
    const sources = [
        { id: "in.held_law", label: "Held law", tier: "HELD" as const, status: "Available", reason: "Available", switchable: true, icon: "legislation" as const },
        { id: "in.public_web", label: "Public web", tier: "PUBLIC" as const, status: "Available", reason: "Available", switchable: true, icon: "web" as const },
    ];

    it("clears public-web consent and selection after each question, preserving legal sources", () => {
        expect(resetResearchSelection("question", ["in.held_law", "in.public_web"], sources)).toEqual({
            allowPublicWeb: false,
            selectedSourceIds: ["in.held_law"],
        });
    });

    it("clears consent and every source selection when the conversation changes", () => {
        expect(resetResearchSelection("chat", ["in.held_law", "in.public_web"], sources)).toEqual({
            allowPublicWeb: false,
            selectedSourceIds: [],
        });
    });
});

describe("resolveLegalTaskForSubmission", () => {
    it("routes an explicitly selected public source through public research even from Ask", () => {
        expect(resolveLegalTaskForSubmission({ selectedTask: null, publicWebSelected: true, mode: "ask" }))
            .toBe("public_research");
    });

    it("preserves the selected legal task and enables the research task for deep research", () => {
        expect(resolveLegalTaskForSubmission({ selectedTask: "held_law", publicWebSelected: true, mode: "ask" }))
            .toBe("held_law");
        expect(resolveLegalTaskForSubmission({ selectedTask: null, publicWebSelected: false, mode: "deep_research" }))
            .toBe("public_research");
    });

    it("leaves ordinary Ask task classification to the backend", () => {
        expect(resolveLegalTaskForSubmission({ selectedTask: null, publicWebSelected: false, mode: "ask" }))
            .toBeNull();
    });
});

describe("createLegalResearchRun", () => {
    beforeEach(() => vi.unstubAllGlobals());

    it("sends the selected task through the authenticated native route", async () => {
        const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
            run: { id: "run-1", status: "BLOCKED" }, replay: false, detail: "No source is connected.",
        }), { status: 201, headers: { "Content-Type": "application/json" } }));
        vi.stubGlobal("fetch", fetch);

        await createLegalResearchRun({
            chatId: "chat-1",
            requestId: "request-1",
            question: "What is the filing deadline?",
            task: "held_law",
            sources: ["in.central_corporate_law"],
            publicWebConsent: false,
        });

        expect(fetch).toHaveBeenCalledWith("/api/legal-research/runs", expect.objectContaining({
            method: "POST",
            credentials: "include",
            body: JSON.stringify({
                chat_id: "chat-1",
                request_id: "request-1",
                question: "What is the filing deadline?",
                task: "held_law",
                source_ids: ["in.central_corporate_law"],
                public_web_consent: false,
            }),
        }));
    });

    it("omits an unselected task and empty source selection from the request", async () => {
        const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
            run: { id: "run-2", status: "BLOCKED" }, replay: false, detail: "No source is connected.",
        }), { status: 201, headers: { "Content-Type": "application/json" } }));
        vi.stubGlobal("fetch", fetch);

        await createLegalResearchRun({
            chatId: "chat-1",
            requestId: "request-2",
            question: "What is the filing deadline?",
            task: null,
            sources: [],
            publicWebConsent: false,
        });

        expect(JSON.parse(fetch.mock.calls[0]?.[1]?.body as string)).toEqual({
            chat_id: "chat-1",
            request_id: "request-2",
            question: "What is the filing deadline?",
            public_web_consent: false,
        });
    });
});

describe("getLegalResearchSources", () => {
    beforeEach(() => vi.unstubAllGlobals());

    it("allows native request recording while accurately reporting that research is not ready", async () => {
        const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
            research_ready: false,
            sources: [
                {
                    id: "in.central_corporate_law",
                    name: "Indian central corporate legislation · Open India Law",
                    tier: "HELD",
                    availability: "AVAILABLE",
                    rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED" },
                },
                {
                    id: "in.companies_act_2013",
                    name: "Companies Act, 2013",
                    tier: "HELD",
                    availability: "NOT_CONNECTED",
                    rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN" },
                },
                {
                    id: "in.high_courts",
                    name: "High Court judgments",
                    officialPortalUrl: "https://example.invalid/override",
                    tier: "OFFICIAL_LIVE",
                    availability: "AVAILABLE",
                    rights: { commercialUse: "ALLOWED", aiProcessing: "PERMISSION_REQUIRED", display: "ALLOWED" },
                },
                {
                    id: "in.public_web",
                    name: "Public web",
                    tier: "PUBLIC",
                    availability: "AVAILABLE",
                    rights: { commercialUse: "ALLOWED", aiProcessing: "PERMISSION_REQUIRED", display: "ALLOWED" },
                },
                {
                    id: "licensed.pending_source",
                    name: "Licensed source pending approval",
                    tier: "LICENSED",
                    availability: "LICENSE_REQUIRED",
                    rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN" },
                },
                {
                    id: "in.temporary_source",
                    name: "Temporary source outage",
                    tier: "HELD",
                    availability: "TEMPORARILY_UNAVAILABLE",
                    rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED" },
                },
                {
                    id: "in.available_unknown_source",
                    name: "Available source with unconfirmed rights",
                    tier: "HELD",
                    availability: "AVAILABLE",
                    rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN" },
                },
                {
                    id: "in.disconnected_unknown_source",
                    name: "Disconnected source with unconfirmed rights",
                    tier: "HELD",
                    availability: "NOT_CONNECTED",
                    rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN" },
                },
                {
                    id: "in.supreme_court",
                    name: "Supreme Court judgments",
                    tier: "OFFICIAL_LIVE",
                    availability: "AVAILABLE",
                    rights: { commercialUse: "ALLOWED", aiProcessing: "PROHIBITED", display: "ALLOWED" },
                },
                {
                    id: "licensed.test_source",
                    name: "Approved legal database",
                    tier: "LICENSED",
                    availability: "AVAILABLE",
                    rights: { commercialUse: "ALLOWED", aiProcessing: "ALLOWED", display: "ALLOWED" },
                },
            ],
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
        vi.stubGlobal("fetch", fetch);

        const result = await getLegalResearchSources();

        expect(fetch).toHaveBeenCalledWith("/api/legal-research/sources", expect.objectContaining({
            cache: "no-store",
            credentials: "include",
        }));
        expect(result.canSubmit).toBe(true);
        expect(result.researchReady).toBe(false);
        expect(result.sources.map((source) => [source.label, source.status, source.icon, source.switchable])).toEqual([
            ["Indian corporate & commercial legislation", "Available", "legislation", true],
            ["High Court judgments", "Permission required", "case", false],
            ["Public web", "Available for leads · AI synthesis gated", "web", true],
            ["Licensed source pending approval", "Licence required · rights unconfirmed", "legislation", false],
            ["Temporary source outage", "Temporarily unavailable", "legislation", false],
            ["Available source with unconfirmed rights", "Rights unconfirmed", "legislation", false],
            ["Disconnected source with unconfirmed rights", "Not connected · rights unconfirmed", "legislation", false],
            ["Supreme Court judgments", "Not permitted", "case", false],
            ["Approved legal database", "Available", "legislation", true],
        ]);
        expect(result.sources[0]?.summary).toBe("5 Acts · 2,240 sections · Open India Law");
        expect(result.sources.find((source) => source.id === "in.high_courts")?.officialPortalUrl)
            .toBe("https://judgments.ecourts.gov.in/");
        expect(result.sources.find((source) => source.id === "in.supreme_court")?.officialPortalUrl)
            .toBe("https://scr.sci.gov.in/scrsearch/");
    });

    it("uses a safe fallback when the error response body cannot be read", async () => {
        const response = new Response(null, { status: 503 });
        vi.spyOn(response, "json").mockRejectedValue(new Error("invalid response body"));
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));

        await expect(getLegalResearchSources()).rejects.toThrow(
            "Legal research request could not be completed. Try again.",
        );
    });

    it("uses a string detail from an unsuccessful research response", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "Source is unavailable." }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
        })));

        await expect(getLegalResearchSources()).rejects.toThrow("Source is unavailable.");
    });
});

describe("getLegalResearchRun", () => {
    beforeEach(() => vi.unstubAllGlobals());

    it("refreshes a native run through the authenticated legal-research route", async () => {
        const run = {
            id: "run-1",
            chat_id: "chat-1",
            request_id: "request-1",
            question: "What does section 173 say?",
            task: "held_law",
            status: "BLOCKED",
            blocked_reason: "NO_ELIGIBLE_SOURCE",
            classification: {},
            result: null,
            trace: [],
            created_at: "2026-11-30T00:00:00.000Z",
        };
        const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ run }), {
            status: 200, headers: { "Content-Type": "application/json" },
        }));
        vi.stubGlobal("fetch", fetch);

        await expect(getLegalResearchRun("run-1")).resolves.toEqual(run);
        expect(fetch).toHaveBeenCalledWith("/api/legal-research/runs/run-1", expect.objectContaining({
            cache: "no-store",
            credentials: "include",
        }));
    });
});

describe("getLegalResearchRuns", () => {
    beforeEach(() => vi.unstubAllGlobals());

    it("requests the first private history page", async () => {
        const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ runs: [], next_cursor: null }), {
            status: 200, headers: { "Content-Type": "application/json" },
        }));
        vi.stubGlobal("fetch", fetch);

        await expect(getLegalResearchRuns("chat-1")).resolves.toEqual({ runs: [], next_cursor: null });
        expect(fetch).toHaveBeenCalledWith("/api/legal-research/chats/chat-1/runs", expect.objectContaining({
            cache: "no-store",
            credentials: "include",
        }));
    });

    it("URL-encodes the opaque cursor for an older history page", async () => {
        const cursor = "eyJjcmVhdGVkX2F0IjoiMjAyNi0xMS0zMFQwMDowMDowMC4wMDBaIiwiaWQiOiJhIn0";
        const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ runs: [], next_cursor: null }), {
            status: 200, headers: { "Content-Type": "application/json" },
        }));
        vi.stubGlobal("fetch", fetch);

        await getLegalResearchRuns("chat-1", cursor);
        expect(fetch).toHaveBeenCalledWith(`/api/legal-research/chats/chat-1/runs?before=${encodeURIComponent(cursor)}`, expect.any(Object));
    });
});
