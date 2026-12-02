import { describe, expect, it, vi } from "vitest";
import {
  createLegalResearchGenerator,
  resolveLegalResearchModelRoute,
} from "../legalResearch.model";
import type { RetrievedLegalPassage } from "../legalResearch.policy";

const passage: RetrievedLegalPassage = {
  id: "passage-1",
  sourceId: "in.companies_act_2013",
  sourceVersion: "mca-2026-12-02",
  text: "The company shall hold at least four board meetings every year.",
  authorizedForRequest: true,
};

const approvedEnv = {
  PLACEDON_LEGAL_MODEL_APPROVED: "true",
  PLACEDON_LEGAL_MODEL_REGION: "ap-south-2",
  PLACEDON_LEGAL_MODEL_ID: "ollama/qwen3:4b-instruct-2507-q4_K_M",
  OLLAMA_BASE_URL: "http://127.0.0.1:11434/v1",
};

describe("native legal model adapter", () => {
  it("keeps Ollama blocked until deployment-owned Hyderabad residency is verified", () => {
    expect(resolveLegalResearchModelRoute({})).toEqual({ approved: false, region: null, modelId: null });
    expect(resolveLegalResearchModelRoute(approvedEnv).approved).toBe(false);
    expect(resolveLegalResearchModelRoute({ ...approvedEnv, PLACEDON_LEGAL_MODEL_REGION: "ap-south-1" }).approved).toBe(false);
    expect(resolveLegalResearchModelRoute({ ...approvedEnv, OLLAMA_BASE_URL: "https://model.ap-south-2.compute.internal/v1" }).approved).toBe(false);
    expect(resolveLegalResearchModelRoute({ ...approvedEnv, NODE_ENV: "production" }).approved).toBe(false);
  });

  it("sends only bounded authorized passages to the configured model and accepts exact evidence quotes", async () => {
    const generateText = vi.fn(async ({ model, user }: { model: string; user: string }) => {
      expect(model).toBe(approvedEnv.PLACEDON_LEGAL_MODEL_ID);
      expect(user).toContain(passage.text);
      return JSON.stringify({ claims: [{
        text: "The Act requires at least four board meetings per year.",
        citations: [{ passageId: passage.id, quote: "at least four board meetings every year" }],
      }] });
    });
    const generate = createLegalResearchGenerator({
      env: approvedEnv,
      generateText: generateText as never,
      resolveRoute: () => ({ approved: true, region: "ap-south-2", modelId: approvedEnv.PLACEDON_LEGAL_MODEL_ID }),
    });

    await expect(generate({ question: "How many meetings?", passages: [passage] })).resolves.toEqual([
      {
        text: "The Act requires at least four board meetings per year.",
        citations: [{ passageId: passage.id, quote: "at least four board meetings every year" }],
      },
    ]);
    expect(generateText).toHaveBeenCalledTimes(1);
  });

  it("does not call the model for unapproved routes, unauthorized evidence, or oversized evidence", async () => {
    const generateText = vi.fn(async () => "{}");
    const generate = createLegalResearchGenerator({ env: {}, generateText: generateText as never });

    await expect(generate({ question: "q", passages: [passage] })).rejects.toThrow(/not approved/i);
    const wrongRegion = createLegalResearchGenerator({
      env: { ...approvedEnv, PLACEDON_LEGAL_MODEL_REGION: "ap-south-1" },
      generateText: generateText as never,
    });
    await expect(wrongRegion({ question: "q", passages: [passage] })).rejects.toThrow(/not approved/i);
    const enabled = createLegalResearchGenerator({
      env: approvedEnv,
      generateText: generateText as never,
      resolveRoute: () => ({ approved: true, region: "ap-south-2", modelId: approvedEnv.PLACEDON_LEGAL_MODEL_ID }),
    });
    await expect(enabled({ question: "q", passages: [{ ...passage, authorizedForRequest: false }] })).rejects.toThrow(/unauthorized/i);
    await expect(enabled({ question: "q", passages: [{ ...passage, text: "x".repeat(48_001) }] })).rejects.toThrow(/context bound/i);
    expect(generateText).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON, schema drift, and fabricated citation quotes", async () => {
    const testRoute = () => ({ approved: true, region: "ap-south-2", modelId: approvedEnv.PLACEDON_LEGAL_MODEL_ID });
    const malformed = createLegalResearchGenerator({ env: approvedEnv, resolveRoute: testRoute, generateText: vi.fn(async () => "not json") as never });
    await expect(malformed({ question: "q", passages: [passage] })).rejects.toThrow(/invalid structured output/i);

    const fabricated = createLegalResearchGenerator({
      env: approvedEnv,
      resolveRoute: testRoute,
      generateText: vi.fn(async () => JSON.stringify({ claims: [{
        text: "Unsupported claim.",
        citations: [{ passageId: passage.id, quote: "a made-up quote" }],
      }] })) as never,
    });
    await expect(fabricated({ question: "q", passages: [passage] })).rejects.toThrow(/did not match/i);
  });
});
