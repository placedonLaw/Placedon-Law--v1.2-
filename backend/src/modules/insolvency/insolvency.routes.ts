import { Router } from "express";
import { z } from "zod";
import { createServerSupabase } from "../../lib/supabase";
import { sendServiceFailure } from "../../lib/serviceResult";
import { asyncRoute, routerErrorHandler } from "../../middleware/asyncRoute";
import { requireAuth } from "../../middleware/auth";
import {
  buildIbbiObservation,
  confirmCompanyInsolvencyLink,
  fetchIbbiListingPage,
  listCompanyInsolvencyStatus,
  listInsolvencyAnnouncements,
  matchCompanyToInsolvencyAnnouncements,
  MAX_IBBI_HTML_BYTES,
  MAX_IBBI_PAGE,
  syncIbbiPublicAnnouncements,
} from "./insolvency.service";

export const insolvencyRouter = Router();

const previewSchema = z
  .object({
    page: z.number().int().min(1).max(MAX_IBBI_PAGE).optional(),
    html: z.string().min(1).max(MAX_IBBI_HTML_BYTES).optional(),
  })
  .strict();

const syncSchema = z
  .object({
    organizationId: z.string().uuid().nullable().optional(),
    page: z.number().int().min(1).max(MAX_IBBI_PAGE).optional(),
    html: z.string().min(1).max(MAX_IBBI_HTML_BYTES).optional(),
    retrievedAt: z.string().datetime().optional(),
  })
  .strict();

const listQuerySchema = z.object({
  organizationId: z.string().uuid().optional(),
  category: z
    .enum(["CIRP", "LIQUIDATION", "VOLUNTARY_LIQUIDATION", "PRE_PACK_CIRP", "OTHER"])
    .optional(),
  q: z.string().trim().max(300).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const companyParamSchema = z.object({
  companyId: z.string().uuid(),
});

const linkConfirmParamsSchema = z.object({
  companyId: z.string().uuid(),
  linkId: z.string().uuid(),
});

const linkConfirmBodySchema = z
  .object({
    decision: z.enum(["CONFIRMED_BY_USER", "REJECTED_BY_USER"]),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

insolvencyRouter.post(
  "/ibbi/preview",
  requireAuth,
  asyncRoute(async (req, res) => {
    const parsed = previewSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ detail: "Invalid IBBI preview request.", issues: parsed.error.flatten() });
      return;
    }

    if (parsed.data.html !== undefined) {
      const observation = buildIbbiObservation({
        html: parsed.data.html,
        pageNumber: parsed.data.page ?? 1,
      });
      res.json({ success: true, data: observation });
      return;
    }

    try {
      const observation = await fetchIbbiListingPage({ page: parsed.data.page ?? 1 });
      res.json({ success: true, data: observation });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Failed to fetch IBBI public announcements.";
      res.status(503).json({ detail, code: "ibbi_fetch_failed" });
    }
  }),
);

insolvencyRouter.post(
  "/ibbi/sync",
  requireAuth,
  asyncRoute(async (req, res) => {
    const parsed = syncSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ detail: "Invalid IBBI sync request.", issues: parsed.error.flatten() });
      return;
    }

    const db = createServerSupabase();
    const result = await syncIbbiPublicAnnouncements(db, {
      userId: String(res.locals.userId),
      organizationId: parsed.data.organizationId ?? null,
      page: parsed.data.page ?? 1,
      html: parsed.data.html,
      retrievedAt: parsed.data.retrievedAt,
    });
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    res.status(201).json({ success: true, data: result.data });
  }),
);

insolvencyRouter.get(
  "/announcements",
  requireAuth,
  asyncRoute(async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ detail: "Invalid query parameters.", issues: parsed.error.flatten() });
      return;
    }

    const db = createServerSupabase();
    const result = await listInsolvencyAnnouncements(db, {
      userId: String(res.locals.userId),
      organizationId: parsed.data.organizationId ?? null,
      category: parsed.data.category,
      query: parsed.data.q,
      limit: parsed.data.limit,
    });
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    res.json({ success: true, data: result.data });
  }),
);

insolvencyRouter.get(
  "/companies/:companyId",
  requireAuth,
  asyncRoute(async (req, res) => {
    const params = companyParamSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ detail: "Invalid companyId." });
      return;
    }

    const db = createServerSupabase();
    const result = await listCompanyInsolvencyStatus(db, {
      userId: String(res.locals.userId),
      companyId: params.data.companyId,
    });
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    res.json({ success: true, data: result.data });
  }),
);

insolvencyRouter.post(
  "/companies/:companyId/match",
  requireAuth,
  asyncRoute(async (req, res) => {
    const params = companyParamSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ detail: "Invalid companyId." });
      return;
    }

    const db = createServerSupabase();
    const result = await matchCompanyToInsolvencyAnnouncements(db, {
      userId: String(res.locals.userId),
      companyId: params.data.companyId,
    });
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    res.json({ success: true, data: result.data });
  }),
);

insolvencyRouter.post(
  "/companies/:companyId/links/:linkId/confirm",
  requireAuth,
  asyncRoute(async (req, res) => {
    const params = linkConfirmParamsSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ detail: "Invalid companyId or linkId." });
      return;
    }
    const body = linkConfirmBodySchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ detail: "Invalid confirmation payload.", issues: body.error.flatten() });
      return;
    }

    const db = createServerSupabase();
    const result = await confirmCompanyInsolvencyLink(db, {
      userId: String(res.locals.userId),
      companyId: params.data.companyId,
      linkId: params.data.linkId,
      decision: body.data.decision,
      notes: body.data.notes,
    });
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    res.json({ success: true, data: result.data });
  }),
);

insolvencyRouter.use(routerErrorHandler("[insolvency]"));
