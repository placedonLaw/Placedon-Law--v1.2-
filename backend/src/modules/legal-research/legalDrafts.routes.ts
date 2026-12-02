import { Router } from "express";
import { z } from "zod";
import { asyncRoute } from "../../middleware/asyncRoute";
import { requireAuth } from "../../middleware/auth";
import { requireEngine, handleEngineError } from "./legalResearch.engine";

export const legalDraftsRouter = Router();

const draftIdSchema = z.object({ draft_id: z.string().min(1).max(128) }).strict();

const reviseSchema = z.object({
  draft_id: z.string().min(1).max(128),
  instructions: z.string().min(1).max(8000),
}).strict();

const diffSchema = z.object({
  draft_id: z.string().min(1).max(128),
  from_version: z.string().min(1).max(128),
  to_version: z.string().min(1).max(128),
}).strict();

const matterIdSchema = z.object({
  matter_id: z.string().min(1).max(128),
}).strict();

legalDraftsRouter.post("/revise", requireAuth, asyncRoute(async (req, res) => {
  const parsed = reviseSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_revise_request" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.reviseDraft(eng.session, {
      draftId: parsed.data.draft_id,
      instructions: parsed.data.instructions,
    });
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "revise_draft_unavailable"); }
}));

legalDraftsRouter.post("/status", requireAuth, asyncRoute(async (req, res) => {
  const parsed = draftIdSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_draft_status" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.getDraftStatus(eng.session, parsed.data.draft_id);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "draft_status_unavailable"); }
}));

legalDraftsRouter.post("/list", requireAuth, asyncRoute(async (req, res) => {
  const parsed = matterIdSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_list_drafts" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.listDrafts(eng.session, parsed.data.matter_id);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json({ drafts: result.data });
  } catch (err: unknown) { handleEngineError(err, res, "list_drafts_unavailable"); }
}));

legalDraftsRouter.post("/versions", requireAuth, asyncRoute(async (req, res) => {
  const parsed = draftIdSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_draft_versions" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.getDraftVersions(eng.session, parsed.data.draft_id);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json({ versions: result.data });
  } catch (err: unknown) { handleEngineError(err, res, "draft_versions_unavailable"); }
}));

legalDraftsRouter.post("/diff", requireAuth, asyncRoute(async (req, res) => {
  const parsed = diffSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_draft_diff" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.diffDraftVersions(
      eng.session, parsed.data.draft_id, parsed.data.from_version, parsed.data.to_version,
    );
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "draft_diff_unavailable"); }
}));

legalDraftsRouter.get("/export/:draftId/:format", requireAuth, asyncRoute(async (req, res) => {
  const draftId = req.params.draftId;
  const format = req.params.format === "docx" ? "docx" as const : "txt" as const;
  if (!draftId || draftId.length > 128) return void res.status(400).json({ code: "invalid_export_request" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.exportDraft(eng.session, draftId, format);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "draft_export_unavailable"); }
}));
