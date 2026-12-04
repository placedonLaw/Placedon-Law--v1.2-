import { beforeEach, describe, expect, it, vi } from "vitest";

const { getEffectiveApiKeys, searchWeb } = vi.hoisted(() => ({
  getEffectiveApiKeys: vi.fn(),
  searchWeb: vi.fn(),
}));

vi.mock("../../../lib/providerCredentials", () => ({ getEffectiveApiKeys }));
vi.mock("../../../lib/webSearch", () => ({ searchWeb }));

import { publicWebApprovalIsConfigured, publicWebCacheApprovalIsConfigured, resolvePublicWebAccount, retrievePublicWebLeads } from "../legalResearch.publicWeb";

describe("legal public-web adapter", () => {
  beforeEach(() => vi.clearAllMocks());

  it("requires explicit deployment approval before resolving a provider credential", async () => {
    expect(publicWebApprovalIsConfigured({ PLACEDON_PUBLIC_WEB_TAVILY_APPROVED: "false" })).toBe(false);
    await expect(resolvePublicWebAccount({
      userId: "lawyer-1",
      organizationId: null,
      db: {} as never,
      env: { PLACEDON_PUBLIC_WEB_TAVILY_APPROVED: "false" },
    })).resolves.toBeNull();
    expect(getEffectiveApiKeys).not.toHaveBeenCalled();
  });

  it("requires a separate explicit approval before retaining search-result evidence", () => {
    expect(publicWebCacheApprovalIsConfigured({ PLACEDON_PUBLIC_WEB_CACHE_EVIDENCE_APPROVED: "false" })).toBe(false);
    expect(publicWebCacheApprovalIsConfigured({ PLACEDON_PUBLIC_WEB_CACHE_EVIDENCE_APPROVED: "true" })).toBe(true);
  });

  it("resolves the authenticated workspace's Tavily key without exposing it to callers", async () => {
    getEffectiveApiKeys.mockResolvedValue({ tavily: "server-only-key" });
    await expect(resolvePublicWebAccount({
      userId: "lawyer-1",
      organizationId: "firm-1",
      db: {} as never,
      env: { PLACEDON_PUBLIC_WEB_TAVILY_APPROVED: "true" },
    })).resolves.toEqual({ backend: "tavily", apiKey: "server-only-key" });
    expect(getEffectiveApiKeys).toHaveBeenCalledWith("lawyer-1", "firm-1", expect.anything());
  });

  it("maps only HTTPS search results to attributed research leads", async () => {
    searchWeb.mockResolvedValue([
      { url: "https://example.org/case", title: "Case note", snippet: "Short search excerpt" },
      { url: "http://example.org/insecure", title: "Ignore", snippet: "Not HTTPS" },
      { url: "javascript:alert(1)", title: "Ignore", snippet: "Unsafe URL" },
    ]);
    const result = await retrievePublicWebLeads({
      question: "public Companies Act research",
      account: { backend: "tavily", apiKey: "server-only-key" },
    });
    expect(searchWeb).toHaveBeenCalledWith("public Companies Act research", {
      account: { backend: "tavily", apiKey: "server-only-key" },
      signal: undefined,
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      sourceId: "in.public_web",
      sourceUrl: "https://example.org/case",
      publisher: "example.org",
      title: "Case note",
      text: "Short search excerpt",
      authorizedForRequest: true,
    });
  });
});
