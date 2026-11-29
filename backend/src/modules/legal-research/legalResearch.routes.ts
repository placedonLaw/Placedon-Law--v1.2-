import { Router } from "express";
import { z } from "zod";
import { createServerSupabase } from "../../lib/supabase";
import { can } from "../../lib/permissions";
import { getAccessibleChat } from "../chat/chat.service";
import { asyncRoute } from "../../middleware/asyncRoute";
import { requireAuth } from "../../middleware/auth";
import { buildResearchPlan, listLegalSources } from "./legalResearch.service";

export const legalResearchRouter = Router();

const planRequestSchema = z.object({
  chat_id: z.string().uuid(),
  task: z.enum([
    "held_law",
    "case_discovery",
    "live_docket",
    "document_review",
    "drafting",
    "public_research",
  ]),
  source_ids: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  public_web_consent: z.boolean().optional(),
}).strict();

// Native source-picker contract. All entries currently say NOT_CONNECTED until
// a retriever/connector is installed and verified in this same backend.
legalResearchRouter.get("/sources", requireAuth, (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ research_ready: false, sources: listLegalSources() });
});

// Native preflight boundary for the future Ask path. It binds the plan to the
// authenticated user and a writable chat. No client-supplied actor,
// org, matter, or source grant is accepted. Until source grants and retrieval
// are installed, this safely returns a blocked plan rather than calling a
// model or the temporary remote connector.
legalResearchRouter.post("/plan", requireAuth, asyncRoute(async (req, res) => {
  const parsed = planRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return void res.status(400).json({ code: "invalid_legal_research_plan" });
  }

  const userId = res.locals.userId;
  if (typeof userId !== "string" || !userId.trim()) {
    return void res.status(401).json({ code: "unauthorized" });
  }

  const userEmail = typeof res.locals.userEmail === "string"
    ? res.locals.userEmail
    : undefined;
  const access = await getAccessibleChat(createServerSupabase(), {
    chatId: parsed.data.chat_id,
    userId,
    userEmail,
  });
  if (!access.ok) {
    return void res.status(404).json({ code: "chat_not_found" });
  }
  if (!access.isCreator && !can(access.projectRole, "content.edit")) {
    return void res.status(403).json({ code: "chat_read_only" });
  }

  const organizationId = typeof access.chat.org_id === "string"
    ? access.chat.org_id
    : null;
  const plan = buildResearchPlan({
    userId,
    organizationId,
    hasOrganizationAccess: organizationId ? true : undefined,
    matterId: null,
    hasMatterAccess: false,
    task: parsed.data.task,
    requestedSourceIds: parsed.data.source_ids,
    publicWebConsent: parsed.data.public_web_consent,
    // Source grants are intentionally empty until the server-side rights and
    // entitlement store is connected. Never trust source IDs from the request.
    authorizedSourceIds: [],
    sources: listLegalSources(),
    persistEvidenceText: false,
  });

  res.setHeader("Cache-Control", "private, no-store");
  res.json({ chat_id: access.chat.id, plan });
}));
