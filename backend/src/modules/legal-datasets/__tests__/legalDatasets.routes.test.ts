import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../middleware/auth.js", () => ({
  requireAuth: (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!req.headers.authorization) {
      res.status(401).json({ code: "unauthorized" });
      return;
    }
    res.locals.userId = "test-user-1";
    next();
  },
}));

import { legalDatasetsRouter } from "../legalDatasets.routes.js";

function createTestApp() {
  const app = express();
  app.use("/legal-datasets", legalDatasetsRouter);
  return app;
}

describe("legalDatasetsRouter security & integration", () => {
  it("rejects unauthenticated requests with 401", async () => {
    const app = createTestApp();
    const res = await request(app).get("/legal-datasets/datasets");
    expect(res.status).toBe(401);
  });

  it("serves datasets, empty production list, and future connectors when authenticated", async () => {
    const app = createTestApp();
    const allRes = await request(app).get("/legal-datasets/datasets").set("Authorization", "Bearer test");
    expect(allRes.status).toBe(200);
    expect(Array.isArray(allRes.body.data)).toBe(true);
    expect(allRes.body.data.length).toBeGreaterThanOrEqual(6);

    const prodRes = await request(app).get("/legal-datasets/datasets/production").set("Authorization", "Bearer test");
    expect(prodRes.status).toBe(200);
    expect(prodRes.body.data).toEqual([]);

    const futureRes = await request(app).get("/legal-datasets/connectors/future").set("Authorization", "Bearer test");
    expect(futureRes.status).toBe(200);
    expect(futureRes.body.data.length).toBeGreaterThanOrEqual(19);
  });

  it("returns 404 for unknown datasetId and does not trigger HF discovery for non-HF sources", async () => {
    const app = createTestApp();
    const unknownRes = await request(app)
      .get("/legal-datasets/datasets/nonexistent%2Fdataset/info")
      .set("Authorization", "Bearer test");
    expect(unknownRes.status).toBe(404);

    const awsRes = await request(app)
      .get("/legal-datasets/datasets/aws-open-data%2Findian-supreme-court-judgments/info")
      .set("Authorization", "Bearer test");
    expect(awsRes.status).toBe(200);
    expect(awsRes.body.data.discoverySupported).toBe(false);
    expect(awsRes.body.data.licenseReviewState).toBe("UNVERIFIED");
  });
});
