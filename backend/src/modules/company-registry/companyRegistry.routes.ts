import { Router } from "express";
import { z } from "zod";
import { createServerSupabase } from "../../lib/supabase";
import { sendServiceFailure } from "../../lib/serviceResult";
import { asyncRoute, routerErrorHandler } from "../../middleware/asyncRoute";
import { requireAuth } from "../../middleware/auth";
import {
  assessCompanyCompliance,
  confirmCompanyIdentity,
  createOrUpsertCompanyWorkspace,
  getCompanyWorkspace,
  listCompanyWorkspaces,
  recordMcaUploadSnapshot,
  resolveCompanyIdentity,
} from "./companyRegistry.service";

export const companyRegistryRouter = Router();

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD ISO date");

const resolveRequestSchema = z
  .object({
    cin: z.string().trim().min(1).max(32).optional(),
    query: z.string().trim().min(1).max(300).optional(),
    limit: z.number().int().min(1).max(25).optional(),
  })
  .strict()
  .refine((body) => !!body.cin || !!body.query, {
    message: "Provide either a 21-character CIN or a company name query.",
  });

const createCompanySchema = z
  .object({
    organizationId: z.string().uuid().nullable().optional(),
    cin: z.string().trim().min(1).max(32).nullable().optional(),
    canonicalName: z.string().trim().min(1).max(300),
    companyClass: z.enum(["private", "public", "opc"]).nullable().optional(),
    listingStatus: z.enum(["listed", "unlisted"]).nullable().optional(),
    incorporationDate: isoDateSchema.nullable().optional(),
    roc: z.string().trim().max(200).nullable().optional(),
    state: z.string().trim().max(120).nullable().optional(),
    companyStatus: z.string().trim().max(120).nullable().optional(),
    registeredAddress: z.string().trim().max(1000).nullable().optional(),
    sourceId: z.string().trim().min(1).max(120).optional(),
    sourceVersion: z.string().trim().min(1).max(120).optional(),
    sourceUpdatedAt: z.string().trim().max(120).nullable().optional(),
    sourceUrl: z.string().url().max(500).nullable().optional(),
    verificationStatus: z
      .enum([
        "DETERMINISTIC",
        "OFFICIAL_LEAD_UNCONFIRMED",
        "USER_UPLOAD_UNCONFIRMED",
        "USER_CONFIRMED",
      ])
      .optional(),
  })
  .strict();

const listQuerySchema = z.object({
  organizationId: z.string().uuid().optional(),
  q: z.string().trim().max(300).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const companyIdParamSchema = z.object({
  companyId: z.string().uuid(),
});

const confirmSchema = z
  .object({
    decision: z.enum(["CONFIRMED", "REJECTED", "AMBIGUOUS_NEEDS_REVIEW"]),
    confirmedCin: z.string().trim().max(32).nullable().optional(),
    confirmedName: z.string().trim().min(1).max(300),
    snapshotId: z.string().uuid().nullable().optional(),
    companyClass: z.enum(["private", "public", "opc"]).nullable().optional(),
    listingStatus: z.enum(["listed", "unlisted"]).nullable().optional(),
    incorporationDate: isoDateSchema.nullable().optional(),
    roc: z.string().trim().max(200).nullable().optional(),
    state: z.string().trim().max(120).nullable().optional(),
    companyStatus: z.string().trim().max(120).nullable().optional(),
    registeredAddress: z.string().trim().max(1000).nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

const mcaUploadSchema = z
  .object({
    text: z.string().min(1).max(200_000),
    uploadedOn: isoDateSchema,
  })
  .strict();

const figureSchema = z
  .object({
    amount: z.number().int().min(0),
    financialYear: z.string().regex(/^\d{4}-\d{2}$/),
  })
  .nullable()
  .optional();

const complianceRequestSchema = z
  .object({
    asOf: isoDateSchema,
    requireConfirmedIdentity: z.boolean().optional(),
    profileOverrides: z
      .object({
        companyClass: z.enum(["private", "public", "opc"]).optional(),
        incorporationDate: isoDateSchema.optional(),
        isListed: z.boolean().nullable().optional(),
        isSection8: z.boolean().nullable().optional(),
        isGovernmentCompany: z.boolean().nullable().optional(),
        isNidhi: z.boolean().nullable().optional(),
        isProducerCompany: z.boolean().nullable().optional(),
        governedBySpecialAct: z.boolean().nullable().optional(),
        isHoldingCompany: z.boolean().nullable().optional(),
        isSubsidiaryCompany: z.boolean().nullable().optional(),
        isDormant: z.boolean().nullable().optional(),
        paidUpCapital: figureSchema,
        turnover: figureSchema,
        netWorth: figureSchema,
        netProfit: figureSchema,
        freeReserves: figureSchema,
        securitiesPremium: figureSchema,
        borrowings: figureSchema,
        depositsAccepted: figureSchema,
        memberCount: z.number().int().min(0).nullable().optional(),
        directorCount: z.number().int().min(0).nullable().optional(),
        independentDirectorCount: z.number().int().min(0).nullable().optional(),
        womenDirectorCount: z.number().int().min(0).nullable().optional(),
        latestFinancialYear: z.string().nullable().optional(),
      })
      .strict()
      .optional(),
    evidence: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

companyRegistryRouter.post(
  "/resolve",
  requireAuth,
  asyncRoute(async (req, res) => {
    const parsed = resolveRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ detail: "Invalid resolve request.", issues: parsed.error.flatten() });
      return;
    }

    const outcome = await resolveCompanyIdentity(parsed.data);
    res.json({ success: true, data: outcome });
  }),
);

companyRegistryRouter.post(
  "/",
  requireAuth,
  asyncRoute(async (req, res) => {
    const parsed = createCompanySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ detail: "Invalid company workspace payload.", issues: parsed.error.flatten() });
      return;
    }

    const db = createServerSupabase();
    const result = await createOrUpsertCompanyWorkspace(db, {
      userId: String(res.locals.userId),
      ...parsed.data,
    });
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    res.status(result.data.created ? 201 : 200).json({ success: true, data: result.data });
  }),
);

