import { describe, it, expect, vi } from "vitest";

// Mock requireAuth to bypass Supabase auth
vi.mock("../../../middleware/auth.js", () => ({
    requireAuth: (_req: unknown, _res: unknown, next: () => void) => next(),
}));

import express from "express";
import request from "supertest";
import { indianLawRouter } from "../indianLaw.routes.js";

const app = express();
app.use(express.json());
app.use("/indian-law", indianLawRouter);

describe("POST /indian-law/compliance-check", () => {
    it("returns obligation matrix for a valid private company", async () => {
        const res = await request(app)
            .post("/indian-law/compliance-check")
            .send({
                profile: {
                    companyClass: "private",
                    incorporationDate: "2020-01-15",
                    asOf: "2025-03-31",
                    paidUpCapital: { amount: 100000000, financialYear: "2024-25" },
                    turnover: { amount: 500000000, financialYear: "2024-25" },
                    netWorth: { amount: 200000000, financialYear: "2024-25" },
                },
            });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.rows).toBeInstanceOf(Array);
        expect(res.body.data.rows.length).toBeGreaterThan(0);
        expect(res.body.data.totalObligations).toBe(res.body.data.rows.length);
        expect(typeof res.body.data.summary).toBe("string");

        const counts = res.body.data;
        expect(counts.satisfied + counts.notSatisfied + counts.undetermined + counts.doesNotApply)
            .toBeLessThanOrEqual(counts.totalObligations);
    });

    it("returns needsAttention count matching flagged rows", async () => {
        const res = await request(app)
            .post("/indian-law/compliance-check")
            .send({
                profile: {
                    companyClass: "public",
                    incorporationDate: "2015-06-01",
                    asOf: "2025-03-31",
                },
            });

        expect(res.status).toBe(200);
        const { rows, needsAttention } = res.body.data;
        const flagged = rows.filter((r: { needsAttention: boolean }) => r.needsAttention);
        expect(flagged.length).toBe(needsAttention);
    });

    it("validates bad input", async () => {
        const res = await request(app)
            .post("/indian-law/compliance-check")
            .send({ profile: { companyClass: "llp" } });

        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
    });

    it("handles transaction evidence", async () => {
        const res = await request(app)
            .post("/indian-law/compliance-check")
            .send({
                profile: {
                    companyClass: "private",
                    incorporationDate: "2020-01-15",
                    asOf: "2025-03-31",
                    paidUpCapital: { amount: 50000000, financialYear: "2024-25" },
                    turnover: { amount: 1000000000, financialYear: "2024-25" },
                    freeReserves: { amount: 30000000, financialYear: "2024-25" },
                    securitiesPremium: { amount: 20000000, financialYear: "2024-25" },
                },
                evidence: {
                    proposedBorrowingAmount: 200000000,
                },
            });

        expect(res.status).toBe(200);
        const s180 = res.body.data.rows.find((r: { obligationId: string }) => r.obligationId === "CA13-S180-BORROWING-LIMIT");
        expect(s180).toBeDefined();
        expect(["APPLIES_NOT_SATISFIED", "APPLIES_UNDETERMINED", "APPLIES_SATISFIED"]).toContain(s180.state);
    });
});

describe("POST /indian-law/ask", () => {
    it("does not imply that source retrieval generated an answer", async () => {
        const res = await request(app)
            .post("/indian-law/ask")
            .send({ question: "What are the board meeting requirements?" });
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.status).toBe("BLOCKED");
        expect(res.body.data.text_blocks[0].text).toContain("No source retrieval or model generation was performed");
        expect(res.body.data.text_blocks).toBeInstanceOf(Array);
        expect(res.body.data.citations).toBeInstanceOf(Array);
    });

    it("returns evidence with corpus provenance and an explicit evidence-only status when rights are approved", async () => {
        const keys = [
            "PLACEDON_SOURCE_CENTRAL_CORPORATE_LAW_COMMERCIAL_USE_APPROVED",
            "PLACEDON_SOURCE_CENTRAL_CORPORATE_LAW_AI_PROCESSING_APPROVED",
            "PLACEDON_SOURCE_CENTRAL_CORPORATE_LAW_DISPLAY_APPROVED",
        ] as const;
        const previous = keys.map((key) => process.env[key]);
        keys.forEach((key) => { process.env[key] = "true"; });
        try {
            const res = await request(app)
                .post("/indian-law/ask")
                .send({ question: "What does section 135 of the Companies Act 2013 cover?" });
            expect(res.status).toBe(200);
            expect(res.body.data.status).toBe("EVIDENCE_ONLY");
            expect(res.body.data.text_blocks[0].text).toContain("no generated legal explanation");
            expect(res.body.data.citations[0]).toMatchObject({
                sourceId: "in.central_corporate_law",
                sourceVersion: expect.any(String),
                sourceUrl: expect.stringMatching(/^https:\/\//),
                publisher: expect.any(String),
            });
        } finally {
            keys.forEach((key, index) => {
                if (previous[index] === undefined) delete process.env[key];
                else process.env[key] = previous[index]!;
            });
        }
    });

    it("returns obligation-aware answer with company profile", async () => {
        const res = await request(app)
            .post("/indian-law/ask")
            .send({
                question: "Does our company need a CSR committee?",
                companyProfile: {
                    companyClass: "private",
                    incorporationDate: "2020-01-01",
                    asOf: "2025-03-31",
                    paidUpCapital: { amount: 50000000, financialYear: "2024-25" },
                    turnover: { amount: 300000000, financialYear: "2024-25" },
                    netProfit: { amount: 10000000, financialYear: "2024-25" },
                },
            });
        expect(res.status).toBe(200);
        expect(res.body.data.status).toBe("SCENARIO_ANALYSIS");
        expect(res.body.data.text_blocks.length).toBeGreaterThan(0);
    });

    it("rejects empty question", async () => {
        const res = await request(app)
            .post("/indian-law/ask")
            .send({ question: "" });
        expect(res.status).toBe(400);
    });
});

describe("GET /indian-law/obligations", () => {
    it("returns the obligation register", async () => {
        const res = await request(app).get("/indian-law/obligations");
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data).toBeInstanceOf(Array);
        expect(res.body.data.length).toBeGreaterThan(10);
        expect(res.body.data[0]).toHaveProperty("obligationId");
        expect(res.body.data[0]).toHaveProperty("duty");
        expect(res.body.data[0]).toHaveProperty("provision");
    });
});
