import { createHash } from "node:crypto";
import { getEffectiveApiKeys } from "../../lib/providerCredentials";
import { searchWeb, type WebSearchAccount } from "../../lib/webSearch";
import type { Db } from "../../lib/supabase";
import type { RetrievedLegalPassage } from "./legalResearch.policy";

/**
 * Public web is an explicit, public-query connector. It never receives file
 * text or document context. The deployment flag is an operator attestation
 * that the provider contract, data handling and search-region review passed.
 */
export const PUBLIC_WEB_APPROVAL_ENV = "PLACEDON_PUBLIC_WEB_TAVILY_APPROVED";
export const PUBLIC_WEB_CACHE_APPROVAL_ENV = "PLACEDON_PUBLIC_WEB_CACHE_EVIDENCE_APPROVED";

export function publicWebApprovalIsConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env[PUBLIC_WEB_APPROVAL_ENV]?.trim().toLowerCase() === "true";
}

/** Search-result persistence is a separate right from provider/query approval. */
export function publicWebCacheApprovalIsConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env[PUBLIC_WEB_CACHE_APPROVAL_ENV]?.trim().toLowerCase() === "true";
}

export async function resolvePublicWebAccount(input: {
  userId: string;
  organizationId: string | null;
  db: Db;
  env?: Record<string, string | undefined>;
}): Promise<WebSearchAccount | null> {
  if (!publicWebApprovalIsConfigured(input.env)) return null;
  const keys = await getEffectiveApiKeys(input.userId, input.organizationId, input.db);
  const apiKey = keys.tavily?.trim();
  return apiKey ? { backend: "tavily", apiKey } : null;
}

export async function retrievePublicWebLeads(input: {
  question: string;
  account: WebSearchAccount;
  signal?: AbortSignal;
}): Promise<RetrievedLegalPassage[]> {
  const results = await searchWeb(input.question, {
    account: input.account,
    signal: input.signal,
  });
  const sourceVersion = `tavily-search-api:${new Date().toISOString().slice(0, 10)}`;
  return results.slice(0, 10).flatMap((result) => {
    let url: URL;
    try {
      url = new URL(result.url);
    } catch {
      return [];
    }
    if (url.protocol !== "https:" || !result.title.trim() || !result.snippet.trim()) return [];
    const id = `web:${createHash("sha256").update(url.toString()).digest("hex").slice(0, 32)}`;
    return [{
      id,
      sourceId: "in.public_web",
      sourceVersion,
      text: result.snippet.slice(0, 1_200),
      authorizedForRequest: true,
      title: result.title.slice(0, 500),
      sourceUrl: url.toString(),
      publisher: url.hostname,
    }];
  });
}