companyRegistryRouter.get(
  "/",
  requireAuth,
  asyncRoute(async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ detail: "Invalid query parameters.", issues: parsed.error.flatten() });
      return;
    }

    const db = createServerSupabase();
    const result = await listCompanyWorkspaces(db, {
      userId: String(res.locals.userId),
      organizationId: parsed.data.organizationId ?? null,
      query: parsed.data.q,
      limit: parsed.data.limit,
    });
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    res.json({ success: true, data: { companies: result.data } });
  }),
);

companyRegistryRouter.get(
  "/:companyId",
  requireAuth,
  asyncRoute(async (req, res) => {
    const params = companyIdParamSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ detail: "Invalid companyId." });
      return;
    }

    const db = createServerSupabase();
    const result = await getCompanyWorkspace(db, {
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

companyRegistryRouter.post(
  "/:companyId/confirm",
  requireAuth,
  asyncRoute(async (req, res) => {
    const params = companyIdParamSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ detail: "Invalid companyId." });
      return;
    }
    const body = confirmSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ detail: "Invalid confirmation payload.", issues: body.error.flatten() });
      return;
    }

    const db = createServerSupabase();
    const result = await confirmCompanyIdentity(db, {
      userId: String(res.locals.userId),
      companyId: params.data.companyId,
      ...body.data,
    });
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    res.json({ success: true, data: result.data });
  }),
);

companyRegistryRouter.post(
  "/:companyId/mca-upload",
  requireAuth,
  asyncRoute(async (req, res) => {
    const params = companyIdParamSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ detail: "Invalid companyId." });
      return;
    }
    const body = mcaUploadSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ detail: "Invalid MCA upload payload.", issues: body.error.flatten() });
      return;
    }

    const db = createServerSupabase();
    const result = await recordMcaUploadSnapshot(db, {
      userId: String(res.locals.userId),
      companyId: params.data.companyId,
      text: body.data.text,
      uploadedOn: body.data.uploadedOn,
    });
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    res.status(201).json({ success: true, data: result.data });
  }),
);

companyRegistryRouter.post(
  "/:companyId/compliance",
  requireAuth,
  asyncRoute(async (req, res) => {
    const params = companyIdParamSchema.safeParse(req.params);
    if (!params.success) {
      res.status(400).json({ detail: "Invalid companyId." });
      return;
    }
    const body = complianceRequestSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ detail: "Invalid compliance assessment request.", issues: body.error.flatten() });
      return;
    }

    const db = createServerSupabase();
    const result = await assessCompanyCompliance(db, {
      userId: String(res.locals.userId),
      companyId: params.data.companyId,
      ...body.data,
    });
    if (!result.ok) {
      sendServiceFailure(res, result);
      return;
    }
    res.json({ success: true, data: result.data });
  }),
);

companyRegistryRouter.use(routerErrorHandler("[company-registry]"));
