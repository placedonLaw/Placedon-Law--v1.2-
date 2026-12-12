import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  acquireAwsSupremeCourtSample,
  AWS_SC_BUCKET_HOST,
  AWS_SC_DATASET_ID,
  buildAllowedAwsScUrl,
  evaluateDatasetRightsGate,
  getDatasetEntry,
  normalizeAwsScRecord,
  normalizeCnr,
  probeAwsSupremeCourtConnectivity,
  recoverJsonlDocuments,
  validateAwsScYear,
  validateMaxRecords,
  validateMetadataS3Key,
  type DatasetEntry,
  type HttpResponseLike,
  type HttpTransport,
} from "../legalDatasets.service.js";

function makeResponse(status: number, bodyText: string, contentLength?: number): HttpResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name: string) {
        if (name.toLowerCase() === "content-length" && contentLength !== undefined) {
          return String(contentLength);
        }
        return null;
      },
    },
    async text() {
      return bodyText;
    },
  };
}

function makeListXml(keys: string[]): string {
  const contents = keys.map((k) => `<Contents><Key>${k}</Key><Size>1024</Size></Contents>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>indian-supreme-court-judgments</Name>${contents}</ListBucketResult>`;
}

const APPROVED_TEST_ENTRY: DatasetEntry = {
  id: AWS_SC_DATASET_ID,
  repoUrl: "https://registry.opendata.aws/indian-supreme-court-judgments/",
  revision: "test-rev-2026-12",
  license: "CC-BY-4.0 (test-approved override)",
  licenseReviewState: "VERIFIED_PERMITTED",
  upstreamLicense: "Test approved",
  attributionRequired: true,
  labelMethod: "rule_based",
  provenance: "Synthetic test fixture",
  schemaMapping: { sourceRecordId: "path", indexText: "description" },
  lastValidated: "2026-12-12",
};

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "placedon-aws-sc-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("awsSupremeCourt connector — rights gate & security bounds", () => {
  it("separates rights status from connectivity and blocks ingestion when UNVERIFIED", async () => {
    const outDir = makeTempDir();
    let transportCalled = false;
    const transport: HttpTransport = async () => {
      transportCalled = true;
      return makeResponse(200, makeListXml(["metadata/json/year=2024/2024_1_1_EN.json"]));
    };

    const probe = await probeAwsSupremeCourtConnectivity({ year: 2024, maxKeys: 2, transport });
    expect(probe.technicalAccessStatus).toBe("PUBLIC_BUCKET_REACHABLE");
    expect(probe.rights.permitted).toBe(false);
    expect(probe.rights.rightsStatus).toBe("UNVERIFIED");
    expect(probe.probe.listedKeys).toEqual(["metadata/json/year=2024/2024_1_1_EN.json"]);

    transportCalled = false;
    const acq = await acquireAwsSupremeCourtSample({
      year: 2024,
      maxRecords: 2,
      outputDir: outDir,
      transport,
      operatorApproved: true, // Even with operator flag, UNVERIFIED registry entry blocks ingestion.
    });
    expect(acq.status).toBe("BLOCKED_BY_RIGHTS_GATE");
    expect(acq.rights.reason).toBe("RIGHTS_UNVERIFIED_INGESTION_BLOCKED");
    expect(acq.acceptedCount).toBe(0);
    expect(transportCalled).toBe(false);
  });

  it("blocks ingestion even for VERIFIED_PERMITTED entry when operatorApproved is false", async () => {
    const evalResult = evaluateDatasetRightsGate(APPROVED_TEST_ENTRY, { operatorApproved: false });
    expect(evalResult.permitted).toBe(false);
    expect(evalResult.reason).toBe("OPERATOR_INGESTION_APPROVAL_REQUIRED");

    const acq = await acquireAwsSupremeCourtSample({
      year: 2024,
      maxRecords: 2,
      outputDir: makeTempDir(),
      entryOverride: APPROVED_TEST_ENTRY,
      operatorApproved: false,
    });
    expect(acq.status).toBe("BLOCKED_BY_RIGHTS_GATE");
    expect(acq.acceptedCount).toBe(0);
  });

  it("rejects out-of-range years, oversized sample bounds, disallowed URLs, and non-metadata keys", () => {
    expect(() => validateAwsScYear(1949)).toThrow();
    expect(() => validateAwsScYear(2027)).toThrow();
    expect(() => validateMaxRecords(0)).toThrow();
    expect(() => validateMaxRecords(51)).toThrow();

    expect(() => buildAllowedAwsScUrl("https://indian-high-court-judgments.s3.ap-south-1.amazonaws.com/x")).toThrow();
    expect(() => buildAllowedAwsScUrl("http://indian-supreme-court-judgments.s3.ap-south-1.amazonaws.com/x")).toThrow();
    expect(() => buildAllowedAwsScUrl("https://user:pass@indian-supreme-court-judgments.s3.ap-south-1.amazonaws.com/x")).toThrow();

    expect(() => validateMetadataS3Key("data/tar/year=2024/english/english.tar")).toThrow();
    expect(() => validateMetadataS3Key("metadata/json/year=2024/../../etc/passwd.json")).toThrow();
    expect(validateMetadataS3Key("metadata/json/year=2024/2024_1_10_20.json")).toBe(
      "metadata/json/year=2024/2024_1_10_20.json",
    );
  });

  it("reports BLOCKED / UNREACHABLE connectivity states cleanly on probe errors", async () => {
    const blocked = await probeAwsSupremeCourtConnectivity({
      year: 2024,
      transport: async () => makeResponse(403, "<Error>AccessDenied</Error>"),
    });
    expect(blocked.technicalAccessStatus).toBe("BLOCKED");
    expect(blocked.probe.httpStatus).toBe(403);

    const unreachable = await probeAwsSupremeCourtConnectivity({
      year: 2024,
      transport: async () => {
        throw new Error("ECONNREFUSED");
      },
    });
    expect(unreachable.technicalAccessStatus).toBe("UNREACHABLE");
    expect(unreachable.probe.error).toContain("ECONNREFUSED");
  });
});

