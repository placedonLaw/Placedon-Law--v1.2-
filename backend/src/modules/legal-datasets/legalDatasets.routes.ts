import { Router } from "express";
import { z } from "zod";
import { listDatasets, listProductionDatasets, getDatasetEntry } from "./registry.js";
import { discoverDataset } from "./adapters.js";

export const legalDatasetsRouter = Router();

legalDatasetsRouter.get("/datasets", (_req, res) => {
  res.json({ success: true, data: listDatasets() });
});

legalDatasetsRouter.get("/datasets/production", (_req, res) => {
  res.json({ success: true, data: listProductionDatasets() });
});

const datasetIdParam = z.object({ datasetId: z.string().min(1) });

legalDatasetsRouter.get("/datasets/:datasetId/info", async (req, res) => {
  try {
    const { datasetId } = datasetIdParam.parse({ datasetId: decodeURIComponent(req.params.datasetId) });
    const entry = getDatasetEntry(datasetId);
    if (!entry) { res.status(404).json({ success: false, error: "Dataset not in registry" }); return; }

    const discovery = await discoverDataset(datasetId);
    res.json({ success: true, data: { ...entry, ...discovery } });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    res.status(502).json({ success: false, error: message });
  }
});
