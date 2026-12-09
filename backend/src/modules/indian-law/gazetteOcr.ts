/**
 * Gazette PDF OCR pipeline.
 *
 * Primary: Azure Document Intelligence v4.0 Layout (mixed Hindi/English).
 * Fallback: Mistral OCR (pixtral-large) via REST.
 *
 * No SDK dependencies — both providers are called via fetch to avoid adding
 * heavy packages for a narrow use case.
 */

import { Budget, COST_PAISE } from "./budgetGate.js";

// ── types ───────────────────────────────────────────────────────────────────

export interface OcrPage {
  readonly pageNumber: number;
  readonly width: number;
  readonly height: number;
  readonly text: string;
  readonly tables: ReadonlyArray<OcrTable>;
}

export interface OcrTable {
  readonly rowCount: number;
  readonly columnCount: number;
  readonly cells: ReadonlyArray<OcrCell>;
}

export interface OcrCell {
  readonly rowIndex: number;
  readonly columnIndex: number;
  readonly text: string;
}

export interface OcrResult {
  readonly provider: "azure-di" | "mistral-ocr";
  readonly pages: ReadonlyArray<OcrPage>;
  readonly rawText: string;
}

export interface OcrConfig {
  readonly azureDiEndpoint?: string;
  readonly azureDiKey?: string;
  readonly mistralApiKey?: string;
  readonly mistralEndpoint?: string;
}

export class OcrError extends Error {
  readonly provider: string;
  constructor(provider: string, message: string) {
    super(`${provider}: ${message}`);
    this.name = "OcrError";
    this.provider = provider;
  }
}

// ── Azure DI v4 Layout ─────────────────────────────────────────────────────

async function pollOperation(
  operationUrl: string,
  key: string,
  timeoutMs: number = 120_000,
): Promise<unknown> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const response = await fetch(operationUrl, {
      headers: { "Ocp-Apim-Subscription-Key": key },
    });
    if (!response.ok) throw new OcrError("azure-di", `poll ${response.status}`);
    const body = (await response.json()) as { status: string };
    if (body.status === "succeeded") return body;
    if (body.status === "failed")
      throw new OcrError("azure-di", "analysis failed");
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new OcrError("azure-di", "timeout waiting for analysis");
}

interface AzureDiPage {
  pageNumber: number;
  width: number;
  height: number;
  lines?: Array<{ content: string }>;
}

interface AzureDiTableCell {
  rowIndex: number;
  columnIndex: number;
  content: string;
}

interface AzureDiTable {
  rowCount: number;
  columnCount: number;
  cells: AzureDiTableCell[];
}

interface AzureDiResult {
  status: string;
  analyzeResult?: {
    content: string;
    pages: AzureDiPage[];
    tables?: AzureDiTable[];
  };
}

function mapAzureResult(raw: AzureDiResult): OcrResult {
  const ar = raw.analyzeResult;
  if (!ar) throw new OcrError("azure-di", "no analyzeResult in response");

  const tablesByPage = new Map<number, OcrTable[]>();
  for (const t of ar.tables ?? []) {
    const firstCell = t.cells[0];
    if (!firstCell) continue;
    // Azure DI tables don't directly carry a pageNumber on the table object;
    // cells carry boundingRegions[].pageNumber, but we approximate with the
    // first cell's region. For gazette tables this is accurate enough.
    const pn = (firstCell as unknown as { boundingRegions?: Array<{ pageNumber: number }> })
      .boundingRegions?.[0]?.pageNumber ?? 1;
    const list = tablesByPage.get(pn) ?? [];
    list.push({
      rowCount: t.rowCount,
      columnCount: t.columnCount,
      cells: t.cells.map((c) => ({
        rowIndex: c.rowIndex,
        columnIndex: c.columnIndex,
        text: c.content,
      })),
    });
    tablesByPage.set(pn, list);
  }

  const pages: OcrPage[] = ar.pages.map((p) => ({
    pageNumber: p.pageNumber,
    width: p.width,
    height: p.height,
    text: (p.lines ?? []).map((l) => l.content).join("\n"),
    tables: tablesByPage.get(p.pageNumber) ?? [],
  }));

  return { provider: "azure-di", pages, rawText: ar.content };
}

