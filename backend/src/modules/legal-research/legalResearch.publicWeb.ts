import type { Db } from "../../lib/supabase";

/**
 * Public web is deliberately unavailable to legal research until a provider
 * contract explicitly permits legal use, result retention, AI processing and
 * the required India-only query geography. In particular, setting a legacy
 * Tavily approval flag or adding a workspace API key cannot override this
 * policy gate.
 */

export async function resolvePublicWebAccount(input: {
  userId: string;
  organizationId: string | null;
  db: Db;
  env?: Record<string, string | undefined>;
}): Promise<null> {
  // Keep the authenticated input shape while ensuring this legal adapter does
  // not read provider credentials or call a vendor with legal questions.
  void input;
  return null;
}
