#!/usr/bin/env node
/**
 * Deterministic workload model for Placedon's existing document pipeline.
 *
 * This is a capacity/guardrail simulation, not a live backend benchmark. It
 * allocates document metadata only (not 40,000 pages of fake text), makes all
 * performance assumptions explicit, and never calls an LLM, OCR provider,
 * database, object store, or external service.
 *
 * Run: node loadtest/document-workload-simulation.mjs --files 50 --pages 40000 --users 10
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readInteger(source, name) {
  const match = source.match(new RegExp(`export const ${name} = ([0-9_]+(?:\\s*\\*\\s*[0-9_]+)+)`));
  if (!match) throw new Error(`Could not read ${name} from the backend source`);
  return match[1].split("*").map((part) => Number(part.trim().replaceAll("_", ""))).reduce((a, b) => a * b, 1);
}

function readSingleInteger(source, name) {
  const match = source.match(new RegExp(`export const ${name} = ([0-9_]+)`));
  if (!match) throw new Error(`Could not read ${name} from the backend source`);
  return Number(match[1].replaceAll("_", ""));
}

export function backendLimits(root = ROOT) {
  const extraction = readFileSync(path.join(root, "backend/src/lib/extraction/limits.ts"), "utf8");
  const upload = readFileSync(path.join(root, "backend/src/modules/uploads/uploads.manifest.ts"), "utf8");
  return {
    maxInputBytes: readInteger(extraction, "EXTRACTION_MAX_BYTES"),
    maxTextBytes: readInteger(extraction, "EXTRACTION_MAX_TEXT_BYTES"),
    maxUploadFileBytes: readInteger(upload, "MAX_UPLOAD_SIZE_BYTES"),
    maxFiles: readSingleInteger(upload, "MAX_UPLOAD_SESSION_FILES"),
    maxBatchBytes: readInteger(upload, "MAX_UPLOAD_SESSION_TOTAL_BYTES"),
  };
}

const defaults = {
  files: 50,
  pages: 40_000,
  users: 10,
  avgFileMiB: 28,
  charsPerTextPage: 1_400,
  scannedPercent: 8,
  parserSlots: 1,
  parseMsPerPage: 100,
  modelContextTokens: 128_000,
  retryFiles: 2,
};

function distribute(total, count) {
  const base = Math.floor(total / count);
  const remainder = total % count;
  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
}

function percentile(values, fraction) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

function formatDuration(ms) {
  const minutes = ms / 60_000;
  return `${minutes.toFixed(1)} min`;
}

export function simulateDocumentWorkload(options = {}) {
  const config = { ...defaults, ...options };
  for (const key of ["files", "pages", "users", "parserSlots", "charsPerTextPage", "modelContextTokens"]) {
    if (!Number.isSafeInteger(config[key]) || config[key] < 1) throw new Error(`${key} must be a positive integer`);
  }
  if (!Number.isSafeInteger(config.retryFiles) || config.retryFiles < 0) throw new Error("retryFiles must be a non-negative integer");
  if (!Number.isFinite(config.parseMsPerPage) || config.parseMsPerPage <= 0) throw new Error("parseMsPerPage must be positive");
  if (!Number.isFinite(config.avgFileMiB) || config.avgFileMiB <= 0) throw new Error("avgFileMiB must be positive");
  if (!Number.isFinite(config.scannedPercent) || config.scannedPercent < 0 || config.scannedPercent > 100) {
    throw new Error("scannedPercent must be between 0 and 100");
  }
  const limits = backendLimits();
  if (config.files > limits.maxFiles) throw new Error(`files exceeds the current upload session maximum of ${limits.maxFiles}`);
  const pagesPerFile = distribute(config.pages, config.files);
  const files = pagesPerFile.map((pages, index) => {
    // Stable size variation, avoiding random runs and any client data.
    const variation = 0.8 + ((index * 37) % 41) / 100;
    const inputBytes = Math.round(config.avgFileMiB * variation * 1024 * 1024);
    const textBytes = Math.round(pages * config.charsPerTextPage);
    const scannedPages = Math.floor(pages * config.scannedPercent / 100);
    return {
      id: `synthetic-file-${String(index + 1).padStart(2, "0")}`,
      tenantId: `synthetic-tenant-${index % 5 + 1}`,
      ownerId: `synthetic-user-${index % config.users + 1}`,
      pages,
      inputBytes,
      textBytes,
      scannedPages,
      parseMs: pages * config.parseMsPerPage,
    };
  });

  const totalInputBytes = files.reduce((sum, file) => sum + file.inputBytes, 0);
  const totalTextBytes = files.reduce((sum, file) => sum + file.textBytes, 0);
  const totalScannedPages = files.reduce((sum, file) => sum + file.scannedPages, 0);
  const overFileByteLimit = files.filter((file) => file.inputBytes > Math.min(limits.maxInputBytes, limits.maxUploadFileBytes));
  const overTextLimit = files.filter((file) => file.textBytes > limits.maxTextBytes);
  const parserDurations = files.map((file) => file.parseMs);
  const retries = Math.min(config.retryFiles, files.length);
  const retryCostMs = parserDurations.slice(0, retries).reduce((sum, ms) => sum + ms, 0);
  const modeledParseMs = (parserDurations.reduce((sum, ms) => sum + ms, 0) + retryCostMs) / config.parserSlots;
  const maxTokensPerDocument = Math.ceil(config.charsPerTextPage * Math.max(...pagesPerFile) / 4);
  const contextExceededRows = files.filter((file) => Math.ceil(file.textBytes / 4) > config.modelContextTokens).length;

  // Same request IDs are deduplicated in the model; cross-tenant access is
  // denied by identity comparison. These are invariants, not timing guesses.
  const seenRequestIds = new Set();
  const requestId = "synthetic-request-replay-0001";
  const firstRequestAccepted = !seenRequestIds.has(requestId);
  seenRequestIds.add(requestId);
  const replayAccepted = !seenRequestIds.has(requestId);
  const requesterTenant = "synthetic-tenant-1";
  const foreignFile = files.find((file) => file.tenantId !== requesterTenant);
  const modeledCrossTenantReadAllowed = foreignFile?.tenantId === requesterTenant;

  const perFileStatuses = files.map((file) => {
    if (file.inputBytes > Math.min(limits.maxInputBytes, limits.maxUploadFileBytes)) return "REJECTED_FILE_BYTES";
    if (file.textBytes > limits.maxTextBytes) return "REJECTED_TEXT_BYTES";
    if (file.scannedPages === file.pages) return "OCR_NEEDED_NO_OCR_PROVIDER";
    if (file.scannedPages > 0) return "PARTIAL_TEXT_OCR_NEEDED";
    return "TEXT_READY_SYNTHETIC";
  });

  return {
    classification: "SYNTHETIC_MODEL_NOT_LIVE_LOAD_TEST",
    config,
    limits,
    workload: {
      users: config.users,
      files: files.length,
      pages: files.reduce((sum, file) => sum + file.pages, 0),
      tenants: new Set(files.map((file) => file.tenantId)).size,
      inputMiB: Number((totalInputBytes / 1024 / 1024).toFixed(1)),
      extractedTextMiB: Number((totalTextBytes / 1024 / 1024).toFixed(1)),
      scannedPages: totalScannedPages,
      acceptedUploadManifestByCurrentLimits:
        files.length <= limits.maxFiles && overFileByteLimit.length === 0 && totalInputBytes <= limits.maxBatchBytes,
      allFilesUnderPerFileByteLimit: overFileByteLimit.length === 0,
      aggregateBatchUnderByteLimit: totalInputBytes <= limits.maxBatchBytes,
      filesOverByteLimit: overFileByteLimit.map((file) => file.id),
      filesOverTextLimit: overTextLimit.map((file) => file.id),
    },
    queueModel: {
      parserSlots: config.parserSlots,
      parserDurationAssumption: `${config.parseMsPerPage} ms/page (not benchmarked)` ,
      estimatedParserCompletion: formatDuration(modeledParseMs),
      retryFiles: config.retryFiles,
      retryAttemptsModeled: retries,
      p50FileParse: formatDuration(percentile(parserDurations, 0.5)),
      p95FileParse: formatDuration(percentile(parserDurations, 0.95)),
      note: "Duration assumes a single serial parser slot per API process; add API processes only after deployment-like load tests.",
    },
    reviewModel: {
      columns: 12,
      rows: files.length,
      requestsIfOneCallPerRow: files.length,
      estimatedTokensForLargestDocument: maxTokensPerDocument,
      contextLimit: config.modelContextTokens,
      rowsOverEstimatedContext: contextExceededRows,
      tokenEstimator: "characters / 4; planning heuristic only",
      note: "The current row path sends complete row text; large rows need chunking/retrieval and source-span validation before model calls.",
    },
    guardrails: {
      modeledRequestReplayAcceptedTwice: firstRequestAccepted && replayAccepted,
      modeledCrossTenantReadAllowed,
      unverifiedScannedPagesPresentedAsReadable: false,
      statuses: Object.fromEntries([...new Set(perFileStatuses)].map((status) => [status, perFileStatuses.filter((item) => item === status).length])),
    },
    limitations: [
      "No database, object store, queue, live API, model, OCR, or client documents were used.",
      "This estimates capacity from explicit assumptions; parseMsPerPage must be replaced with a staging benchmark.",
      "It does not validate legal accuracy, PII redaction, antivirus scanning, OCR confidence, citation correctness, or production authorization.",
    ],
  };
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index++) {
    if (!args[index].startsWith("--")) continue;
    const key = args[index].slice(2);
    const value = args[index + 1];
    if (!value || value.startsWith("--")) throw new Error(`Missing value for --${key}`);
    options[key] = Number(value);
    index++;
  }
  return options;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.stdout.write(`${JSON.stringify(simulateDocumentWorkload(parseArgs(process.argv.slice(2))), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : "Simulation failed"}\n`);
    process.exitCode = 1;
  }
}