export async function ocrAzureDi(
  pdf: Buffer | Uint8Array,
  config: OcrConfig,
  budget?: Budget,
): Promise<OcrResult> {
  const endpoint = config.azureDiEndpoint;
  const key = config.azureDiKey;
  if (!endpoint || !key) throw new OcrError("azure-di", "not configured");

  // ponytail: estimate 1 page per 50KB as a rough pre-flight; actual count comes after
  const estimatedPages = Math.max(1, Math.ceil(pdf.length / 50_000));
  if (budget) {
    budget.gate(
      "azure-di-layout",
      estimatedPages * COST_PAISE["azure-di-layout-page"],
    );
  }

  const url = `${endpoint}/documentintelligence/documentModels/prebuilt-layout:analyze?api-version=2024-11-30`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": key,
      "Content-Type": "application/pdf",
    },
    body: pdf as unknown as BodyInit,
  });

  if (!response.ok) {
    throw new OcrError("azure-di", `submit ${response.status}: ${await response.text()}`);
  }

  const operationUrl = response.headers.get("Operation-Location");
  if (!operationUrl)
    throw new OcrError("azure-di", "no Operation-Location header");

  const raw = (await pollOperation(operationUrl, key)) as AzureDiResult;
  const result = mapAzureResult(raw);

  if (budget) {
    const actual = result.pages.length;
    budget.record(
      "azure-di-layout",
      actual * COST_PAISE["azure-di-layout-page"],
    );
  }

  return result;
}

// ── Mistral OCR fallback ────────────────────────────────────────────────────

interface MistralOcrPage {
  index: number;
  markdown: string;
  dimensions?: { width: number; height: number };
}

interface MistralOcrResponse {
  pages: MistralOcrPage[];
}

export async function ocrMistral(
  pdf: Buffer | Uint8Array,
  config: OcrConfig,
  budget?: Budget,
): Promise<OcrResult> {
  const key = config.mistralApiKey;
  if (!key) throw new OcrError("mistral-ocr", "not configured");

  const estimatedPages = Math.max(1, Math.ceil(pdf.length / 50_000));
  if (budget) {
    budget.gate(
      "mistral-ocr",
      estimatedPages * COST_PAISE["mistral-ocr-page"],
    );
  }

  const endpoint = config.mistralEndpoint ?? "https://api.mistral.ai";
  const base64 = pdf.toString("base64");
  const dataUri = `data:application/pdf;base64,${base64}`;

  const response = await fetch(`${endpoint}/v1/ocr`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "mistral-ocr-latest",
      document: { type: "document_url", document_url: dataUri },
      include_image_base64: false,
    }),
  });

  if (!response.ok) {
    throw new OcrError(
      "mistral-ocr",
      `${response.status}: ${await response.text()}`,
    );
  }

  const body = (await response.json()) as MistralOcrResponse;
  const pages: OcrPage[] = body.pages.map((p) => ({
    pageNumber: p.index + 1,
    width: p.dimensions?.width ?? 0,
    height: p.dimensions?.height ?? 0,
    text: p.markdown,
    tables: [], // ponytail: Mistral returns markdown tables in text; parse when needed
  }));

  const rawText = pages.map((p) => p.text).join("\n\n");

  if (budget) {
    budget.record(
      "mistral-ocr",
      pages.length * COST_PAISE["mistral-ocr-page"],
    );
  }

  return { provider: "mistral-ocr", pages, rawText };
}

// ── Document classification policy ────────────────────────────────────────
// Only gazette documents (public government publications) may be sent to
// external OCR providers. Fail-closed: unknown classification is rejected.

export type DocumentClass = "gazette" | "unknown";

export interface OcrPipelineOptions {
  readonly documentClass?: DocumentClass;
}

// ── Pipeline: Azure primary, Mistral fallback ───────────────────────────────

export async function ocrGazettePdf(
  pdf: Buffer | Uint8Array,
  config: OcrConfig,
  budget?: Budget,
  options?: OcrPipelineOptions,
): Promise<OcrResult> {
  const docClass = options?.documentClass ?? "unknown";
  if (docClass !== "gazette") {
    throw new OcrError(
      "ocr-pipeline",
      `document classification '${docClass}' is not approved for external OCR; only 'gazette' (public government publications) may be processed`,
    );
  }

  if (config.azureDiEndpoint && config.azureDiKey) {
    try {
      return await ocrAzureDi(pdf, config, budget);
    } catch (e) {
      if (e instanceof OcrError && config.mistralApiKey) {
        return await ocrMistral(pdf, config, budget);
      }
      throw e;
    }
  }
  if (config.mistralApiKey) {
    return await ocrMistral(pdf, config, budget);
  }
  throw new OcrError("ocr-pipeline", "no OCR provider configured");
}
