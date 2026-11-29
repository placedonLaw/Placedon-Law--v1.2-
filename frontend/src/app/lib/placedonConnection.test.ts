import { beforeEach, describe, expect, it, vi } from "vitest";
import { getLegalResearchSources } from "./placedonConnection";

describe("getLegalResearchSources", () => {
    beforeEach(() => vi.unstubAllGlobals());

    it("keeps research disabled even if a catalog mistakenly reports ready", async () => {
        const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({
            research_ready: true,
            sources: [
                {
                    id: "in.companies_act_2013",
                    name: "Companies Act, 2013",
                    tier: "HELD",
                    availability: "AVAILABLE",
                    rights: { commercialUse: "UNKNOWN", aiProcessing: "UNKNOWN", display: "UNKNOWN" },
                },
                {
                    id: "in.high_courts",
                    name: "High Court judgments",
                    tier: "OFFICIAL_LIVE",
                    availability: "AVAILABLE",
                    rights: { commercialUse: "ALLOWED", aiProcessing: "PERMISSION_REQUIRED", display: "ALLOWED" },
                },
                {
                    id: "in.public_web",
                    name: "Public web",
                    tier: "PUBLIC",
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
            ],
        }), { status: 200, headers: { "Content-Type": "application/json" } }));
        vi.stubGlobal("fetch", fetch);

        const result = await getLegalResearchSources();

        expect(fetch).toHaveBeenCalledWith("/api/legal-research/sources", expect.objectContaining({
            cache: "no-store",
            credentials: "include",
        }));
        expect(result.researchReady).toBe(false);
        expect(result.sources.map((source) => [source.label, source.status, source.icon, source.switchable])).toEqual([
            ["Companies Act, 2013", "Rights unconfirmed", "legislation", false],
            ["High Court judgments", "Permission required", "case", false],
            ["Public web", "Not connected · rights unconfirmed", "web", false],
            ["Supreme Court judgments", "Not permitted", "case", false],
        ]);
    });
});
