import { describe, it, expect } from "vitest";
import {
  build, render, REGISTER,
  APPLIES_SATISFIED, APPLIES_NOT_SATISFIED, APPLIES_UNDETERMINED,
  DOES_NOT_APPLY, CANNOT_DETERMINE, IN_PROGRESS,
  ROW_STATES,
  type Evidence, type Row,
} from "../obligations.js";
import type { CompanyProfile } from "../companyProfile.js";
import { Money } from "../companyProfile.js";

function fig(crore: number, fy = "2024-25") {
  return { amount: Money.crore(crore), financialYear: fy };
}

const common = { incorporationDate: "2019-06-01", asOf: "2025-10-01" } as const;

function prof(cls: "private" | "public" | "opc", extra: Partial<CompanyProfile> = {}): CompanyProfile {
  return { companyClass: cls, ...common, ...extra } as CompanyProfile;
}

function row(rows: Row[], oid: string): Row {
  const r = rows.find((x) => x.obligationId === oid);
  if (!r) throw new Error(`${oid} not in [${rows.map((x) => x.obligationId).join(", ")}]`);
  return r;
}

// ── register shape ──────────────────────────────────────────────────────────
describe("REGISTER", () => {
  it("has 21 obligations", () => { expect(REGISTER).toHaveLength(21); });
  it("every obligation has a unique id", () => {
    const ids = REGISTER.map((o) => o.obligationId);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("limbs_not_decided are never empty strings", () => {
    for (const o of REGISTER)
      for (const limb of o.limbsNotDecided ?? [])
        expect(limb.trim()).not.toBe("");
  });
  it("at least one obligation declares an undecided limb", () => {
    expect(REGISTER.some((o) => (o.limbsNotDecided?.length ?? 0) > 0)).toBe(true);
  });
});

// ── build produces valid rows from every company shape ──────────────────────
describe("build basics", () => {
  const bare = prof("private");
  const pub = prof("public");
  const opc = prof("opc");

  it("produces a row for every REGISTER entry", () => {
    expect(build(bare)).toHaveLength(REGISTER.length);
    expect(build(pub)).toHaveLength(REGISTER.length);
  });

  it("every row state is one of the five", () => {
    for (const r of build(bare)) expect(ROW_STATES).toContain(r.state);
    for (const r of build(pub)) expect(ROW_STATES).toContain(r.state);
  });

  it("no row claims compliance without facts", () => {
    for (const p of [bare, pub, opc])
      for (const r of build(p))
        expect(r.state).not.toBe(APPLIES_SATISFIED);
  });

  it("every undetermined duty names missing evidence", () => {
    const appl = build(pub).filter((r) => r.state === APPLIES_UNDETERMINED);
    expect(appl.length).toBeGreaterThan(0);
    for (const r of appl) expect(r.missingFacts.length).toBeGreaterThan(0);
  });
});

// ── s.96 AGM ────────────────────────────────────────────────────────────────
describe("s.96 AGM", () => {
  const pub = prof("public");
  const opc = prof("opc");

  it("does not apply to an OPC", () => {
    expect(row(build(opc), "CA13-S96-AGM").state).toBe(DOES_NOT_APPLY);
  });

  it("two AGMs within 15 months: gap passes, row stays undetermined (other limbs)", () => {
    const ev: Evidence = { agmDates: ["2024-08-20", "2025-09-15"] };
    const r = row(build(pub, REGISTER, ev), "CA13-S96-AGM");
    expect(r.basis).toContain("within the fifteen-month limit");
    expect(r.state).toBe(APPLIES_UNDETERMINED);
  });

  it("gap beyond 15 months fails", () => {
    const ev: Evidence = { agmDates: ["2024-08-20", "2025-12-30"] };
    const r = row(build(pub, REGISTER, ev), "CA13-S96-AGM");
    expect(r.state).toBe(APPLIES_NOT_SATISFIED);
    expect(r.basis).toContain("exceeds");
  });

  it("told there were none is a finding, not an unknown", () => {
    const none: Evidence = { agmDates: [] };
    const silent: Evidence = {};
    const rNone = row(build(pub, REGISTER, none), "CA13-S96-AGM");
    const rSilent = row(build(pub, REGISTER, silent), "CA13-S96-AGM");
    expect(rNone.state).toBe(APPLIES_NOT_SATISFIED);
    expect(rSilent.state).toBe(APPLIES_UNDETERMINED);
    expect(rNone.state).not.toBe(rSilent.state);
  });

  it("a year with no AGM fails even inside the gap", () => {
    const ev: Evidence = { agmDates: ["2023-12-31", "2025-01-31"] };
    const r = row(build(prof("private"), REGISTER, ev), "CA13-S96-AGM");
    expect(r.state).toBe(APPLIES_NOT_SATISFIED);
    expect(r.basis).toContain("2024");
  });

  it("first AGM past nine months fails", () => {
    const ev: Evidence = { agmDates: ["2025-02-01"], firstFinancialYearEnd: "2024-03-31" };
    const r = row(build(pub, REGISTER, ev), "CA13-S96-AGM");
    expect(r.state).toBe(APPLIES_NOT_SATISFIED);
    expect(r.basis).toContain("nine-month limit");
  });

  it("AGM past six months from FY end fails", () => {
    const ev: Evidence = { agmDates: ["2024-08-20", "2025-11-05"], financialYearEnd: "2025-03-31" };
    const r = row(build(pub, REGISTER, ev), "CA13-S96-AGM");
    expect(r.state).toBe(APPLIES_NOT_SATISFIED);
    expect(r.basis).toContain("six-month limit");
  });
});

// ── s.149(1) board size ─────────────────────────────────────────────────────
describe("s.149(1) board size", () => {
  it("two directors fails a public company minimum of three", () => {
    const r = row(build(prof("public", { directorCount: 2 })), "CA13-S149-BOARD-SIZE");
    expect(r.state).toBe(APPLIES_NOT_SATISFIED);
    expect(r.basis).toContain("minimum of 3");
  });

  it("two directors meets the private minimum", () => {
    const r = row(build(prof("private", { directorCount: 2 })), "CA13-S149-BOARD-SIZE");
    expect(r.state).not.toBe(APPLIES_NOT_SATISFIED);
    expect(r.basis).toContain("minimum of 2");
  });

  it("sixteen directors without special resolution is undetermined", () => {
    const r = row(build(prof("public", { directorCount: 16 })), "CA13-S149-BOARD-SIZE");
    expect(r.state).toBe(APPLIES_UNDETERMINED);
    expect(r.basis).toContain("special resolution");
  });

  it("sixteen directors with SR=true is permitted", () => {
    const ev: Evidence = { specialResolutionForExcessDirectors: true };
    const r = row(build(prof("public", { directorCount: 16 }), REGISTER, ev), "CA13-S149-BOARD-SIZE");
    expect(r.basis).toContain("permitted by the special resolution");
  });

  it("sixteen directors with SR=false fails", () => {
    const ev: Evidence = { specialResolutionForExcessDirectors: false };
    const r = row(build(prof("public", { directorCount: 16 }), REGISTER, ev), "CA13-S149-BOARD-SIZE");
    expect(r.state).toBe(APPLIES_NOT_SATISFIED);
  });
});

// ── s.149(3) resident director ──────────────────────────────────────────────
describe("s.149(3) resident director", () => {
  it("182 days passes", () => {
    const ev: Evidence = { residentDirectorDays: 182 };
    const r = row(build(prof("private"), REGISTER, ev), "CA13-S149-3-RESIDENT");
    expect(r.state).toBe(APPLIES_SATISFIED);
  });

  it("181 days fails", () => {
    const ev: Evidence = { residentDirectorDays: 181 };
    const r = row(build(prof("private"), REGISTER, ev), "CA13-S149-3-RESIDENT");
    expect(r.state).toBe(APPLIES_NOT_SATISFIED);
  });

  it("company incorporated this FY gets proportionate treatment", () => {
    const ev: Evidence = { residentDirectorDays: 300, incorporatedThisFinancialYear: true };
    const r = row(build(prof("private"), REGISTER, ev), "CA13-S149-3-RESIDENT");
    expect(r.state).toBe(APPLIES_UNDETERMINED);
    expect(r.basis.toLowerCase()).toContain("proportionate");
  });
});

// ── s.137 AOC-4 ─────────────────────────────────────────────────────────────
describe("s.137 AOC-4", () => {
  it("filing on day 30 is in time", () => {
    const ev: Evidence = { agmDates: ["2025-09-15"], aoc4FiledOn: "2025-10-15" };
    expect(row(build(prof("public"), REGISTER, ev), "CA13-S137-AOC4").state).toBe(APPLIES_SATISFIED);
  });

  it("filing on day 31 is late", () => {
    const ev: Evidence = { agmDates: ["2025-09-15"], aoc4FiledOn: "2025-10-16" };
    expect(row(build(prof("public"), REGISTER, ev), "CA13-S137-AOC4").state).toBe(APPLIES_NOT_SATISFIED);
  });
});

// ── s.92 annual return ──────────────────────────────────────────────────────
describe("s.92 annual return", () => {
  it("no AGM does not postpone the return", () => {
    const ev: Evidence = { agmDates: [], financialYearEnd: "2025-03-31", annualReturnFiledOn: "2026-01-10" };
    const r = row(build(prof("public"), REGISTER, ev), "CA13-S92-RETURN");
    expect(r.state).toBe(APPLIES_NOT_SATISFIED);
    expect(r.basis).toContain("should have been held");
  });
});

// ── s.135 CSR ───────────────────────────────────────────────────────────────
describe("s.135 CSR", () => {
  it("net profit above 5 crore attaches the duty", () => {
    const p = prof("public", { netProfit: fig(6) });
    const r = row(build(p), "CA13-S135-CSR");
    expect(r.state).toBe(APPLIES_UNDETERMINED);
    expect(r.basis).toContain("net profit");
  });

  it("all three below does not apply", () => {
    const p = prof("public", { netWorth: fig(10), turnover: fig(20), netProfit: fig(2) });
    expect(row(build(p), "CA13-S135-CSR").state).toBe(DOES_NOT_APPLY);
  });

  it("below on known but unknown figures cannot be ruled out", () => {
    const p = prof("public", { netProfit: fig(2) });
    expect(row(build(p), "CA13-S135-CSR").state).toBe(CANNOT_DETERMINE);
  });
});

// ── s.177 audit committee ───────────────────────────────────────────────────
describe("s.177 audit committee", () => {
  it("listed public company is caught", () => {
    const r = row(build(prof("public", { isListed: true })), "CA13-S177-AUDIT-CTTE");
    expect([APPLIES_UNDETERMINED, APPLIES_SATISFIED, APPLIES_NOT_SATISFIED]).toContain(r.state);
  });

  it("non-listed company refuses naming S-177-RULES", () => {
    const r = row(build(prof("private")), "CA13-S177-AUDIT-CTTE");
    expect(r.state).toBe(CANNOT_DETERMINE);
    expect(r.blockedBy).toBe("S-177-RULES");
  });
});

// ── s.203 KMP ───────────────────────────────────────────────────────────────
describe("s.203 KMP", () => {
  it("refuses naming S-203-RULES", () => {
    const r = row(build(prof("public", { isListed: true })), "CA13-S203-KMP");
    expect(r.state).toBe(CANNOT_DETERMINE);
    expect(r.blockedBy).toBe("S-203-RULES");
  });
});

// ── expansion batch 2 ───────────────────────────────────────────────────────
describe("s.164(2)(a) disqualification", () => {
  it("three-year gap triggers disqualification", () => {
    const ev: Evidence = { annualReturnFiledFys: ["2020-21", "2024-25"] };
    const r = row(build(prof("public", { latestFinancialYear: "2024-25" }), REGISTER, ev), "CA13-S164-2A-DISQ");
    expect(r.state).toBe(APPLIES_NOT_SATISFIED);
    expect(r.basis.toLowerCase()).toContain("disqualif");
  });
});

describe("s.139 auditor", () => {
  it("first auditor on time is undetermined (AGM/rotation limbs)", () => {
    const ev: Evidence = { firstAuditorAppointedOn: "2019-06-25" };
    expect(row(build(prof("private"), REGISTER, ev), "CA13-S139-AUDITOR").state).toBe(APPLIES_UNDETERMINED);
  });

  it("first auditor 61 days after incorporation fails", () => {
    const ev: Evidence = { firstAuditorAppointedOn: "2019-08-01" };
    expect(row(build(prof("private"), REGISTER, ev), "CA13-S139-AUDITOR").state).toBe(APPLIES_NOT_SATISFIED);
  });
});

describe("s.117 special resolution filing", () => {
  it("filed within 30 days passes", () => {
    const ev: Evidence = { specialResolutionsS117: [["2025-06-01", "2025-06-20"]] };
    expect(row(build(prof("public"), REGISTER, ev), "CA13-S117-SPECIAL-RES").state).toBe(APPLIES_SATISFIED);
  });

  it("filed after 30 days fails", () => {
    const ev: Evidence = { specialResolutionsS117: [["2025-06-01", "2025-07-15"]] };
    expect(row(build(prof("public"), REGISTER, ev), "CA13-S117-SPECIAL-RES").state).toBe(APPLIES_NOT_SATISFIED);
  });

  it("passed but never filed is a defect", () => {
    const ev: Evidence = { specialResolutionsS117: [["2025-06-01", null]] };
    expect(row(build(prof("public"), REGISTER, ev), "CA13-S117-SPECIAL-RES").state).toBe(APPLIES_NOT_SATISFIED);
  });
});

describe("s.136 circulate financials", () => {
  it("sent 26 days before AGM passes", () => {
    const ev: Evidence = { financialsSentOn: "2025-08-20", agmDates: ["2025-09-15"] };
    expect(row(build(prof("public"), REGISTER, ev), "CA13-S136-CIRCULATE-FS").state).toBe(APPLIES_SATISFIED);
  });

  it("sent 14 days before AGM fails", () => {
    const ev: Evidence = { financialsSentOn: "2025-09-01", agmDates: ["2025-09-15"] };
    expect(row(build(prof("public"), REGISTER, ev), "CA13-S136-CIRCULATE-FS").state).toBe(APPLIES_NOT_SATISFIED);
  });

  it("exactly 21 days passes", () => {
    const ev: Evidence = { financialsSentOn: "2025-08-25", agmDates: ["2025-09-15"] };
    expect(row(build(prof("public"), REGISTER, ev), "CA13-S136-CIRCULATE-FS").state).toBe(APPLIES_SATISFIED);
  });
});

describe("s.77 charge registration", () => {
  it("within 30 days passes", () => {
    const ev: Evidence = { chargesS77: [["2025-03-01", "2025-03-25"]] };
    expect(row(build(prof("public"), REGISTER, ev), "CA13-S77-CHARGE-REG").state).toBe(APPLIES_SATISFIED);
  });

  it("after 30 days fails", () => {
    const ev: Evidence = { chargesS77: [["2025-03-01", "2025-04-15"]] };
    expect(row(build(prof("public"), REGISTER, ev), "CA13-S77-CHARGE-REG").state).toBe(APPLIES_NOT_SATISFIED);
  });

  it("created but never registered is a defect", () => {
    const ev: Evidence = { chargesS77: [["2025-03-01", null]] };
    expect(row(build(prof("public"), REGISTER, ev), "CA13-S77-CHARGE-REG").state).toBe(APPLIES_NOT_SATISFIED);
  });
});

describe("s.12 registered office", () => {
  it("within 30 days passes", () => {
    const ev: Evidence = { registeredOfficeFrom: "2019-06-15" };
    expect(row(build(prof("private"), REGISTER, ev), "CA13-S12-REG-OFFICE").state).toBe(APPLIES_SATISFIED);
  });

  it("61 days after incorporation fails", () => {
    const ev: Evidence = { registeredOfficeFrom: "2019-08-01" };
    expect(row(build(prof("private"), REGISTER, ev), "CA13-S12-REG-OFFICE").state).toBe(APPLIES_NOT_SATISFIED);
  });
});

// ── THE INVARIANT: partial pass never renders as full pass ──────────────────
describe("partial-pass invariant", () => {
  const partial = new Set(REGISTER.filter((o) => (o.limbsNotDecided?.length ?? 0) > 0).map((o) => o.obligationId));

  it("no obligation with an undecided limb renders APPLIES_SATISFIED", () => {
    for (const p of [prof("private"), prof("public"), prof("opc")]) {
      for (const ev of [undefined, { agmDates: ["2024-08-20", "2025-09-15"] } as Evidence]) {
        for (const r of build(p, REGISTER, ev)) {
          if (partial.has(r.obligationId))
            expect(r.state).not.toBe(APPLIES_SATISFIED);
        }
      }
    }
  });
});

// ── transaction decider integration ────────────────────────────────────────
describe("transaction deciders through build()", () => {
  const p = prof("private", {
    paidUpCapital: fig(10),
    freeReserves: fig(5),
    securitiesPremium: fig(5),
    turnover: fig(100),
    netWorth: fig(500),
  });

  it("s180 within limit → APPLIES_UNDETERMINED (has limbsNotDecided)", () => {
    const ev: Evidence = { proposedBorrowingAmount: Money.crore(15) };
    const rows = build(p, REGISTER, ev);
    const r = row(rows, "CA13-S180-BORROWING-LIMIT");
    expect(r.state).toBe(APPLIES_UNDETERMINED);
    expect(r.basis).toContain("within");
  });

  it("s180 exceeds → APPLIES_NOT_SATISFIED", () => {
    const ev: Evidence = { proposedBorrowingAmount: Money.crore(25) };
    const rows = build(p, REGISTER, ev);
    const r = row(rows, "CA13-S180-BORROWING-LIMIT");
    expect(r.state).toBe(APPLIES_NOT_SATISFIED);
    expect(r.basis).toContain("exceeds");
  });

  it("s186 within ceiling → APPLIES_UNDETERMINED (has limbsNotDecided)", () => {
    const ev: Evidence = { proposedInvestmentAmount: Money.crore(10) };
    const rows = build(p, REGISTER, ev);
    const r = row(rows, "CA13-S186-LOAN-INVESTMENT");
    expect(r.state).toBe(APPLIES_UNDETERMINED);
    expect(r.basis).toContain("within");
  });

  it("s188 board only → APPLIES_UNDETERMINED (has limbsNotDecided)", () => {
    const ev: Evidence = { rptCategory: "SALE_PURCHASE_SUPPLY" as const, rptAggregateAmount: Money.crore(5) };
    const rows = build(p, REGISTER, ev);
    const r = row(rows, "CA13-S188-RPT");
    expect(r.state).toBe(APPLIES_UNDETERMINED);
    expect(r.basis).toContain("Board approval");
  });

  it("s188 needs members → APPLIES_NOT_SATISFIED", () => {
    const ev: Evidence = { rptCategory: "SALE_PURCHASE_SUPPLY" as const, rptAggregateAmount: Money.crore(15) };
    const rows = build(p, REGISTER, ev);
    const r = row(rows, "CA13-S188-RPT");
    expect(r.state).toBe(APPLIES_NOT_SATISFIED);
    expect(r.basis).toContain("members");
  });

  it("s180 without evidence → APPLIES_UNDETERMINED with explanation", () => {
    const rows = build(p, REGISTER, {});
    const r = row(rows, "CA13-S180-BORROWING-LIMIT");
    expect(r.state).toBe(APPLIES_UNDETERMINED);
    expect(r.basis).toContain("no proposed borrowing");
  });
});

// ── render ──────────────────────────────────────────────────────────────────
describe("render", () => {
  it("produces a string with the right markers", () => {
    const out = render(prof("public"), build(prof("public")));
    expect(out).toContain("No row claims compliance");
    expect(out).toContain("need attention");
  });
});
