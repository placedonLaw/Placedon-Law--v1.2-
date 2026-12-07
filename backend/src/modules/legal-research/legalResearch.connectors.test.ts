import { afterEach, describe, expect, it, vi } from "vitest";
import { retrieveECourtsIndia, retrieveMcaCompanyMaster, retrieveOfficialRss } from "./legalResearch.connectors";

const env = { ...process.env };
afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of ["ECOURTSINDIA_API_TOKEN", "DATA_GOV_IN_API_KEY", "DATA_GOV_IN_COMPANY_MASTER_RESOURCE_ID"]) {
    if (env[key] === undefined) delete process.env[key]; else process.env[key] = env[key];
  }
});
function response(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
}

describe("legal research source connectors", () => {
  it("uses documented eCourts CNR detail and provisions endpoints and labels the independent provider", async () => {
    process.env.ECOURTSINDIA_API_TOKEN = "test-token";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ data: { courtCaseData: {
        courtName: "High Court", caseNumber: "FA 7/2024", petitioners: ["A Ltd"], respondents: ["B Ltd"],
        judgmentOrders: [{ orderDate: "2024-05-01", orderType: "JUDGMENT", orderUrl: "order-1.pdf", originalUrl: "https://attacker.example/fake-court-order" }],
      }, entityInfo: { cnr: "DLHC010001232024" }, files: { files: [{ pdfFile: "order-1.pdf", markdownContent: "The court held that sample text." }] } } }))
      .mockResolvedValueOnce(response({ data: { provisions: [{ act_as_written: "Companies Act", act_key: "2013/18", number: "135", section: { act: { title: "Companies Act, 2013" }, section: { number: "135", text: "Corporate social responsibility", url: "https://indiacode.nic.in/section/135" } } }] } }));
    vi.stubGlobal("fetch", fetchMock);
    const results = await retrieveECourtsIndia({ question: "DLHC010001232024" });
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "https://webapi.ecourtsindia.com/api/partner/case/DLHC010001232024",
      "https://webapi.ecourtsindia.com/api/partner/case/DLHC010001232024/provisions",
    ]);
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ headers: { authorization: "Bearer test-token" } });
    expect(results).toEqual(expect.arrayContaining([
      expect.objectContaining({ cnr: "DLHC010001232024", court: "High Court", caseNumber: "FA 7/2024", decisionDate: "2024-05-01", sourceClass: "THIRD_PARTY" }),
      expect.objectContaining({ documentType: "statutory_provision_lead", sourceUrl: "https://indiacode.nic.in/section/135" }),
    ]));
    expect(results.find((item) => item.documentType === "JUDGMENT")?.sourceUrl)
      .toBe("https://ecourtsindia.com/cnr/DLHC010001232024/order-1.pdf");
    expect(JSON.stringify(results)).not.toContain("test-token");
  });

  it("bounds partner search fan-out and requests the documented full-text search endpoint", async () => {
    process.env.ECOURTSINDIA_API_TOKEN = "test-token";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ data: { results: [{ cnr: "DLHC010001232024", title: "A Ltd v B Ltd" }] } }))
      .mockResolvedValueOnce(response({ data: { courtCaseData: { courtName: "High Court", caseNumber: "FA 7/2024" }, files: {} } }))
      .mockResolvedValueOnce(response({ data: { provisions: [] } }));
    vi.stubGlobal("fetch", fetchMock);
    await retrieveECourtsIndia({ question: "company law case search" });
    const searchUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(searchUrl.pathname).toBe("/api/partner/v2/search");
    expect(searchUrl.searchParams.get("pageSize")).toBe("3");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("retrieves and matches only RSS title/summary leads while retaining their original link", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(
      `<rss version="2.0"><channel><item><title>SEBI circular on disclosure obligations</title><link>https://www.sebi.gov.in/legal/circular.pdf</link><description>Disclosure obligations for listed entities</description><pubDate>Mon, 01 Dec 2026 12:00:00 GMT</pubDate></item></channel></rss>`,
      { status: 200, headers: { "content-type": "application/rss+xml" } },
    )));
    const items = await retrieveOfficialRss({ sourceIds: ["in.sebi_rss"], question: "SEBI disclosure obligations" });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      sourceId: "in.sebi_rss", publisher: "Securities and Exchange Board of India",
      documentType: "official_rss_research_lead", sourceClass: "OFFICIAL",
      sourceUrl: "https://www.sebi.gov.in/legal/circular.pdf",
    });
    expect(items[0]?.text).toContain("Disclosure obligations");
    expect(items[0]?.text).not.toContain("full text");
  });

  it("requires server-side data.gov.in credentials and the catalog resource id", async () => {
    process.env.DATA_GOV_IN_API_KEY = "catalog-key";
    process.env.DATA_GOV_IN_COMPANY_MASTER_RESOURCE_ID = "resource-id";
    const fetchMock = vi.fn().mockResolvedValue(response({ records: [{ CIN: "U12345MH2013PTC123456", COMPANY_NAME: "Example Limited", COMPANY_STATUS: "Active" }] }));
    vi.stubGlobal("fetch", fetchMock);
    const rows = await retrieveMcaCompanyMaster({ question: "U12345MH2013PTC123456" });
    const calledUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(calledUrl.origin + calledUrl.pathname).toBe("https://api.data.gov.in/resource/resource-id");
    expect(calledUrl.searchParams.get("api-key")).toBe("catalog-key");
    expect(calledUrl.searchParams.get("filters[CIN]")).toBe("U12345MH2013PTC123456");
    expect(rows[0]).toMatchObject({ documentType: "company_master_data_record", sourceClass: "OFFICIAL", publisher: "Ministry of Corporate Affairs via Open Government Data Platform India" });
  });

  it("surfaces upstream status without exposing response bodies", async () => {
    process.env.ECOURTSINDIA_API_TOKEN = "test-token";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("secret echoed in body", { status: 503 })));
    await expect(retrieveECourtsIndia({ question: "DLHC010001232024" })).rejects.toThrow("SOURCE_HTTP_503");
  });
});