describe("awsSupremeCourt connector — normalization, dedup, bounded acquisition & recovery", () => {
  it("normalizes AWS SC metadata preserving provenance, checksums, and index_summary textKind", () => {
    const raw = {
      title: "ABC Corp Ltd. v. Union of India",
      petitioner: "ABC Corp Ltd.",
      respondent: "Union of India",
      description: "Appeal concerning s.7 IBC admission threshold and limitation.",
      judge: "Justice A, Justice B",
      author_judge: "Justice A",
      citation: "2024 INSC 120",
      case_id: "CA/1234/2024",
      cnr: "SCIN010001232024_1_2024-02-10",
      decision_date: "2024-02-10",
      court: "Supreme Court of India",
      path: "2024_1_120_135",
      year: 2024,
    };
    const rawHash = createHash("sha256").update(JSON.stringify(raw)).digest("hex");
    const doc = normalizeAwsScRecord(raw, {
      s3Key: "metadata/json/year=2024/2024_1_120_135.json",
      year: 2024,
      rawArtifactSha256: rawHash,
      retrievedAt: "2026-12-12T00:00:00.000Z",
      entry: getDatasetEntry(AWS_SC_DATASET_ID)!,
    });

    expect(doc.textKind).toBe("index_summary");
    expect(doc.fullText).toBeNull();
    expect(doc.indexText).toContain("ABC Corp Ltd. v. Union of India");
    expect(doc.cnrNumber).toBe("SCIN010001232024");
    expect(doc.judges).toEqual(["Justice A", "Justice B"]);
    expect(doc.sourceUrl).toBe(`https://${AWS_SC_BUCKET_HOST}/metadata/json/year=2024/2024_1_120_135.json`);
    expect(doc.sourcePdfUrl).toBe(`https://${AWS_SC_BUCKET_HOST}/data/pdf/year=2024/english/2024_1_120_135_EN.pdf`);
    expect(doc.licenseReviewState).toBe("UNVERIFIED");
    expect((doc.normalizedRecord as { _provenance: { rawArtifactSha256: string } })._provenance.rawArtifactSha256).toBe(rawHash);
    expect(normalizeCnr(" hc_cnr_123_2_2023-05-01 ")).toBe("HC_CNR_123");
  });

  it("acquires bounded sample, retries transient 503, deduplicates, records bad rows, and recovers interrupted JSONL", async () => {
    const outDir = makeTempDir();
    const keys = [
      "metadata/json/year=2024/case_1.json",
      "metadata/json/year=2024/case_2_dup_path.json",
      "metadata/json/year=2024/case_3_bad_json.json",
      "metadata/json/year=2024/case_4_retry.json",
    ];
    let retryCalls = 0;

    const fixtures: Record<string, () => HttpResponseLike> = {
      [`https://${AWS_SC_BUCKET_HOST}/?list-type=2&prefix=metadata%2Fjson%2Fyear%3D2024%2F&max-keys=10`]: () =>
        makeResponse(200, makeListXml(keys)),
      [`https://${AWS_SC_BUCKET_HOST}/metadata/json/year=2024/case_1.json`]: () =>
        makeResponse(200, JSON.stringify({
          title: "Case One",
          description: "Unique summary one for s.184 disclosure",
          path: "2024_1_1_10",
          cnr: "SCIN010000012024",
          decision_date: "2024-01-10",
        })),
      [`https://${AWS_SC_BUCKET_HOST}/metadata/json/year=2024/case_2_dup_path.json`]: () =>
        makeResponse(200, JSON.stringify({
          title: "Case One Duplicate",
          description: "Unique summary one for s.184 disclosure",
          path: "2024_1_1_10", // Same sourceRecordId as case_1
          cnr: "SCIN010000012024",
        })),
      [`https://${AWS_SC_BUCKET_HOST}/metadata/json/year=2024/case_3_bad_json.json`]: () =>
        makeResponse(200, "{corrupt json"),
      [`https://${AWS_SC_BUCKET_HOST}/metadata/json/year=2024/case_4_retry.json`]: () => {
        retryCalls++;
        if (retryCalls === 1) return makeResponse(503, "Service Unavailable");
        return makeResponse(200, JSON.stringify({
          title: "Case Four",
          description: "Unique summary four after transient retry",
          path: "2024_1_20_30",
          cnr: "SCIN010000042024",
          decision_date: "2024-03-15",
        }));
      },
    };

    const transport: HttpTransport = async (url) => {
      const fn = fixtures[url];
      if (!fn) return makeResponse(404, "NotFound");
      return fn();
    };

    const firstRun = await acquireAwsSupremeCourtSample({
      year: 2024,
      maxRecords: 10,
      outputDir: outDir,
      transport,
      entryOverride: APPROVED_TEST_ENTRY,
      operatorApproved: true,
    });

    expect(firstRun.status).toBe("PARTIAL");
    expect(firstRun.acceptedCount).toBe(2);
    expect(firstRun.duplicateSourceIdCount).toBe(1);
    expect(firstRun.errors.length).toBe(1);
    expect(retryCalls).toBe(2);

    // Simulate a crash leaving a truncated trailing line in Silver JSONL
    const silverPath = firstRun.silverPath!;
    const originalContent = readFileSync(silverPath, "utf8");
    writeFileSync(silverPath, originalContent + "{\"id\":\"truncated-crash-line", "utf8");

    const recovered = recoverJsonlDocuments(silverPath);
    expect(recovered.documents.length).toBe(2);
    expect(recovered.quarantinedLines.length).toBe(1);

    // Resume after bad row fixed + new key added; completed keys must NOT re-ingest
    const keysRound2 = [...keys, "metadata/json/year=2024/case_5_new.json"];
    fixtures[`https://${AWS_SC_BUCKET_HOST}/?list-type=2&prefix=metadata%2Fjson%2Fyear%3D2024%2F&max-keys=10`] = () =>
      makeResponse(200, makeListXml(keysRound2));
    fixtures[`https://${AWS_SC_BUCKET_HOST}/metadata/json/year=2024/case_3_bad_json.json`] = () =>
      makeResponse(200, JSON.stringify({
        title: "Case Three Repaired",
        description: "Recovered summary three",
        path: "2024_1_11_15",
      }));
    fixtures[`https://${AWS_SC_BUCKET_HOST}/metadata/json/year=2024/case_5_new.json`] = () =>
      makeResponse(200, JSON.stringify({
        title: "Case Five",
        description: "New summary five",
        path: "2024_1_40_50",
      }));

    const resumed = await acquireAwsSupremeCourtSample({
      year: 2024,
      maxRecords: 10,
      outputDir: outDir,
      resume: true,
      transport,
      entryOverride: APPROVED_TEST_ENTRY,
      operatorApproved: true,
    });

    expect(resumed.status).toBe("COMPLETED");
    expect(resumed.acceptedCount).toBe(4);
    expect(resumed.processedCount).toBe(2); // Only case_3_bad_json and case_5_new
  });
});
