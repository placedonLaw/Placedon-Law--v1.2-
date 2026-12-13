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

describe("resolveLegalResearchModelRoute — provider fallback chain", () => {
  it("returns not approved when no API keys are configured", () => {
    expect(resolveLegalResearchModelRoute({})).toEqual({ approved: false, region: null, modelId: null });
  });

  it("resolves explicit model when region is ap-south-2 and Bedrock key exists", () => {
    const env = { ...approvedEnv, AWS_BEARER_TOKEN_BEDROCK: "tok", BEDROCK_AWS_REGION: "ap-south-2" };
    const route = resolveLegalResearchModelRoute(env);
    expect(route.approved).toBe(true);
    expect(route.modelId).toBe(approvedEnv.PLACEDON_LEGAL_MODEL_ID);
    expect(route.provider).toBe("explicit");
  });

  it("resolves explicit model when region is ap-south-2 and Mistral key exists", () => {
    const env = { ...approvedEnv, MISTRAL_API_KEY: "mk-test" };
    const route = resolveLegalResearchModelRoute(env);
    expect(route.approved).toBe(true);
    expect(route.provider).toBe("explicit");
  });

  it("rejects explicit model when region is not ap-south-2 but falls through to Bedrock", () => {
    const env = { ...approvedEnv, PLACEDON_LEGAL_MODEL_REGION: "ap-south-1", AWS_BEARER_TOKEN_BEDROCK: "tok", BEDROCK_AWS_REGION: "ap-south-2" };
    const route = resolveLegalResearchModelRoute(env);
    expect(route.provider).toBe("bedrock");
  });

  it("resolves Bedrock when bearer token and region are set", () => {
    const route = resolveLegalResearchModelRoute({
      AWS_BEARER_TOKEN_BEDROCK: "tok",
      BEDROCK_AWS_REGION: "ap-south-2",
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
    });
    expect(route.approved).toBe(true);
    expect(route.provider).toBe("bedrock");
  });

  it("marks Bedrock ap-south-1 unapproved under strict ap-south-2 Hyderabad policy", () => {
    const route = resolveLegalResearchModelRoute({
      AWS_BEARER_TOKEN_BEDROCK: "tok",
      BEDROCK_AWS_REGION: "ap-south-1",
    });
    expect(route.approved).toBe(false);
    expect(route.region).toBe("ap-south-1");
    expect(route.provider).toBe("bedrock");
  });

  it("rejects Bedrock with non-India region", () => {
    const route = resolveLegalResearchModelRoute({
      AWS_BEARER_TOKEN_BEDROCK: "tok",
      BEDROCK_AWS_REGION: "us-east-1",
    });
    expect(route.approved).toBe(false);
  });

  it("does not spoof ap-south-2 approval when only MISTRAL_API_KEY or GEMINI_API_KEY is set", () => {
    const mistral = resolveLegalResearchModelRoute({ MISTRAL_API_KEY: "mk-test" });
    expect(mistral.approved).toBe(false);
    expect(mistral.region).toBeNull();
    expect(mistral.provider).toBe("mistral");
    expect(mistral.modelId).toBe("mistral-large-latest");

    const gemini = resolveLegalResearchModelRoute({ GEMINI_API_KEY: "gk-test" });
    expect(gemini.approved).toBe(false);
    expect(gemini.region).toBeNull();
    expect(gemini.provider).toBe("gemini");

    const explicitGemini = resolveLegalResearchModelRoute({
      GEMINI_API_KEY: "gk-test",
      PLACEDON_LEGAL_MODEL_APPROVED: "true",
      PLACEDON_LEGAL_MODEL_REGION: "ap-south-2",
    });
    expect(explicitGemini.approved).toBe(true);
    expect(explicitGemini.region).toBe("ap-south-2");
    expect(explicitGemini.provider).toBe("gemini");
  });

  it("respects priority: Bedrock wins over Mistral", () => {
    const route = resolveLegalResearchModelRoute({
      AWS_BEARER_TOKEN_BEDROCK: "tok",
      BEDROCK_AWS_REGION: "ap-south-2",
      MISTRAL_API_KEY: "mk-test",
    });
    expect(route.provider).toBe("bedrock");
  });

  it("allows overriding model IDs per provider", () => {
    expect(resolveLegalResearchModelRoute({
      AWS_BEARER_TOKEN_BEDROCK: "tok",
      BEDROCK_AWS_REGION: "ap-south-2",
      PLACEDON_LEGAL_BEDROCK_MODEL: "anthropic.claude-haiku-5-5",
    }).modelId).toBe("anthropic.claude-haiku-5-5");

    expect(resolveLegalResearchModelRoute({
      MISTRAL_API_KEY: "mk-test",
      PLACEDON_LEGAL_MISTRAL_MODEL: "mistral-medium-latest",
    }).modelId).toBe("mistral-medium-latest");
  });
});

describe("createLegalResearchGenerator", () => {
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
    const enabled = createLegalResearchGenerator({
      env: approvedEnv,
      generateText: generateText as never,
      resolveRoute: () => ({ approved: true, region: "ap-south-2", modelId: approvedEnv.PLACEDON_LEGAL_MODEL_ID }),
    });
    await expect(enabled({ question: "q", passages: [{ ...passage, authorizedForRequest: false }] })).rejects.toThrow(/unauthorized/i);
    await expect(enabled({ question: "q", passages: [{ ...passage, text: "x".repeat(48_001) }] })).rejects.toThrow(/context bound/i);
    expect(generateText).not.toHaveBeenCalled();
  });

  it("allows generation only for residency-approved Hyderabad routes and blocks bare external keys", async () => {
    const generateText = vi.fn(async () => JSON.stringify({ claims: [{
      text: "Test claim.",
      citations: [{ passageId: passage.id, quote: "at least four board meetings every year" }],
    }] }));

    for (const env of [
      { AWS_BEARER_TOKEN_BEDROCK: "tok", BEDROCK_AWS_REGION: "ap-south-2" },
      { AWS_ACCESS_KEY_ID: "AKIA", AWS_REGION: "ap-south-2" },
      { MISTRAL_API_KEY: "mk-test", PLACEDON_LEGAL_MODEL_APPROVED: "true", PLACEDON_LEGAL_MODEL_REGION: "ap-south-2" },
    ]) {
      const route = resolveLegalResearchModelRoute(env);
      const generate = createLegalResearchGenerator({
        env,
        generateText: generateText as never,
        resolveRoute: () => route,
      });
      await expect(generate({ question: "q", passages: [passage] })).resolves.toBeDefined();
    }
    expect(generateText).toHaveBeenCalledTimes(3);

    const bareExternal = createLegalResearchGenerator({
      env: { MISTRAL_API_KEY: "mk-test" },
      generateText: generateText as never,
    });
    await expect(bareExternal({ question: "q", passages: [passage] })).rejects.toThrow(/not approved/i);
    expect(generateText).toHaveBeenCalledTimes(3);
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
