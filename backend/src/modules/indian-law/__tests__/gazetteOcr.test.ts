import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  ocrAzureDi,
  ocrMistral,
  ocrGazettePdf,
  OcrError,
  type OcrConfig,
} from "../gazetteOcr.js";
import { Budget } from "../budgetGate.js";

// ── mock fetch globally ─────────────────────────────────────────────────────

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
  fetchMock.mockReset();
});

const pdf = Buffer.from("%PDF-1.4 fake gazette content for testing");

// ── Azure DI ────────────────────────────────────────────────────────────────

describe("ocrAzureDi", () => {
  const azureConfig: OcrConfig = {
    azureDiEndpoint: "https://test.cognitiveservices.azure.com",
    azureDiKey: "test-key",
  };

  it("throws when not configured", async () => {
    await expect(ocrAzureDi(pdf, {})).rejects.toThrow("not configured");
  });

  it("submits PDF and polls for result", async () => {
    // Submit response
    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: new Map([
        ["Operation-Location", "https://test.cognitiveservices.azure.com/op/123"],
      ]) as unknown as Headers,
    });

    // Poll — succeeded
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        status: "succeeded",
        analyzeResult: {
          content: "GAZETTE OF INDIA\nG.S.R. 700(E)",
          pages: [
            {
              pageNumber: 1,
              width: 612,
              height: 792,
              lines: [
                { content: "GAZETTE OF INDIA" },
                { content: "G.S.R. 700(E)" },
              ],
            },
          ],
          tables: [],
        },
      }),
    });

    const result = await ocrAzureDi(pdf, azureConfig);
    expect(result.provider).toBe("azure-di");
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0].text).toContain("G.S.R. 700(E)");
    expect(result.rawText).toContain("GAZETTE OF INDIA");
  });

  it("gates and records budget", async () => {
    const budget = new Budget(10_000);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: new Map([
        ["Operation-Location", "https://test.cognitiveservices.azure.com/op/1"],
      ]) as unknown as Headers,
    });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        status: "succeeded",
        analyzeResult: {
          content: "page text",
          pages: [{ pageNumber: 1, width: 612, height: 792, lines: [{ content: "page text" }] }],
          tables: [],
        },
      }),
    });

    await ocrAzureDi(pdf, azureConfig, budget);
    expect(budget.spentPaise).toBeGreaterThan(0);
  });

  it("throws OcrError on submit failure", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () => "Unauthorized",
    });

    await expect(ocrAzureDi(pdf, azureConfig)).rejects.toThrow(OcrError);
  });
});

// ── Mistral OCR ─────────────────────────────────────────────────────────────

describe("ocrMistral", () => {
  const mistralConfig: OcrConfig = { mistralApiKey: "test-mistral-key" };

  it("throws when not configured", async () => {
    await expect(ocrMistral(pdf, {})).rejects.toThrow("not configured");
  });

  it("sends base64 PDF and parses pages", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        pages: [
          { index: 0, markdown: "# GAZETTE\n\nG.S.R. 857(E)", dimensions: { width: 612, height: 792 } },
          { index: 1, markdown: "## Schedule\n\n| Col1 | Col2 |", dimensions: { width: 612, height: 792 } },
        ],
      }),
    });

    const result = await ocrMistral(pdf, mistralConfig);
    expect(result.provider).toBe("mistral-ocr");
    expect(result.pages).toHaveLength(2);
    expect(result.pages[0].pageNumber).toBe(1);
    expect(result.pages[1].pageNumber).toBe(2);
    expect(result.rawText).toContain("G.S.R. 857(E)");
  });

  it("records budget spend", async () => {
    const budget = new Budget(10_000);
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        pages: [{ index: 0, markdown: "text", dimensions: { width: 100, height: 100 } }],
      }),
    });

    await ocrMistral(pdf, mistralConfig, budget);
    expect(budget.spentPaise).toBeGreaterThan(0);
  });
});

// ── Pipeline ────────────────────────────────────────────────────────────────

describe("ocrGazettePdf", () => {
  it("rejects unknown document classification", async () => {
    const config: OcrConfig = { mistralApiKey: "mkey" };
    await expect(ocrGazettePdf(pdf, config)).rejects.toThrow("not approved for external OCR");
    await expect(ocrGazettePdf(pdf, config, undefined, { documentClass: "unknown" }))
      .rejects.toThrow("not approved for external OCR");
  });

  it("throws when no provider configured", async () => {
    await expect(ocrGazettePdf(pdf, {}, undefined, { documentClass: "gazette" }))
      .rejects.toThrow("no OCR provider configured");
  });

  it("falls back to Mistral when Azure fails", async () => {
    const config: OcrConfig = {
      azureDiEndpoint: "https://test.cognitiveservices.azure.com",
      azureDiKey: "key",
      mistralApiKey: "mkey",
    };

    // Azure submit fails
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: async () => "Internal Server Error",
    });

    // Mistral succeeds
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        pages: [{ index: 0, markdown: "fallback text" }],
      }),
    });

    const result = await ocrGazettePdf(pdf, config, undefined, { documentClass: "gazette" });
    expect(result.provider).toBe("mistral-ocr");
    expect(result.rawText).toContain("fallback text");
  });

  it("uses Azure when both configured and Azure succeeds", async () => {
    const config: OcrConfig = {
      azureDiEndpoint: "https://test.cognitiveservices.azure.com",
      azureDiKey: "key",
      mistralApiKey: "mkey",
    };

    fetchMock.mockResolvedValueOnce({
      ok: true,
      headers: new Map([
        ["Operation-Location", "https://test.cognitiveservices.azure.com/op/1"],
      ]) as unknown as Headers,
    });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        status: "succeeded",
        analyzeResult: {
          content: "azure text",
          pages: [{ pageNumber: 1, width: 612, height: 792, lines: [{ content: "azure text" }] }],
          tables: [],
        },
      }),
    });

    const result = await ocrGazettePdf(pdf, config, undefined, { documentClass: "gazette" });
    expect(result.provider).toBe("azure-di");
  });

  it("uses Mistral-only when Azure not configured", async () => {
    const config: OcrConfig = { mistralApiKey: "mkey" };

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        pages: [{ index: 0, markdown: "mistral only" }],
      }),
    });

    const result = await ocrGazettePdf(pdf, config, undefined, { documentClass: "gazette" });
    expect(result.provider).toBe("mistral-ocr");
  });
});
