/**
 * The company facts a Companies Act obligation is decided against.
 *
 * Holds facts only — no statutory threshold appears in this file. A threshold
 * is dated law that changes by amendment and by delegated rule, so it belongs
 * in a sourced rule table, not baked into a schema.
 *
 * Unknown is a value, not a zero. Every field may be null, and null means
 * "we were not told". An unknown turnover produces "need this to decide"
 * rather than a quiet DOES_NOT_APPLY.
 *
 * Ported from: checker/company_profile.py (placedon-law-backend)
 */

export type CompanyClass = "private" | "public" | "opc";

/** A financial year in the Indian form, e.g. "2024-25". */
export type FinancialYear = string;

/** A rupee amount. Whole rupees only — never lakhs, never crores. */
export class Money {
  readonly rupees: number;

  constructor(rupees: number) {
    if (!Number.isInteger(rupees)) {
      throw new TypeError(
        `Money takes whole rupees as an integer, got ${typeof rupees === "number" ? rupees : typeof rupees}`,
      );
    }
    if (rupees < 0) {
      throw new RangeError(
        "a negative rupee amount is not a figure this decides on",
      );
    }
    this.rupees = rupees;
  }

  static lakh(n: number): Money {
    return new Money(Math.round(n * 100_000));
  }

  static crore(n: number): Money {
    return new Money(Math.round(n * 10_000_000));
  }

  toString(): string {
    if (this.rupees >= 10_000_000) {
      return `₹${this.rupees / 10_000_000} crore`;
    }
    if (this.rupees >= 100_000) {
      return `₹${this.rupees / 100_000} lakh`;
    }
    return `₹${this.rupees.toLocaleString("en-IN")}`;
  }
}

/** An amount bound to the financial year it speaks to. */
export interface Figure {
  readonly amount: Money;
  readonly financialYear: FinancialYear;
}

export function figureToString(f: Figure): string {
  return `${f.amount} (FY ${f.financialYear})`;
}

export class FigureYearError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FigureYearError";
  }
}

export interface CompanyProfile {
  // ── what the company is ───────────────────────────────────────────────
  readonly companyClass: CompanyClass;
  readonly incorporationDate: string; // ISO date
  readonly asOf: string; // the date this profile speaks to
  readonly cin?: string | null;

  // ── status flags that switch whole obligation sets on or off ───────────
  readonly isListed?: boolean | null;
  readonly isSection8?: boolean | null;
  readonly isGovernmentCompany?: boolean | null;
  readonly isNidhi?: boolean | null;
  readonly isProducerCompany?: boolean | null;
  readonly governedBySpecialAct?: boolean | null;
  readonly isHoldingCompany?: boolean | null;
  readonly isSubsidiaryCompany?: boolean | null;
  readonly isDormant?: boolean | null;

  // ── figures, each bound to its financial year ─────────────────────────
  readonly paidUpCapital?: Figure | null;
  readonly turnover?: Figure | null;
  readonly netWorth?: Figure | null;
  readonly netProfit?: Figure | null;
  readonly freeReserves?: Figure | null;
  readonly securitiesPremium?: Figure | null;
  readonly borrowings?: Figure | null;
  readonly depositsAccepted?: Figure | null;

  // ── counts ────────────────────────────────────────────────────────────
  readonly memberCount?: number | null;
  readonly directorCount?: number | null;
  readonly independentDirectorCount?: number | null;
  readonly womenDirectorCount?: number | null;

  readonly latestFinancialYear?: FinancialYear | null;
  readonly notes?: readonly string[];
}

const FIGURE_FIELDS = new Set([
  "paidUpCapital",
  "freeReserves",
  "securitiesPremium",
  "turnover",
  "netWorth",
  "netProfit",
  "borrowings",
  "depositsAccepted",
]);

const ALL_FIELDS: readonly string[] = [
  "companyClass", "incorporationDate", "asOf", "cin",
  "isListed", "isSection8", "isGovernmentCompany", "isNidhi",
  "isProducerCompany", "governedBySpecialAct", "isHoldingCompany",
  "isSubsidiaryCompany", "isDormant",
  "paidUpCapital", "freeReserves", "securitiesPremium",
  "turnover", "netWorth", "netProfit",
  "borrowings", "depositsAccepted",
  "memberCount", "directorCount", "independentDirectorCount",
  "womenDirectorCount", "latestFinancialYear",
];

/** Field access for the applicability evaluator. */
export function profileGet(
  p: CompanyProfile,
  name: string,
): number | boolean | string | null | undefined {
  const v = (p as unknown as Record<string, unknown>)[name];
  if (v == null) return null;
  if (FIGURE_FIELDS.has(name) && typeof v === "object" && "amount" in v) {
    return (v as Figure).amount.rupees;
  }
  if (v instanceof Money) return v.rupees;
  return v as number | boolean | string;
}

/** A figure's rupee amount, refusing if it speaks to a different year. */
export function amountFor(
  p: CompanyProfile,
  name: string,
  financialYear: FinancialYear,
): number | null {
  const v = (p as unknown as Record<string, unknown>)[name] as Figure | null | undefined;
  if (v == null) return null;
  if (!v.amount || !v.financialYear) {
    throw new TypeError(`${name} is not a Figure`);
  }
  if (v.financialYear !== financialYear) {
    throw new FigureYearError(
      `${name} is stated for FY ${v.financialYear}, but the test asks ` +
        `for FY ${financialYear} — a figure from the wrong year cannot answer this`,
    );
  }
  return v.amount.rupees;
}

/** Fields we were not told. What a reviewer must supply to get further. */
export function unknowns(p: CompanyProfile): string[] {
  const obj = p as unknown as Record<string, unknown>;
  return ALL_FIELDS.filter((k) => obj[k] == null);
}

export function known(p: CompanyProfile, ...names: string[]): boolean {
  return names.every(
    (n) => (p as unknown as Record<string, unknown>)[n] != null,
  );
}
