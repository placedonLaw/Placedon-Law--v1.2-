import { describe, expect, it } from "vitest";

import { resolvePublicWebAccount } from "../legalResearch.publicWeb";

describe("legal public-web adapter", () => {
  it("fails closed even when legacy Tavily flags are enabled", async () => {
    await expect(resolvePublicWebAccount({
      userId: "lawyer-1",
      organizationId: null,
      db: {} as never,
      env: {
        PLACEDON_PUBLIC_WEB_TAVILY_APPROVED: "true",
        PLACEDON_PUBLIC_WEB_CACHE_EVIDENCE_APPROVED: "true",
      },
    })).resolves.toBeNull();
  });
});
