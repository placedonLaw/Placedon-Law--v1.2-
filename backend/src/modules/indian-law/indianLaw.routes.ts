import { Router } from "express";
import { z } from "zod";
import { asyncRoute } from "../../middleware/asyncRoute.js";
import { requireAuth } from "../../middleware/auth.js";
import { Money } from "./companyProfile.js";
import { EntityGraph, type Rel, type Kind } from "./entityGraph.js";
import { build, render, REGISTER } from "./obligations.js";
import type { CompanyProfile, Figure, Evidence } from "./obligations.js";
import { retrieveIndianCorporateLaw } from "../legal-research/legalResearch.service.js";

export const indianLawRouter = Router();

// ── Zod schemas ─────────────────────────────────────────────────────────────

const figureSchema = z.object({
  amount: z.number().int().min(0),
  financialYear: z.string().regex(/^\d{4}-\d{2}$/),
}).nullable().optional();

const profileSchema = z.object({
  companyClass: z.enum(["private", "public", "opc"]),
  incorporationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cin: z.string().nullable().optional(),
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
});

const entityGraphRelSchema = z.object({
  src: z.string(),
  rel: z.string(),
  dst: z.string(),
  asOf: z.string().nullable().optional(),
  percent: z.number().min(0).max(100).nullable().optional(),
  basis: z.string().optional(),
});
const entityGraphSchema = z.object({
  entities: z.array(z.object({ id: z.string(), kind: z.enum(["COMPANY", "INDIVIDUAL"]) })),
  relationships: z.array(entityGraphRelSchema),
  completeness: z.array(z.object({
    entity: z.string(),
    rel: z.string(),
    direction: z.enum(["OUT", "IN"]),
  })).optional(),
}).nullable().optional();

const evidenceSchema = z.object({
  // s.173 board meetings
  boardMeetings: z.array(z.string()).nullable().optional(),
  calendarYear: z.number().int().min(1900).max(2100).nullable().optional(),
  totalBoardStrength: z.number().int().min(0).nullable().optional(),
  // AGM + filing
  agmDates: z.array(z.string()).nullable().optional(),
  financialYearEnd: z.string().nullable().optional(),
  firstFinancialYearEnd: z.string().nullable().optional(),
  aoc4FiledOn: z.string().nullable().optional(),
  annualReturnFiledOn: z.string().nullable().optional(),
  annualReturnFiledFys: z.array(z.string()).nullable().optional(),
  firstAuditorAppointedOn: z.string().nullable().optional(),
  specialResolutionsS117: z.array(z.tuple([z.string(), z.string().nullable()])).nullable().optional(),
  financialsSentOn: z.string().nullable().optional(),
  chargesS77: z.array(z.tuple([z.string(), z.string().nullable()])).nullable().optional(),
  registeredOfficeFrom: z.string().nullable().optional(),
  specialResolutionForExcessDirectors: z.boolean().nullable().optional(),
  residentDirectorDays: z.number().int().min(0).nullable().optional(),
  residencyFinancialYear: z.string().nullable().optional(),
  incorporatedThisFinancialYear: z.boolean().nullable().optional(),
  readOn: z.string().nullable().optional(),
  // entity graph (s.184/185)
  entityGraph: entityGraphSchema,
  // s.180
  proposedBorrowingAmount: z.number().int().min(0).nullable().optional(),
  isTempBankerLoan: z.boolean().nullable().optional(),
  // s.186
  proposedInvestmentAmount: z.number().int().min(0).nullable().optional(),
  isWosJvHolding: z.boolean().nullable().optional(),
  // s.188 — values must match s188.ts Category type exactly
  rptCategory: z.enum([
    "SALE_PURCHASE_SUPPLY", "PROPERTY", "LEASING",
    "SERVICES", "OFFICE_PROFIT", "UNDERWRITING",
  ]).nullable().optional(),
  rptAggregateAmount: z.number().int().min(0).nullable().optional(),
  isRptOrdinaryCourseArmLength: z.boolean().nullable().optional(),
  isRptWosConsolidated: z.boolean().nullable().optional(),
  // s.185
  loanRecipient: z.string().nullable().optional(),
  isLoanWos: z.boolean().nullable().optional(),
  isOrdinaryBusinessLender: z.boolean().nullable().optional(),
  // s.184
  interestedDirector: z.string().nullable().optional(),
  contractCounterparty: z.string().nullable().optional(),
  s184DisclosureMade: z.boolean().nullable().optional(),
  s184DirectorAbstained: z.boolean().nullable().optional(),
}).optional();

