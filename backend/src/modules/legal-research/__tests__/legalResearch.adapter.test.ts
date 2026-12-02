import { describe, it, expect } from "vitest";
import { extractPassagesFromUpstream } from "../legalResearch.adapter";

describe("extractPassagesFromUpstream", () => {
  it("extracts passages from envelope.passages", () => {
    const result = extractPassagesFromUpstream({
      conversation_id: "conv-1",
      envelope: {
        status: "ANSWERED",
        passages: [
          { id: "p1", source_id: "in.companies_act_2013", source_version: "2013-v1", text: "Section 149(1)...", authorized: true },
        ],
      },
    });
    expect(result).toEqual([
      { id: "p1", sourceId: "in.companies_act_2013", sourceVersion: "2013-v1", text: "Section 149(1)...", authorizedForRequest: true },
    ]);
  });

  it("extracts passages from envelope.evidence.passages", () => {
    const result = extractPassagesFromUpstream({
      envelope: {
        evidence: {
          passages: [
            { id: "p2", source_id: "in.supreme_court", source_version: "2024-01", text: "The court held...", authorized: true },
          ],
        },
      },
    });
    expect(result).toHaveLength(1);
    expect(result[0].sourceId).toBe("in.supreme_court");
  });

  it("returns empty array when no passages present", () => {
    expect(extractPassagesFromUpstream({ conversation_id: "conv-1", run_id: "run-1" })).toEqual([]);
  });

  it("filters out malformed passages", () => {
    const result = extractPassagesFromUpstream({
      envelope: {
        passages: [
          { id: "p1", source_id: "in.companies_act_2013", source_version: "v1", text: "valid", authorized: true },
          { id: 123, source_id: "bad", source_version: "v1", text: "invalid id type", authorized: true },
          "not an object",
        ],
      },
    });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("p1");
  });
});
