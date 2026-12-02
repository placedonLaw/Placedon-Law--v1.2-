import { Router } from "express";
import { z } from "zod";
import { asyncRoute } from "../../middleware/asyncRoute";
import { requireAuth } from "../../middleware/auth";
import { requireEngine, engineErrorResponse } from "./legalResearch.engine";

export const legalReviewTablesRouter = Router();

const createTableSchema = z.object({
  document_ids: z.array(z.string().min(1).max(128)).min(1).max(50),
  questions: z.array(z.string().min(1).max(2000)).min(1).max(50),
}).strict();

const tableIdSchema = z.object({ table_id: z.string().min(1).max(128) }).strict();

legalReviewTablesRouter.post("/create", requireAuth, asyncRoute(async (req, res) => {
  const parsed = createTableSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_review_table" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.createReviewTable(eng.session, {
      documentIds: parsed.data.document_ids,
      questions: parsed.data.questions,
    });
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.status(201).json(result.data);
  } catch (err: unknown) { { const e = engineErrorResponse(err, "review_table_create_unavailable"); res.status(e.status).json(e.body); } }
}));

legalReviewTablesRouter.post("/status", requireAuth, asyncRoute(async (req, res) => {
  const parsed = tableIdSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_table_status" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.getReviewTableStatus(eng.session, parsed.data.table_id);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { { const e = engineErrorResponse(err, "review_table_status_unavailable"); res.status(e.status).json(e.body); } }
}));

legalReviewTablesRouter.get("/list", requireAuth, asyncRoute(async (_req, res) => {
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.listReviewTables(eng.session);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json({ tables: result.data });
  } catch (err: unknown) { { const e = engineErrorResponse(err, "review_table_list_unavailable"); res.status(e.status).json(e.body); } }
}));

legalReviewTablesRouter.get("/export/:tableId", requireAuth, asyncRoute(async (req, res) => {
  const tableId = req.params.tableId;
  if (!tableId || tableId.length > 128) return void res.status(400).json({ code: "invalid_table_id" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.exportReviewTable(eng.session, tableId);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.send(result.data.csv);
  } catch (err: unknown) { { const e = engineErrorResponse(err, "review_table_export_unavailable"); res.status(e.status).json(e.body); } }
}));

legalReviewTablesRouter.post("/cancel", requireAuth, asyncRoute(async (req, res) => {
  const parsed = tableIdSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_table_cancel" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.cancelReviewTable(eng.session, parsed.data.table_id);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { { const e = engineErrorResponse(err, "review_table_cancel_unavailable"); res.status(e.status).json(e.body); } }
}));