const checkSchema = z.object({
  profile: profileSchema,
  evidence: evidenceSchema,
});

// ── helpers ─────────────────────────────────────────────────────────────────

function toFigure(raw: { amount: number; financialYear: string } | null | undefined): Figure | null {
  if (!raw) return null;
  return { amount: new Money(raw.amount), financialYear: raw.financialYear };
}

function toMoney(rupees: number | null | undefined): Money | null {
  if (rupees == null) return null;
  return new Money(rupees);
}

function hydrate(raw: z.infer<typeof profileSchema>): CompanyProfile {
  return {
    ...raw,
    paidUpCapital: toFigure(raw.paidUpCapital),
    turnover: toFigure(raw.turnover),
    netWorth: toFigure(raw.netWorth),
    netProfit: toFigure(raw.netProfit),
    freeReserves: toFigure(raw.freeReserves),
    securitiesPremium: toFigure(raw.securitiesPremium),
    borrowings: toFigure(raw.borrowings),
    depositsAccepted: toFigure(raw.depositsAccepted),
  };
}

function hydrateEntityGraph(raw: z.infer<typeof entityGraphSchema>): EntityGraph | null {
  if (!raw) return null;
  let g = new EntityGraph();
  for (const e of raw.entities) g = g.withEntity({ id: e.id, kind: e.kind as Kind });
  for (const r of raw.relationships) {
    g = g.withRelationship({
      src: r.src,
      rel: r.rel as Rel,
      dst: r.dst,
      asOf: r.asOf ?? null,
      percent: r.percent ?? null,
      basis: r.basis,
    });
  }
  if (raw.completeness) {
    for (const c of raw.completeness) {
      if (c.direction === "OUT") g = g.declareComplete(c.entity, c.rel as Rel);
      else g = g.declareCompleteInto(c.entity, c.rel as Rel);
    }
  }
  return g;
}

function hydrateEvidence(raw: z.infer<typeof evidenceSchema>): Evidence {
  if (!raw) return {};
  return {
    ...raw,
    proposedBorrowingAmount: toMoney(raw.proposedBorrowingAmount),
    proposedInvestmentAmount: toMoney(raw.proposedInvestmentAmount),
    rptAggregateAmount: toMoney(raw.rptAggregateAmount),
    entityGraph: hydrateEntityGraph(raw.entityGraph ?? null),
  } as Evidence;
}

// ── routes ──────────────────────────────────────────────────────────────────

indianLawRouter.post(
  "/compliance-check",
  requireAuth,
  asyncRoute(async (req, res) => {
    const parsed = checkSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: parsed.error.flatten() });
      return;
    }

    const profile = hydrate(parsed.data.profile);
    const evidence = hydrateEvidence(parsed.data.evidence);
    const rows = build(profile, REGISTER, evidence);
    const summary = render(profile, rows);

    res.json({
      success: true,
      data: {
        rows: rows.map((r) => ({
          ...r,
          // Row is already a plain object — just forward it
        })),
        summary,
        totalObligations: rows.length,
        needsAttention: rows.filter((r) => r.needsAttention).length,
        satisfied: rows.filter((r) => r.state === "APPLIES_SATISFIED").length,
        notSatisfied: rows.filter((r) => r.state === "APPLIES_NOT_SATISFIED").length,
        undetermined: rows.filter((r) => r.state === "APPLIES_UNDETERMINED").length,
        doesNotApply: rows.filter((r) => r.state === "DOES_NOT_APPLY").length,
      },
    });
  }),
);

const askSchema = z.object({
  question: z.string().trim().min(1).max(4000),
  companyProfile: profileSchema.optional(),
});

