import { Router } from "express";
import { z } from "zod";
import { asyncRoute } from "../../middleware/asyncRoute.js";
import { requireAuth } from "../../middleware/auth.js";
import { Money } from "./companyProfile.js";
import { build, render, REGISTER } from "./obligations.js";
import type { CompanyProfile, Figure, Evidence } from "./obligations.js";
import { searchKeyword, getSection } from "../legal-research/legalResearch.indianLaw.js";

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

const evidenceSchema = z.object({
  proposedBorrowingAmount: z.number().int().min(0).nullable().optional(),
  proposedInvestmentAmount: z.number().int().min(0).nullable().optional(),
  rptCategory: z.enum([
    "SALE_PURCHASE_SUPPLY", "LEASING_PROPERTY", "AVAILING_SERVICES",
    "APPOINTMENT", "REMUNERATION", "OFFICE_PROFIT", "UNDERWRITING",
  ]).nullable().optional(),
  rptAggregateAmount: z.number().int().min(0).nullable().optional(),
  isRptOrdinaryCourseArmLength: z.boolean().nullable().optional(),
  isRptWosConsolidated: z.boolean().nullable().optional(),
  isTempBankerLoan: z.boolean().nullable().optional(),
  isWosJvHolding: z.boolean().nullable().optional(),
  loanRecipient: z.string().nullable().optional(),
  isLoanWos: z.boolean().nullable().optional(),
  isOrdinaryBusinessLender: z.boolean().nullable().optional(),
  interestedDirector: z.string().nullable().optional(),
  contractCounterparty: z.string().nullable().optional(),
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

function hydrateEvidence(raw: z.infer<typeof evidenceSchema>): Evidence {
  if (!raw) return {};
  return {
    ...raw,
    proposedBorrowingAmount: toMoney(raw.proposedBorrowingAmount),
    proposedInvestmentAmount: toMoney(raw.proposedInvestmentAmount),
    rptAggregateAmount: toMoney(raw.rptAggregateAmount),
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
    const citations: { provision: string; text: string }[] = [];
    let status = "ANSWERED";

    // 1. Search statutory DB for relevant sections
    let passages: ReturnType<typeof searchKeyword> = [];
    try {
      passages = searchKeyword(question, undefined, 6);
    } catch {
      // DB may not be available — degrade gracefully
    }

    // 2. Extract explicit section reference for direct lookup
    const sectionMatch = question.match(/\b(?:section|sec\.?|s\.?)\s*(\d+[a-zA-Z]?)\b/i);
    if (sectionMatch && passages.length === 0) {
      try {
        const direct = getSection("CA", sectionMatch[1]);
        if (direct) passages = [direct];
      } catch { /* DB unavailable */ }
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
        for (const r of relevant.slice(0, 5)) {
          textBlocks.push({
            type: "obligation",
            text: `${r.duty} (${r.provision}) — ${r.state.replace(/_/g, " ").toLowerCase()}. ${r.basis ?? ""}`.trim(),
          });
        }
      } else {
        const summary = render(profile, rows);
        textBlocks.push({ type: "summary", text: summary });
      }
    }

    // 4. Add statutory passages as citations
    for (const p of passages) {
      const snippet = typeof p.text === "string" ? p.text.slice(0, 500) : "";
      citations.push({
        provision: `${p.actName ?? "Companies Act 2013"}, ${p.sectionTitle ?? `s.${p.sectionNumber}`}`,
        text: snippet,
      });
    }

    if (textBlocks.length === 0 && citations.length === 0) {
      status = "ABSTAINED";
      textBlocks.push({
        type: "info",
        text: "No matching obligations or statutory provisions were found for this question. Try rephrasing or provide a company profile for obligation-specific analysis.",
      });
    } else if (textBlocks.length === 0 && citations.length > 0) {
      textBlocks.push({
        type: "info",
        text: `Found ${citations.length} relevant statutory provision${citations.length !== 1 ? "s" : ""}. See citations below.`,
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
