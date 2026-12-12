import { createHash, randomUUID } from "node:crypto";
import { constants as fsConstants, existsSync, mkdirSync, openSync, closeSync, fsyncSync, readFileSync, renameSync, unlinkSync, writeSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { XMLParser } from "fast-xml-parser";
import {
  AWS_SC_DATASET_ID,
  evaluateDatasetRightsGate,
  getDatasetEntry,
  type DatasetEntry,
  type DatasetRightsEvaluation,
} from "./registry.js";
import {
  acquisitionCheckpointSchema,
  acquisitionErrorSchema,
  awsScMetadataRecordSchema,
  legalDocumentSchema,
  type AcquisitionCheckpoint,
  type AcquisitionError,
  type AwsScMetadataRecord,
  type LegalDocument,
  type TechnicalAccessStatus,
} from "./schema.js";

export const AWS_SC_BUCKET_HOST = "indian-supreme-court-judgments.s3.ap-south-1.amazonaws.com";
export const AWS_SC_BUCKET_ARN = "arn:aws:s3:::indian-supreme-court-judgments";
export const AWS_SC_REGION = "ap-south-1";
export const AWS_SC_REGISTRY_URL = "https://registry.opendata.aws/indian-supreme-court-judgments/";
export const SCI_WEBSITE_POLICY_URL = "https://www.sci.gov.in/website-policies/";
export const SCI_PORTAL_URL = "https://scr.sci.gov.in/scrsearch/";

export const MIN_AWS_SC_YEAR = 1950;
export const MAX_AWS_SC_YEAR = 2026;
export const MAX_SAMPLE_RECORDS = 50;
export const DEFAULT_SAMPLE_RECORDS = 10;
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
export const REQUEST_TIMEOUT_MS = 10_000;
export const MAX_TRANSIENT_RETRIES = 2;

const S3_METADATA_KEY_RE = /^metadata\/json\/year=(19[5-9]\d|20[0-2]\d)\/[A-Za-z0-9_.-]+\.json$/;
const S3_PDF_KEY_RE = /^data\/pdf\/year=(19[5-9]\d|20[0-2]\d)\/(english|regional)\/[A-Za-z0-9_.-]+\.pdf$/;
const CNR_SUFFIX_RE = /_\d+_\d{4}-\d{2}-\d{2}$/;

const xmlParser = new XMLParser({ ignoreAttributes: false, trimValues: true });

export interface HttpResponseLike {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body?: ReadableStream<Uint8Array> | null;
  text(): Promise<string>;
}

export type HttpTransport = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal; redirect: "error" },
) => Promise<HttpResponseLike>;

export interface AwsScConnectivityProbe {
  technicalAccessStatus: TechnicalAccessStatus;
  httpStatus: number | null;
  prefix: string;
  listedKeys: string[];
  error: string | null;
  probedAt: string;
}

export interface AwsScConnectorStatus {
  datasetId: string;
  rights: DatasetRightsEvaluation;
  technicalAccessStatus: TechnicalAccessStatus;
  bucketArn: string;
  region: string;
  registryUrl: string;
  officialPortalUrl: string;
}

export interface AwsScAcquisitionResult {
  status: "COMPLETED" | "PARTIAL" | "BLOCKED_BY_RIGHTS_GATE" | "FAILED";
  datasetId: string;
  year: number;
  rights: DatasetRightsEvaluation;
  technicalAccessStatus: TechnicalAccessStatus;
  keysListed: number;
  processedCount: number;
  acceptedCount: number;
  duplicateSourceIdCount: number;
  duplicateTextHashCount: number;
  duplicateCnrCandidateCount: number;
  quarantinedLinesCount: number;
  errors: AcquisitionError[];
  documents: LegalDocument[];
  checkpointPath: string | null;
  silverPath: string | null;
}

function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

export function normalizeCnr(cnr: string | null | undefined): string | null {
  if (!cnr) return null;
  const normalized = cnr.trim().toUpperCase().replace(CNR_SUFFIX_RE, "");
  return normalized || null;
}

export function validateAwsScYear(year: number): number {
  if (!Number.isInteger(year) || year < MIN_AWS_SC_YEAR || year > MAX_AWS_SC_YEAR) {
    throw new RangeError(`Year must be an integer between ${MIN_AWS_SC_YEAR} and ${MAX_AWS_SC_YEAR}`);
  }
  return year;
}