indianLawRouter.post(
  "/ask",
  requireAuth,
  asyncRoute(async (req, res) => {
    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: parsed.error.flatten() });
      return;
    }

    const { question } = parsed.data;
    const textBlocks: { type: string; text: string }[] = [];
    const citations: {
      provision: string;
      text: string;
      sourceId: string;
      sourceVersion: string;
      sourceUrl: string;
      publisher: string;
      status: string;
    }[] = [];
    let status: "EVIDENCE_ONLY" | "SCENARIO_ANALYSIS" | "ABSTAINED" | "BLOCKED" | "SOURCE_UNAVAILABLE" = "EVIDENCE_ONLY";

    // This compatibility route uses the same bundled corpus and rights gate as
    // native legal research. It never claims that retrieval generated an answer.
    const sourceRightsApproved =
      process.env.PLACEDON_SOURCE_CENTRAL_CORPORATE_LAW_COMMERCIAL_USE_APPROVED === "true" &&
      process.env.PLACEDON_SOURCE_CENTRAL_CORPORATE_LAW_AI_PROCESSING_APPROVED === "true" &&
      process.env.PLACEDON_SOURCE_CENTRAL_CORPORATE_LAW_DISPLAY_APPROVED === "true";
    let passages: Awaited<ReturnType<typeof retrieveIndianCorporateLaw>> = [];
    if (!sourceRightsApproved) {
      status = "BLOCKED";
      textBlocks.push({
        type: "info",
        text: "The bundled legislation source is available, but its usage rights have not been approved for this workspace. No source retrieval or model generation was performed.",
      });
    } else {
      try {
        passages = await retrieveIndianCorporateLaw({
          question,
          task: "held_law",
          sourceIds: ["in.central_corporate_law"],
          limit: 6,
        });
      } catch {
        status = "SOURCE_UNAVAILABLE";
        textBlocks.push({
          type: "info",
          text: "The selected legislation corpus could not be read. No answer was generated; retry after the source is restored.",
        });
      }
    }

    // 3. If profile provided, run obligation engine for relevant obligations
    if (parsed.data.companyProfile) {
      const profile = hydrate(parsed.data.companyProfile);
      const rows = build(profile, REGISTER, {});
      const qLower = question.toLowerCase();
      const relevant = rows.filter((r) => {
        const haystack = `${r.obligationId} ${r.duty} ${r.provision} ${r.basis ?? ""}`.toLowerCase();
        const terms = qLower.split(/\s+/).filter((t) => t.length > 2);
        return terms.some((t) => haystack.includes(t));
      });

      if (relevant.length > 0) {
        status = "SCENARIO_ANALYSIS";
        for (const r of relevant.slice(0, 5)) {
          textBlocks.push({
            type: "obligation",
            text: `${r.duty} (${r.provision}) — ${r.state.replace(/_/g, " ").toLowerCase()}. ${r.basis ?? ""}`.trim(),
          });
        }
      } else {
        const summary = render(profile, rows);
        textBlocks.push({ type: "summary", text: summary });
        status = "SCENARIO_ANALYSIS";
      }
    }

    // Return evidence with its bundled source provenance. This is evidence
    // retrieval, not a generated legal explanation or a verified statement of
    // law in force on a historical date.
    for (const p of passages) {
      const snippet = typeof p.text === "string" ? p.text.slice(0, 500) : "";
      citations.push({
        provision: `${p.actName ?? "Companies Act 2013"}, ${p.sectionTitle ?? `s.${p.sectionNumber}`}`,
        text: snippet,
        sourceId: p.sourceId,
        sourceVersion: p.sourceVersion,
        sourceUrl: p.sourceUrl,
        publisher: p.publisher,
        status: p.actStatus,
      });
    }

    if (status === "EVIDENCE_ONLY" && textBlocks.length === 0 && citations.length === 0) {
      status = "ABSTAINED";
      textBlocks.push({
        type: "info",
        text: "No matching provision was found in the selected five-Act corpus. No generated answer was produced. Try narrowing the Act or section in your question.",
      });
    } else if (status === "EVIDENCE_ONLY" && textBlocks.length === 0 && citations.length > 0) {
      textBlocks.push({
        type: "info",
        text: `Found ${citations.length} passage${citations.length !== 1 ? "s" : ""} in the bundled legislation corpus. This is source evidence only; no generated legal explanation was produced.`,
      });
    }

    res.json({
      success: true,
      data: { status, text_blocks: textBlocks, citations },
    });
  }),
);

indianLawRouter.get(
  "/obligations",
  requireAuth,
  asyncRoute(async (_req, res) => {
    res.json({
      success: true,
      data: REGISTER.map((o) => ({
        obligationId: o.obligationId,
        duty: o.duty,
        provision: o.provision,
        evidenceNeeded: o.evidenceNeeded,
      })),
    });
  }),
);
