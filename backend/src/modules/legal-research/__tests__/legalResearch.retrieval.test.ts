import { afterEach, describe, expect, it } from "vitest";
import { resetIndianCorporateCorpusForTests, retrieveIndianCorporateLaw } from "../legalResearch.retrieval";

describe("Indian corporate legislation BM25 retrieval", () => {
  afterEach(() => resetIndianCorporateCorpusForTests());

  it("retrieves the Companies Act section by act, section number, and subject", async () => {
    const passages = await retrieveIndianCorporateLaw({
      question: "Companies Act 2013 section 135 corporate social responsibility",
      task: "held_law",
      sourceIds: ["in.central_corporate_law"],
      limit: 6,
    });

    expect(passages.length).toBeGreaterThan(0);
    expect(passages[0]).toMatchObject({
      title: "The Companies Act, 2013",
      sectionNumber: "135",
      sourceId: "in.central_corporate_law",
      sourceVersion: "open-india-law-central-corporate-2026.08.1",
      authorizedForRequest: true,
    });
    expect(passages[0]!.sourceUrl).toMatch(/^https:\/\/www\.indiacode\.nic\.in\//);
  });

  it("supports deeper evidence retrieval with a bounded result count", async () => {
    const passages = await retrieveIndianCorporateLaw({
      question: "Companies Act board directors meetings",
      task: "public_research",
      sourceIds: ["in.central_corporate_law"],
      limit: 100,
    });
    expect(passages.length).toBeGreaterThan(6);
    expect(passages.length).toBeLessThanOrEqual(12);
    expect(new Set(passages.map((passage) => passage.id)).size).toBe(passages.length);
  });

  it.each([
    ["Companies Act section 135 corporate social responsibility committee", "The Companies Act, 2013", "135"],
    ["company act 2013 section 173 board meetings", "The Companies Act, 2013", "173"],
    ["Insolvency Bankruptcy Code section 7 initiation corporate insolvency resolution process", "The Insolvency and Bankruptcy Code, 2016.", "7"],
    ["Indian Contract Act section 10 what agreements are contracts", "The Indian Contract Act, 1872", "10"],
    ["Arbitration and Conciliation Act 1996 section 11 appointment arbitrators", "The Arbitration and Conciliation Act, 1996", "11"],
    ["Securities Contracts Regulation Act 1956 section 4 recognition stock exchanges", "The Securities Contracts (Regulation) Act, 1956", "4"],
  ] as const)("finds the labeled provision for: %s", async (question, title, sectionNumber) => {
    const passages = await retrieveIndianCorporateLaw({
      question,
      task: "held_law",
      sourceIds: ["in.central_corporate_law"],
      limit: 6,
    });
    expect(passages.some((passage) => passage.title === title && passage.sectionNumber === sectionNumber)).toBe(true);
  });

  it("fails closed for an unselected source, unsupported task, or empty query", async () => {
    await expect(retrieveIndianCorporateLaw({ question: "Companies Act", task: "held_law", sourceIds: [] }))
      .resolves.toEqual([]);
    await expect(retrieveIndianCorporateLaw({ question: "Companies Act", task: "case_discovery", sourceIds: ["in.central_corporate_law"] }))
      .resolves.toEqual([]);
    await expect(retrieveIndianCorporateLaw({ question: "  ", task: "held_law", sourceIds: ["in.central_corporate_law"] }))
      .resolves.toEqual([]);
  });
});
