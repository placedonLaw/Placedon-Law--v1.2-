import test from "node:test";
import assert from "node:assert/strict";
import { simulateDocumentWorkload } from "./document-workload-simulation.mjs";

test("models 10 users, 50 files and 40,000 pages without allocating page text", () => {
  const result = simulateDocumentWorkload({ files: 50, pages: 40_000, users: 10 });
  assert.equal(result.classification, "SYNTHETIC_MODEL_NOT_LIVE_LOAD_TEST");
  assert.deepEqual(
    { users: result.workload.users, files: result.workload.files, pages: result.workload.pages },
    { users: 10, files: 50, pages: 40_000 },
  );
  assert.equal(result.workload.acceptedUploadManifestByCurrentLimits, true);
  assert.equal(result.guardrails.modeledRequestReplayAcceptedTwice, false);
  assert.equal(result.guardrails.modeledCrossTenantReadAllowed, false);
  assert.equal(result.guardrails.unverifiedScannedPagesPresentedAsReadable, false);
  assert.equal(result.reviewModel.rowsOverEstimatedContext, 50);
  assert.equal(result.guardrails.statuses.PARTIAL_TEXT_OCR_NEEDED, 50);
  assert.equal(result.queueModel.estimatedParserCompletion, "69.3 min");
});

test("fails closed when the manifest exceeds the source upload file count", () => {
  assert.throws(
    () => simulateDocumentWorkload({ files: 51, pages: 40_000 }),
    /upload session maximum/,
  );
});

test("models parser-slot scaling as an assumption without implying measured throughput", () => {
  const serial = simulateDocumentWorkload({ files: 50, pages: 40_000, users: 10, parserSlots: 1 });
  const parallel = simulateDocumentWorkload({ files: 50, pages: 40_000, users: 10, parserSlots: 2 });
  assert.equal(serial.queueModel.estimatedParserCompletion, "69.3 min");
  assert.equal(parallel.queueModel.estimatedParserCompletion, "34.7 min");
  assert.match(parallel.queueModel.parserDurationAssumption, /not benchmarked/);
});

test("reports per-file text-limit violations rather than pretending they are ready", () => {
  const result = simulateDocumentWorkload({
    files: 20,
    pages: 40_000,
    charsPerTextPage: 20_000,
    scannedPercent: 0,
  });
  assert.ok(result.workload.filesOverTextLimit.length > 0);
  assert.ok(result.guardrails.statuses.REJECTED_TEXT_BYTES > 0);
});

test("does not report a manifest valid when one file exceeds the per-file byte limit", () => {
  const result = simulateDocumentWorkload({ files: 1, pages: 800, avgFileMiB: 150 });
  assert.equal(result.workload.allFilesUnderPerFileByteLimit, false);
  assert.equal(result.workload.aggregateBatchUnderByteLimit, true);
  assert.equal(result.workload.acceptedUploadManifestByCurrentLimits, false);
});

test("rejects invalid workload settings instead of producing misleading metrics", () => {
  assert.throws(() => simulateDocumentWorkload({ files: 2.5 }), /positive integer/);
  assert.throws(() => simulateDocumentWorkload({ pages: 40_000.5 }), /positive integer/);
  assert.throws(() => simulateDocumentWorkload({ retryFiles: -1 }), /non-negative integer/);
  assert.throws(() => simulateDocumentWorkload({ scannedPercent: 101 }), /between 0 and 100/);
  assert.throws(() => simulateDocumentWorkload({ avgFileMiB: 0 }), /avgFileMiB must be positive/);
});
