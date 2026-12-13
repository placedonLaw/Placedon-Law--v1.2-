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
  PLACEDON_LEGAL_MODEL_PROVIDER: "bedrock",
  PLACEDON_LEGAL_MODEL_REGION: "ap-south-2",
  PLACEDON_LEGAL_BEDROCK_MODEL: "anthropic.claude-sonnet-4-6",
  AWS_BEARER_TOKEN_BEDROCK: "test-token",
  BEDROCK_AWS_REGION: "ap-south-2",
};

describe("resolveLegalResearchModelRoute — explicit Hyderabad Bedrock approval", () => {
  it("returns not approved when no API keys are configured", () => {
    expect(resolveLegalResearchModelRoute({})).toEqual({ approved: false, region: null, modelId: null });
  });

  it("approves only an explicitly approved direct Bedrock model in Hyderabad", () => {
    const route = resolveLegalResearchModelRoute(approvedEnv);
    expect(route.approved).toBe(true);
    expect(route.modelId).toBe(approvedEnv.PLACEDON_LEGAL_BEDROCK_MODEL);
    expect(route.provider).toBe("bedrock");
  });

  it("does not treat direct Gemini or Mistral keys as Hyderabad residency approval", () => {
    for (const env of [{ GEMINI_API_KEY: "g-test" }, { MISTRAL_API_KEY: "m-test" }]) {
      expect(resolveLegalResearchModelRoute(env).approved).toBe(false);
    }
  });

  it("requires operator approval even when Bedrock credentials and a regional endpoint exist", () => {
    const env: Record<string, string | undefined> = { ...approvedEnv };
    delete env.PLACEDON_LEGAL_MODEL_APPROVED;
    expect(resolveLegalResearchModelRoute(env).approved).toBe(false);
  });

  it("resolves Bedrock when bearer token and region are set", () => {
    const route = resolveLegalResearchModelRoute({
      AWS_BEARER_TOKEN_BEDROCK: "tok",
      BEDROCK_AWS_REGION: "ap-south-2",
      PLACEDON_LEGAL_MODEL_APPROVED: "true",
      PLACEDON_LEGAL_MODEL_PROVIDER: "bedrock",
      PLACEDON_LEGAL_MODEL_REGION: "ap-south-2",
      PLACEDON_LEGAL_BEDROCK_MODEL: "anthropic.claude-sonnet-4-6",
    });
    expect(route.approved).toBe(true);
    expect(route.provider).toBe("bedrock");
    expect(route.region).toBe("ap-south-2");
    expect(route.modelId).toBe("anthropic.claude-sonnet-4-6");
  });

  it("resolves Bedrock when SigV4 credentials and AWS_REGION are set", () => {
    const route = resolveLegalResearchModelRoute({
      AWS_ACCESS_KEY_ID: "AKIA...",
      AWS_REGION: "ap-south-2",
      PLACEDON_LEGAL_MODEL_APPROVED: "true",
      PLACEDON_LEGAL_MODEL_PROVIDER: "bedrock",
      PLACEDON_LEGAL_MODEL_REGION: "ap-south-2",
      PLACEDON_LEGAL_BEDROCK_MODEL: "anthropic.claude-sonnet-4-6",
    });
    expect(route.approved).toBe(true);
    expect(route.provider).toBe("bedrock");
  });

  it("rejects Bedrock ap-south-1 under the Hyderabad-only policy", () => {
    const route = resolveLegalResearchModelRoute({
      AWS_BEARER_TOKEN_BEDROCK: "tok",
      BEDROCK_AWS_REGION: "ap-south-1",
      PLACEDON_LEGAL_MODEL_APPROVED: "true",
      PLACEDON_LEGAL_MODEL_PROVIDER: "bedrock",
      PLACEDON_LEGAL_MODEL_REGION: "ap-south-1",
      PLACEDON_LEGAL_BEDROCK_MODEL: "anthropic.claude-sonnet-4-6",
    });
    expect(route.approved).toBe(false);
  });

  it("rejects Bedrock with non-India region", () => {
    const route = resolveLegalResearchModelRoute({
      AWS_BEARER_TOKEN_BEDROCK: "tok",
      BEDROCK_AWS_REGION: "us-east-1",
      PLACEDON_LEGAL_MODEL_APPROVED: "true",
      PLACEDON_LEGAL_MODEL_PROVIDER: "bedrock",
      PLACEDON_LEGAL_MODEL_REGION: "ap-south-2",
      PLACEDON_LEGAL_BEDROCK_MODEL: "anthropic.claude-sonnet-4-6",
    });
    expect(route.approved).toBe(false);
  });

  it("rejects inference profile identifiers and requires an explicit model", () => {
    expect(resolveLegalResearchModelRoute({
      ...approvedEnv,
      PLACEDON_LEGAL_BEDROCK_MODEL: "apac.anthropic.claude-sonnet-4-6",
    }).approved).toBe(false);
    const withoutModel: Record<string, string | undefined> = { ...approvedEnv };
    delete withoutModel.PLACEDON_LEGAL_BEDROCK_MODEL;
    expect(resolveLegalResearchModelRoute(withoutModel).approved).toBe(false);
  });
});

describe("createLegalResearchGenerator", () => {
  it("sends only bounded authorized passages to the configured model and accepts exact evidence quotes", async () => {
    const generateText = vi.fn(async ({ model, user }: { model: string; user: string }) => {
      expect(model).toBe(approvedEnv.PLACEDON_LEGAL_BEDROCK_MODEL);
      expect(user).toContain(passage.text);
      return JSON.stringify({ claims: [{
        text: "The Act requires at least four board meetings per year.",
        citations: [{ passageId: passage.id, quote: "at least four board meetings every year" }],
      }] });
    });
    const generate = createLegalResearchGenerator({
      env: approvedEnv,
      generateText: generateText as never,
      resolveRoute: () => ({ approved: true, region: "ap-south-2", modelId: approvedEnv.PLACEDON_LEGAL_BEDROCK_MODEL }),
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
    const enabled = createLegalResearchGenerator({
      env: approvedEnv,
      generateText: generateText as never,
      resolveRoute: () => ({ approved: true, region: "ap-south-2", modelId: approvedEnv.PLACEDON_LEGAL_BEDROCK_MODEL }),
    });
    await expect(enabled({ question: "q", passages: [{ ...passage, authorizedForRequest: false }] })).rejects.toThrow(/unauthorized/i);
    await expect(enabled({ question: "q", passages: [{ ...passage, text: "x".repeat(48_001) }] })).rejects.toThrow(/context bound/i);
    expect(generateText).not.toHaveBeenCalled();
  });

  it("generation requires the approved direct Hyderabad Bedrock route", async () => {
    const generateText = vi.fn(async () => JSON.stringify({ claims: [{
      text: "Test claim.",
      citations: [{ passageId: passage.id, quote: "at least four board meetings every year" }],
    }] }));

    for (const env of [approvedEnv]) {
      const route = resolveLegalResearchModelRoute(env);
      const generate = createLegalResearchGenerator({
        env,
        generateText: generateText as never,
        resolveRoute: () => route,
      });
      await expect(generate({ question: "q", passages: [passage] })).resolves.toBeDefined();
    }
    expect(generateText).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed JSON, schema drift, and fabricated citation quotes", async () => {
    const testRoute = () => ({ approved: true, region: "ap-south-2", modelId: approvedEnv.PLACEDON_LEGAL_BEDROCK_MODEL });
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