export function validateMaxRecords(maxRecords: number): number {
  if (!Number.isInteger(maxRecords) || maxRecords < 1 || maxRecords > MAX_SAMPLE_RECORDS) {
    throw new RangeError(`maxRecords must be an integer between 1 and ${MAX_SAMPLE_RECORDS}`);
  }
  return maxRecords;
}

export function validateMetadataS3Key(key: string): string {
  const trimmed = key.trim();
  if (!trimmed || trimmed.includes("..") || trimmed.includes("\\") || !S3_METADATA_KEY_RE.test(trimmed)) {
    throw new Error(`INVALID_AWS_SC_METADATA_KEY:${trimmed.slice(0, 120)}`);
  }
  return trimmed;
}

export function buildAllowedAwsScUrl(pathAndQuery: string): URL {
  const url = new URL(pathAndQuery, `https://${AWS_SC_BUCKET_HOST}`);
  if (url.protocol !== "https:" || url.hostname !== AWS_SC_BUCKET_HOST || url.username || url.password) {
    throw new Error("DISALLOWED_AWS_SC_URL");
  }
  return url;
}

function defaultTransport(
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal; redirect: "error" },
): Promise<HttpResponseLike> {
  return fetch(url, init);
}

async function readBoundedUtf8(response: HttpResponseLike): Promise<{ text: string; bytes: Buffer }> {
  const declaredLen = Number(response.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_RESPONSE_BYTES) {
    throw new Error("AWS_SC_RESPONSE_TOO_LARGE");
  }

  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) {
          await reader.cancel();
          throw new Error("AWS_SC_RESPONSE_TOO_LARGE");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = Buffer.concat(chunks);
    return { text: bytes.toString("utf8"), bytes };
  }

  const text = await response.text();
  const bytes = Buffer.from(text, "utf8");
  if (bytes.byteLength > MAX_RESPONSE_BYTES) {
    throw new Error("AWS_SC_RESPONSE_TOO_LARGE");
  }
  return { text, bytes };
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

async function fetchBoundedWithRetry(
  url: URL,
  accept: string,
  transport: HttpTransport,
  maxRetries = MAX_TRANSIENT_RETRIES,
): Promise<{ status: number; text: string; bytes: Buffer }> {
  if (url.hostname !== AWS_SC_BUCKET_HOST || url.protocol !== "https:") {
    throw new Error("DISALLOWED_AWS_SC_URL");
  }

  let attempt = 0;
  let lastError: Error | null = null;
  while (attempt <= maxRetries) {
    attempt++;
    try {
      const response = await transport(url.toString(), {
        headers: { accept, "user-agent": "Placedon/1.0 (AWS-Open-Data-Metadata-Probe)" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        redirect: "error",
      });
      if (!response.ok) {
        const err = new Error(`AWS_SC_HTTP_${response.status}`);
        if (isRetryableStatus(response.status) && attempt <= maxRetries) {
          lastError = err;
          continue;
        }
        throw Object.assign(err, { httpStatus: response.status, retryable: isRetryableStatus(response.status) });
      }
      const { text, bytes } = await readBoundedUtf8(response);
      return { status: response.status, text, bytes };
    } catch (error) {
      const err = error instanceof Error ? error : new Error("AWS_SC_FETCH_FAILED");
      const httpStatus = (err as { httpStatus?: number }).httpStatus;
      const retryable = httpStatus !== undefined
        ? isRetryableStatus(httpStatus)
        : !err.message.startsWith("DISALLOWED_") && err.message !== "AWS_SC_RESPONSE_TOO_LARGE";
      lastError = Object.assign(err, { retryable });
      if (!retryable || attempt > maxRetries) throw lastError;
    }
  }
  throw lastError ?? new Error("AWS_SC_FETCH_FAILED");
}

function fsyncDirectoryBestEffort(dirPath: string): void {
  try {
    const fd = openSync(dirPath, fsConstants.O_RDONLY);
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code !== "EINVAL" && code !== "ENOTSUP" && code !== "EOPNOTSUPP" && code !== "EISDIR") {
      throw error;
    }
  }
}

