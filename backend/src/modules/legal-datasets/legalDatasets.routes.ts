import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../../middleware/auth.js";
import { asyncRoute, routerErrorHandler } from "../../middleware/asyncRoute.js";
import { listDatasets, listProductionDatasets, getDatasetEntry } from "./registry.js";
import { discoverDataset } from "./adapters.js";
import { listFutureConnectorSpecs } from "./futureConnectors.js";

export const legalDatasetsRouter = Router();
legalDatasetsRouter.use(requireAuth);

legalDatasetsRouter.get("/datasets", (_req, res) => {
  res.json({ success: true, data: listDatasets() });
});

legalDatasetsRouter.get("/datasets/production", (_req, res) => {
  res.json({ success: true, data: listProductionDatasets() });
});

legalDatasetsRouter.get("/connectors/future", (_req, res) => {
  res.json({ success: true, data: listFutureConnectorSpecs() });
});

const datasetIdParam = z.object({ datasetId: z.string().min(1).max(200) });

legalDatasetsRouter.get("/datasets/:datasetId/info", asyncRoute(async (req, res) => {
  const parsed = datasetIdParam.safeParse({ datasetId: decodeURIComponent(String(req.params.datasetId ?? "")) });
  if (!parsed.success) {
    res.status(400).json({ success: false, error: "Invalid datasetId" });
    return;
  }
  const entry = getDatasetEntry(parsed.data.datasetId);
  if (!entry) {
    res.status(404).json({ success: false, error: "Dataset not in registry" });
    return;
  }

  // Only Hugging Face registry entries support HF datasets-server discovery.
  if (!entry.repoUrl.startsWith("https://huggingface.co/")) {
    res.json({ success: true, data: { ...entry, discoverySupported: false } });
    return;
  }

  try {
    const discovery = await discoverDataset(parsed.data.datasetId);
    res.json({ success: true, data: { ...entry, ...discovery } });
  } catch {
    res.status(502).json({ success: false, error: "Dataset discovery unavailable" });
  }
}));

legalDatasetsRouter.use(routerErrorHandler("[legal-datasets]"));
