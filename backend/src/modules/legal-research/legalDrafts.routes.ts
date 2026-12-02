import { Router } from "express";
import { z } from "zod";
import { asyncRoute } from "../../middleware/asyncRoute";
import { requireAuth } from "../../middleware/auth";
import { createLegalEngine, isServiceAuthConfigured, createServiceSession, loadPlacedonSession } from "../placedon/placedon.service";
import type { EngineSession } from "../../lib/legalEnginePort";

export const legalDraftsRouter = Router();

async function requireEngine(userId: string) {
  let session: EngineSession | null = null;
  if (isServiceAuthConfigured()) {
    session = createServiceSession(userId);
  } else {
    const legacy = await loadPlacedonSession(userId);
    if (legacy) session = legacy;
  }
  if (!session) return { ok: false as const, code: "placedon_not_connected" as const };
  return { ok: true as const, session, engine: createLegalEngine(process.env) };
}

function handleEngineError(err: unknown, res: { status: (s: number) => { json: (b: unknown) => void } }, fallbackCode: string) {
  if (err && typeof err === "object" && "engineResult" in err) {
    const engineErr = (err as { engineResult: { code: string; message: string } }).engineResult;
    res.status(501).json({ code: engineErr.code, detail: engineErr.message });
    return;
  }
  res.status(503).json({ code: fallbackCode, detail: "Request could not be completed. Try again later." });
}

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