function atomicWriteFileSync(targetPath: string, data: Buffer | string): void {
  const dir = resolve(targetPath, "..");
  mkdirSync(dir, { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.tmp`;
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : data;
  try {
    const fd = openSync(tmpPath, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_TRUNC, 0o644);
    try {
      let offset = 0;
      while (offset < buf.length) {
        offset += writeSync(fd, buf, offset, buf.length - offset);
      }
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(tmpPath, targetPath);
    fsyncDirectoryBestEffort(dir);
  } catch (err) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Best-effort cleanup of temp file
    }
    throw err;
  }
}

function appendLineDurable(filePath: string, line: string): void {
  const dir = resolve(filePath, "..");
  mkdirSync(dir, { recursive: true });
  const buf = Buffer.from(line + "\n", "utf8");
  const fd = openSync(filePath, fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_APPEND, 0o644);
  try {
    let offset = 0;
    while (offset < buf.length) {
      offset += writeSync(fd, buf, offset, buf.length - offset);
    }
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  fsyncDirectoryBestEffort(dir);
}

export function recoverJsonlDocuments(jsonlPath: string): {
  documents: LegalDocument[];
  quarantinedLines: string[];
} {
  if (!existsSync(jsonlPath)) {
    return { documents: [], quarantinedLines: [] };
  }
  const raw = readFileSync(jsonlPath, "utf8");
  const quarantinedLines: string[] = [];
  let completeBody = raw;
  if (raw.length > 0 && !raw.endsWith("\n")) {
    const lastNl = raw.lastIndexOf("\n");
    if (lastNl >= 0) {
      quarantinedLines.push(raw.slice(lastNl + 1));
      completeBody = raw.slice(0, lastNl + 1);
    } else {
      quarantinedLines.push(raw);
      completeBody = "";
    }
  }

  const documents: LegalDocument[] = [];
  for (const line of completeBody.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsedJson: unknown = JSON.parse(trimmed);
      const parsedDoc = legalDocumentSchema.safeParse(parsedJson);
      if (parsedDoc.success) {
        documents.push(parsedDoc.data);
      } else {
        quarantinedLines.push(trimmed);
      }
    } catch {
      quarantinedLines.push(trimmed);
    }
  }

  if (quarantinedLines.length > 0) {
    const cleanOutput = documents.map((d) => JSON.stringify(d)).join("\n") + (documents.length ? "\n" : "");
    atomicWriteFileSync(jsonlPath, cleanOutput);
  }

  return { documents, quarantinedLines };
}

function parseListBucketKeys(xmlText: string): string[] {
  const parsed = xmlParser.parse(xmlText) as {
    ListBucketResult?: { Contents?: unknown };
  };
  const contents = parsed.ListBucketResult?.Contents;
  if (!contents) return [];
  const items = Array.isArray(contents) ? contents : [contents];
  const keys: string[] = [];
  for (const item of items) {
    if (item && typeof item === "object" && "Key" in item && typeof (item as { Key?: unknown }).Key === "string") {
      keys.push((item as { Key: string }).Key);
    }
  }
  return keys;
}

export async function probeAwsSupremeCourtConnectivity(options: {
  year?: number;
  maxKeys?: number;
  transport?: HttpTransport;
} = {}): Promise<AwsScConnectorStatus & { probe: AwsScConnectivityProbe }> {
  const year = validateAwsScYear(options.year ?? 2024);
  const maxKeys = validateMaxRecords(options.maxKeys ?? 5);
  const transport = options.transport ?? defaultTransport;
  const prefix = `metadata/json/year=${year}/`;
  const url = buildAllowedAwsScUrl(`/?list-type=2&prefix=${encodeURIComponent(prefix)}&max-keys=${maxKeys}`);
  const entry = getDatasetEntry(AWS_SC_DATASET_ID);
  const rights = evaluateDatasetRightsGate(entry, {
    operatorApproved: process.env.PLACEDON_DATASET_AWS_SC_INGEST_APPROVED === "true",
  });

  const probedAt = new Date().toISOString();
  try {
    const res = await fetchBoundedWithRetry(url, "application/xml, text/xml", transport, 1);
    const allKeys = parseListBucketKeys(res.text);
    const listedKeys = allKeys.filter((k) => {
      try {
        validateMetadataS3Key(k);
        return true;
      } catch {
        return false;
      }
    });
    const probe: AwsScConnectivityProbe = {
      technicalAccessStatus: "PUBLIC_BUCKET_REACHABLE",
      httpStatus: res.status,
      prefix,
      listedKeys,
      error: null,
      probedAt,
    };
    return {
      datasetId: AWS_SC_DATASET_ID,
      rights,
      technicalAccessStatus: probe.technicalAccessStatus,
      bucketArn: AWS_SC_BUCKET_ARN,
      region: AWS_SC_REGION,
      registryUrl: AWS_SC_REGISTRY_URL,
      officialPortalUrl: SCI_PORTAL_URL,
      probe,
    };
  } catch (error) {
    const err = error instanceof Error ? error : new Error("AWS_SC_PROBE_FAILED");
    const httpStatus = (err as { httpStatus?: number }).httpStatus ?? null;
    const technicalAccessStatus: TechnicalAccessStatus =
      httpStatus === 401 || httpStatus === 403 ? "BLOCKED" : "UNREACHABLE";
    const probe: AwsScConnectivityProbe = {
      technicalAccessStatus,
      httpStatus,
      prefix,
      listedKeys: [],
      error: err.message,
      probedAt,
    };
    return {
      datasetId: AWS_SC_DATASET_ID,
      rights,
      technicalAccessStatus,
      bucketArn: AWS_SC_BUCKET_ARN,
      region: AWS_SC_REGION,
      registryUrl: AWS_SC_REGISTRY_URL,
      officialPortalUrl: SCI_PORTAL_URL,
      probe,
    };
  }
}

function splitJudges(raw: string | string[] | null | undefined, authorJudge?: string | null): string[] | null {
  const names = new Set<string>();
  const add = (value: string) => {
    for (const part of value.split(/[,;]/)) {
      const cleaned = part.trim();
      if (cleaned) names.add(cleaned);
    }
  };
  if (typeof raw === "string") add(raw);
  else if (Array.isArray(raw)) raw.forEach((item) => { if (typeof item === "string") add(item); });
  if (typeof authorJudge === "string" && authorJudge.trim()) add(authorJudge);
  return names.size > 0 ? [...names] : null;
}

function buildValidatedPdfUrl(rawPath: string | null | undefined, year: number): string | null {
  if (!rawPath) return null;
  const trimmed = rawPath.trim().replace(/^\/+/, "");
  if (!trimmed || trimmed.includes("..") || trimmed.includes("\\")) return null;
  const candidateKey = trimmed.startsWith("data/pdf/")
    ? trimmed
    : `data/pdf/year=${year}/english/${trimmed.replace(/\.pdf$/i, "")}_EN.pdf`;
  if (!S3_PDF_KEY_RE.test(candidateKey)) return null;
  return buildAllowedAwsScUrl(`/${candidateKey}`).toString();
}

function buildSummaryText(raw: AwsScMetadataRecord, s3Key: string): string {
  const lines: string[] = [];
  if (raw.title) lines.push(`Case: ${raw.title}`);
  if (raw.petitioner || raw.respondent) {
    lines.push(`Parties: ${raw.petitioner ?? "Unknown"} v. ${raw.respondent ?? "Unknown"}`);
  }
  if (raw.decision_date) lines.push(`Decision date: ${raw.decision_date}`);
  if (raw.citation || raw.nc_display) {
    lines.push(`Citation: ${[raw.citation, raw.nc_display].filter(Boolean).join(" | ")}`);
  }
  if (raw.description && raw.description.trim()) {
    lines.push(`Summary: ${raw.description.trim()}`);
  }
  if (lines.length === 0) {
    lines.push(`Supreme Court judgment metadata record (${s3Key})`);
  }
  return lines.join("\n");
}

export function normalizeAwsScRecord(
  rawInput: unknown,
  context: {
    s3Key: string;
    year: number;
    rawArtifactSha256: string;
    retrievedAt: string;
    entry: DatasetEntry;
  },
): LegalDocument {
  const validatedKey = validateMetadataS3Key(context.s3Key);
  const parsed = awsScMetadataRecordSchema.parse(rawInput);
  const indexText = buildSummaryText(parsed, validatedKey);
  const sourceUrl = buildAllowedAwsScUrl(`/${validatedKey}`).toString();
  const sourcePdfUrl = buildValidatedPdfUrl(parsed.path ?? null, context.year);
  const sourceRecordId = (parsed.path && parsed.path.trim()) || validatedKey;

  const doc = {
    id: randomUUID(),
    sourceDataset: context.entry.id,
    sourceRevision: context.entry.revision ?? `s3-metadata-year-${context.year}`,
    sourceRecordId,
    title: parsed.title ?? (parsed.petitioner && parsed.respondent ? `${parsed.petitioner} v. ${parsed.respondent}` : null),
    indexText,
    fullText: null, // Metadata JSON does not carry full judgment text; keep fullText null.
    normalizedRecord: {
      ...parsed,
      _provenance: {
        awsRegistryUrl: AWS_SC_REGISTRY_URL,
        s3BucketArn: AWS_SC_BUCKET_ARN,
        s3Key: validatedKey,
        officialPortalUrl: SCI_PORTAL_URL,
        officialWebsitePolicyUrl: SCI_WEBSITE_POLICY_URL,
        rawArtifactSha256: context.rawArtifactSha256,
        retrievedAt: context.retrievedAt,
        upstreamSource: "eCourts / Supreme Court of India",
        republisher: "Dattam Labs",
      },
    },
    textHash: sha256Hex(indexText),
    textKind: "index_summary" as const,
    court: parsed.court?.trim() || "Supreme Court of India",
    jurisdiction: "India",
    dateDecided: parsed.decision_date?.trim() || null,
    dateIngested: context.retrievedAt,
    caseNumber: parsed.case_id?.trim() || null,
    judges: splitJudges(parsed.judge, parsed.author_judge),
    cnrNumber: normalizeCnr(parsed.cnr),
    sourceUrl,
    sourcePdfUrl,
    labelMethod: context.entry.labelMethod,
    verificationStatus: "unverified" as const,
    licenseReviewState: context.entry.licenseReviewState,
    license: context.entry.license,
  };

  return legalDocumentSchema.parse(doc);
}

function loadCheckpoint(checkpointPath: string, year: number): AcquisitionCheckpoint | null {
  if (!existsSync(checkpointPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(checkpointPath, "utf8")) as unknown;
    const result = acquisitionCheckpointSchema.safeParse(parsed);
    if (result.success && result.data.year === year && result.data.datasetId === AWS_SC_DATASET_ID) {
      return result.data;
    }
    return null;
  } catch {
    return null;
  }
}

export async function acquireAwsSupremeCourtSample(options: {
  year: number;
  maxRecords?: number;
  outputDir: string;
  resume?: boolean;
  transport?: HttpTransport;
  entryOverride?: DatasetEntry;
  operatorApproved?: boolean;
}): Promise<AwsScAcquisitionResult> {
  const year = validateAwsScYear(options.year);
  const maxRecords = validateMaxRecords(options.maxRecords ?? DEFAULT_SAMPLE_RECORDS);
  const transport = options.transport ?? defaultTransport;
  const entry = options.entryOverride ?? getDatasetEntry(AWS_SC_DATASET_ID);
  const operatorApproved = options.operatorApproved ?? (process.env.PLACEDON_DATASET_AWS_SC_INGEST_APPROVED === "true");

  const rights = evaluateDatasetRightsGate(entry, { operatorApproved });
  if (!rights.permitted || !entry) {
    return {
      status: "BLOCKED_BY_RIGHTS_GATE",
      datasetId: AWS_SC_DATASET_ID,
      year,
      rights,
      technicalAccessStatus: "UNPROBED",
      keysListed: 0,
      processedCount: 0,
      acceptedCount: 0,
      duplicateSourceIdCount: 0,
      duplicateTextHashCount: 0,
      duplicateCnrCandidateCount: 0,
      quarantinedLinesCount: 0,
      errors: [
        acquisitionErrorSchema.parse({
          code: rights.reason,
          key: null,
          message: `Ingestion blocked by legal rights gate (${rights.rightsStatus}: ${rights.reason}).`,
          retryable: false,
          occurredAt: new Date().toISOString(),
        }),
      ],
      documents: [],
      checkpointPath: null,
      silverPath: null,
    };
  }

  const probeResult = await probeAwsSupremeCourtConnectivity({ year, maxKeys: maxRecords, transport });
  if (probeResult.probe.technicalAccessStatus !== "PUBLIC_BUCKET_REACHABLE") {
    return {
      status: "FAILED",
      datasetId: entry.id,
      year,
      rights,
      technicalAccessStatus: probeResult.probe.technicalAccessStatus,
      keysListed: 0,
      processedCount: 0,
      acceptedCount: 0,
      duplicateSourceIdCount: 0,
      duplicateTextHashCount: 0,
      duplicateCnrCandidateCount: 0,
      quarantinedLinesCount: 0,
      errors: [
        acquisitionErrorSchema.parse({
          code: "CONNECTIVITY_FAILED",
          key: null,
          message: probeResult.probe.error ?? "Failed to list AWS Open Data bucket",
          retryable: true,
          occurredAt: new Date().toISOString(),
        }),
      ],
      documents: [],
      checkpointPath: null,
      silverPath: null,
    };
  }

  const rootDir = resolve(options.outputDir);
  const bronzeDir = join(rootDir, "bronze", `year=${year}`);
  const silverDir = join(rootDir, "silver");
  const silverPath = join(silverDir, "documents.jsonl");
  const checkpointPath = join(silverDir, `checkpoint.${year}.json`);

  const seenSourceIds = new Set<string>();
  const seenTextHashes = new Set<string>();
  const seenCnrs = new Set<string>();
  const completedKeys = new Set<string>();
  const documents: LegalDocument[] = [];
  let quarantinedLinesCount = 0;

  if (options.resume) {
    const recovered = recoverJsonlDocuments(silverPath);
    quarantinedLinesCount = recovered.quarantinedLines.length;
    for (const doc of recovered.documents) {
      documents.push(doc);
      seenSourceIds.add(doc.sourceRecordId);
      seenTextHashes.add(doc.textHash);
      if (doc.cnrNumber) seenCnrs.add(doc.cnrNumber);
      const prov = (doc.normalizedRecord as { _provenance?: { s3Key?: string } } | null)?._provenance;
      if (prov?.s3Key) completedKeys.add(prov.s3Key);
    }
    const ck = loadCheckpoint(checkpointPath, year);
    if (ck) {
      for (const k of ck.completedKeys) completedKeys.add(k);
    }
  }

  const candidateKeys = probeResult.probe.listedKeys.slice(0, maxRecords);
  let processedCount = 0;
  let duplicateSourceIdCount = 0;
  let duplicateTextHashCount = 0;
  let duplicateCnrCandidateCount = 0;
  const errors: AcquisitionError[] = [];

  for (const key of candidateKeys) {
    if (completedKeys.has(key)) continue;
    processedCount++;
    try {
      const validatedKey = validateMetadataS3Key(key);
      const objectUrl = buildAllowedAwsScUrl(`/${validatedKey}`);
      const res = await fetchBoundedWithRetry(objectUrl, "application/json", transport);
      const rawArtifactSha256 = sha256Hex(res.bytes);
      const safeFilename = basename(validatedKey).replace(/[^A-Za-z0-9_.-]/g, "_");
      atomicWriteFileSync(join(bronzeDir, safeFilename), res.bytes);

      const rawJson: unknown = JSON.parse(res.text);
      const doc = normalizeAwsScRecord(rawJson, {
        s3Key: validatedKey,
        year,
        rawArtifactSha256,
        retrievedAt: new Date().toISOString(),
        entry,
      });

      if (seenSourceIds.has(doc.sourceRecordId)) {
        duplicateSourceIdCount++;
        completedKeys.add(validatedKey);
      } else if (seenTextHashes.has(doc.textHash)) {
        duplicateTextHashCount++;
        completedKeys.add(validatedKey);
      } else {
        if (doc.cnrNumber) {
          if (seenCnrs.has(doc.cnrNumber)) duplicateCnrCandidateCount++;
          seenCnrs.add(doc.cnrNumber);
        }
        seenSourceIds.add(doc.sourceRecordId);
        seenTextHashes.add(doc.textHash);
        appendLineDurable(silverPath, JSON.stringify(doc));
        documents.push(doc);
        completedKeys.add(validatedKey);
      }
    } catch (error) {
      const err = error instanceof Error ? error : new Error("AWS_SC_ITEM_FAILED");
      const retryable = Boolean((err as { retryable?: boolean }).retryable);
      errors.push(
        acquisitionErrorSchema.parse({
          code: err.message.slice(0, 120) || "AWS_SC_ITEM_FAILED",
          key,
          message: err.message,
          retryable,
          occurredAt: new Date().toISOString(),
        }),
      );
    }

    const checkpoint = acquisitionCheckpointSchema.parse({
      datasetId: entry.id,
      year,
      completedKeys: [...completedKeys],
      acceptedCount: documents.length,
      duplicateSourceIdCount,
      duplicateTextHashCount,
      duplicateCnrCandidateCount,
      errorCount: errors.length,
      updatedAt: new Date().toISOString(),
    });
    atomicWriteFileSync(checkpointPath, JSON.stringify(checkpoint, null, 2) + "\n");
  }

  const status = errors.length === 0
    ? "COMPLETED"
    : documents.length > 0
      ? "PARTIAL"
      : "FAILED";

  return {
    status,
    datasetId: entry.id,
    year,
    rights,
    technicalAccessStatus: probeResult.probe.technicalAccessStatus,
    keysListed: candidateKeys.length,
    processedCount,
    acceptedCount: documents.length,
    duplicateSourceIdCount,
    duplicateTextHashCount,
    duplicateCnrCandidateCount,
    quarantinedLinesCount,
    errors,
    documents,
    checkpointPath,
    silverPath,
  };
}
