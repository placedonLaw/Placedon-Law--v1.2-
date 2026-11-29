import { Router } from "express";
import { requireAuth } from "../../middleware/auth";
import { listLegalSources } from "./legalResearch.service";

export const legalResearchRouter = Router();

// Native source-picker contract. All entries currently say NOT_CONNECTED until
// a retriever/connector is installed and verified in this same backend.
legalResearchRouter.get("/sources", requireAuth, (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ sources: listLegalSources() });
});
