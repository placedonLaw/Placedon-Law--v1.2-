import { Router } from "express";
import { z } from "zod";
import { asyncRoute } from "../../middleware/asyncRoute";
import { requireAuth } from "../../middleware/auth";
import { requireEngine, handleEngineError } from "./legalResearch.engine";

export const legalWorkflowRouter = Router();

function boundedId(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= 128 ? value : null;
}

// --- Run lifecycle ---

legalWorkflowRouter.get("/runs/:runId", requireAuth, asyncRoute(async (req, res) => {
  const runId = boundedId(req.params.runId);
  if (!runId) return void res.status(400).json({ code: "invalid_run_id" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.getRun(eng.session, runId);
    res.setHeader("Cache-Control", "private, no-store");
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "run_unavailable"); }
}));

legalWorkflowRouter.get("/runs/:runId/trace", requireAuth, asyncRoute(async (req, res) => {
  const runId = boundedId(req.params.runId);
  if (!runId) return void res.status(400).json({ code: "invalid_run_id" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.getRunTrace(eng.session, runId);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "run_trace_unavailable"); }
}));

legalWorkflowRouter.post("/runs/:runId/approve", requireAuth, asyncRoute(async (req, res) => {
  const runId = boundedId(req.params.runId);
  if (!runId) return void res.status(400).json({ code: "invalid_run_id" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.approveRun(eng.session, runId);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "run_approve_unavailable"); }
}));

const rejectSchema = z.object({ reason: z.string().min(1).max(2000) }).strict();

legalWorkflowRouter.post("/runs/:runId/reject", requireAuth, asyncRoute(async (req, res) => {
  const runId = boundedId(req.params.runId);
  if (!runId) return void res.status(400).json({ code: "invalid_run_id" });
  const parsed = rejectSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_reject_request" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.rejectRun(eng.session, runId, parsed.data.reason);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "run_reject_unavailable"); }
}));

legalWorkflowRouter.post("/runs/:runId/cancel", requireAuth, asyncRoute(async (req, res) => {
  const runId = boundedId(req.params.runId);
  if (!runId) return void res.status(400).json({ code: "invalid_run_id" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.cancelRun(eng.session, runId);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "run_cancel_unavailable"); }
}));

legalWorkflowRouter.get("/runs/:runId/preview", requireAuth, asyncRoute(async (req, res) => {
  const runId = boundedId(req.params.runId);
  if (!runId) return void res.status(400).json({ code: "invalid_run_id" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.previewRun(eng.session, runId);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "run_preview_unavailable"); }
}));

// --- Intent classification & multi-research ---

const classifySchema = z.object({ text: z.string().min(1).max(4000) }).strict();

legalWorkflowRouter.post("/classify", requireAuth, asyncRoute(async (req, res) => {
  const parsed = classifySchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_classify_request" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.classifyIntent(eng.session, { text: parsed.data.text });
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "classify_unavailable"); }
}));

const multiResearchSchema = z.object({
  question: z.string().min(1).max(4000),
  bodies: z.array(z.string().min(1).max(128)).min(1).max(20).optional(),
}).strict();

legalWorkflowRouter.post("/research-multi", requireAuth, asyncRoute(async (req, res) => {
  const parsed = multiResearchSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_research_multi" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.researchMulti(eng.session, {
      question: parsed.data.question,
      bodies: parsed.data.bodies,
    });
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json(result.data);
  } catch (err: unknown) { handleEngineError(err, res, "research_multi_unavailable"); }
}));

// --- Event assessment & company fact extraction ---

const assessSchema = z.object({ event: z.string().min(1).max(4000) }).strict();

legalWorkflowRouter.post("/assess-event", requireAuth, asyncRoute(async (req, res) => {
  const parsed = assessSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_assess_request" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.assessEvent(eng.session, { eventDescription: parsed.data.event });
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json({ bodies: result.data });
  } catch (err: unknown) { handleEngineError(err, res, "assess_event_unavailable"); }
}));

const extractFactsSchema = z.object({ document_id: z.string().min(1).max(128) }).strict();

legalWorkflowRouter.post("/extract-facts", requireAuth, asyncRoute(async (req, res) => {
  const parsed = extractFactsSchema.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ code: "invalid_extract_request" });
  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) return void res.status(401).json({ code: "unauthorized" });

  const eng = await requireEngine(userId);
  if (!eng.ok) return void res.status(422).json({ code: eng.code, detail: "Connect to Placedon first." });
  try {
    const result = await eng.engine.extractCompanyFacts(eng.session, parsed.data.document_id);
    if (!result.ok) return void res.status(503).json({ code: result.code, detail: result.message });
    res.json({ facts: result.data });
  } catch (err: unknown) { handleEngineError(err, res, "extract_facts_unavailable"); }
}));
