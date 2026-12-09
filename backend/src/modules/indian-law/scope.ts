/**
 * What body of law this engine claims to cover, and what it actually holds.
 *
 * Scope is declared in four states:
 *   IN_CORPUS     — instruments held, obligations can be decided
 *   CURRENT_ONLY  — text held as a consolidation, no history
 *   DECLARED      — in product scope, nothing acquired — must REFUSE by name
 *   OUT_OF_SCOPE  — deliberately excluded, with the reason
 *
 * DECLARED is an active refusal, not a weaker IN_CORPUS. A question in a
 * declared-but-unheld area gets an answer that says "this is in scope, we hold
 * nothing, here is what we would need" — which is useful, and is not the same
 * as pretending the area does not exist.
 *
 * Ported from: checker/scope.py (placedon-law-backend)
 */

export const IN_CORPUS = "IN_CORPUS" as const;
export const CURRENT_ONLY = "CURRENT_ONLY" as const;
export const DECLARED = "DECLARED" as const;
export const OUT_OF_SCOPE = "OUT_OF_SCOPE" as const;

export type BodyStatus =
  | typeof IN_CORPUS
  | typeof CURRENT_ONLY
  | typeof DECLARED
  | typeof OUT_OF_SCOPE;

export interface Body {
  readonly key: string;
  readonly name: string;
  readonly regulator: string;
  readonly covers: string;
  readonly status: BodyStatus;
  readonly note: string;
  readonly feed?: string;
  readonly abbreviations?: readonly string[];
  readonly shortTitles?: readonly string[];
}

function isAnswerable(b: Body): boolean {
  return b.status === IN_CORPUS;
}

function isPointInTime(b: Body): boolean {
  return b.status === IN_CORPUS;
}

// ── the register ────────────────────────────────────────────────────────────
export const BODIES: readonly Body[] = [
  {
    key: "CA2013",
    name: "Companies Act, 2013",
    regulator: "MCA",
    covers:
      "incorporation, governance, board and member meetings, accounts, audit, " +
      "related-party transactions, loans to directors, KMP, filings",
    status: IN_CORPUS,
    note:
      "527 sections held and hash-stamped. Delegated rules acquired one at a " +
      "time under the two-human-check route; three remain unresolved.",
  },
  {
    key: "LLP2008",
    name: "Limited Liability Partnership Act, 2008",
    regulator: "MCA",
    covers: "LLP incorporation, partner obligations, annual filings",
    status: DECLARED,
    note:
      "No instrument acquired. An LLP question must be refused, not answered " +
      "from Companies Act reasoning — the two regimes differ on almost every " +
      "obligation that matters.",
    abbreviations: ["LLP"],
  },
  {
    key: "SEBI_LODR",
    name: "SEBI (Listing Obligations and Disclosure Requirements) Regulations, 2015",
    regulator: "SEBI",
    covers:
      "continuous disclosure, board composition, related-party approval and " +
      "reporting for listed entities",
    status: CURRENT_ONLY,
    note:
      "SEBI's own consolidation is held (amended up to 14-07-2026, " +
      "SEBI/LAD-NRO/GN/2015-16/013), PENDING_HUMAN_REVIEW. It answers what the " +
      "law is NOW and is silent on every earlier date. No obligation is wired to it yet.",
    feed: "https://www.sebi.gov.in/sebirss.xml",
  },
  {
    key: "SEBI_OTHER",
    name: "SEBI ICDR, SAST, PIT and Buyback Regulations",
    regulator: "SEBI",
    covers: "issue of capital, takeovers, insider trading, buyback",
    status: DECLARED,
    note: "Nothing acquired.",
    feed: "https://www.sebi.gov.in/sebirss.xml",
  },
  {
    key: "FEMA1999",
    name: "Foreign Exchange Management Act, 1999 and the FDI rules",
    regulator: "RBI / DPIIT",
    covers:
      "foreign investment, sectoral caps, reporting (FC-GPR, FC-TRS), downstream investment",
    status: DECLARED,
    note:
      "Nothing acquired. Sectoral caps change by press note, which is a " +
      "different acquisition problem from a Gazette rule.",
    abbreviations: ["FEMA"],
  },
  {
    key: "IBC2016",
    name: "Insolvency and Bankruptcy Code, 2016",
    regulator: "IBBI / NCLT",
    covers:
      "insolvency resolution, liquidation, director conduct in the twilight period",
    status: DECLARED,
    note: "Nothing acquired.",
    abbreviations: ["IBC", "CIRP"],
  },
  {
    key: "COMP2002",
    name: "Competition Act, 2002",
    regulator: "CCI",
    covers: "combination notification thresholds, anti-competitive agreements",
    status: DECLARED,
    note: "Nothing acquired.",
  },
  {
    key: "CONTRACT1872",
    name: "Indian Contract Act, 1872",
    regulator: "Parliament of India",
    covers:
      "formation, consideration, free consent, void and voidable agreements, " +
      "restraint of trade, remedies for breach",
    status: DECLARED,
    note:
      "Nothing acquired. F12 reviews a contract against a COMPANY PLAYBOOK, which is " +
      "a commercial standard and not a legal test. Any question about whether a clause " +
      "is valid, enforceable or void reaches this body and is refused by name until it is held.",
    shortTitles: ["Contract Act"],
  },
  {
    key: "ARBITRATION1996",
    name: "Arbitration and Conciliation Act, 1996",
    regulator: "Parliament of India",
    covers:
      "arbitration agreements, seat and venue, interim relief, enforcement of awards",
    status: DECLARED,
    note:
      "Nothing acquired. Reached by the dispute-resolution clause of almost every " +
      "commercial contract.",
    shortTitles: ["Arbitration Act"],
  },
  {
    key: "STAMP",
    name: "Stamp duty — Indian Stamp Act, 1899 and State amendments",
    regulator: "State governments",
    covers: "instrument stamping on share transfers, debentures, agreements",
    status: DECLARED,
    note:
      "Declared with a warning: rates vary across 25+ States and Union Territories, " +
      "so a single national answer is wrong by construction. Any answer here must be " +
      "State-qualified or refused.",
  },
  {
    key: "DPDP2023",
    name: "Digital Personal Data Protection Act, 2023",
    regulator: "MeitY / DPB",
    covers: "personal data obligations falling on a company as Data Fiduciary",
    status: DECLARED,
    note:
      "Previously OUT_OF_SCOPE (2026-08-16, Companies Act only). The widening to " +
      "corporate-law compliance brings it back in scope as a declared area. Nothing acquired.",
    abbreviations: ["DPDP"],
  },
  {
    key: "POSH",
    name: "Sexual Harassment of Women at Workplace (Prevention, Prohibition and Redressal) Act, 2013",
    regulator: "—",
    covers: "internal committee, complaint handling",
    status: OUT_OF_SCOPE,
    note: "Retired product direction, not a gap.",
    abbreviations: ["POSH"],
  },
  {
    key: "AI_LAW",
    name: "AI regulation",
    regulator: "—",
    covers: "—",
    status: OUT_OF_SCOPE,
    note: "Excluded until an enacted Indian statute exists to verify against.",
  },
];

const BY_KEY = new Map(BODIES.map((b) => [b.key, b]));

// ── practice area → bodies ──────────────────────────────────────────────────
export const PRACTICE_AREA_BODIES: Record<string, readonly string[]> = {
  corporate: ["CA2013", "LLP2008"],
  due_diligence: ["CA2013", "SEBI_LODR", "FEMA1999", "CONTRACT1872"],
  transactions: [
    "CA2013", "SEBI_LODR", "SEBI_OTHER", "FEMA1999",
    "COMP2002", "CONTRACT1872", "STAMP",
  ],
  capital_markets: ["SEBI_LODR", "SEBI_OTHER", "CA2013"],
  banking_finance: ["FEMA1999", "CA2013"],
  disputes: ["CONTRACT1872", "ARBITRATION1996", "CA2013"],
  litigation: ["CONTRACT1872", "CA2013"],
  arbitration: ["ARBITRATION1996", "CONTRACT1872"],
  in_house: [
    "CA2013", "SEBI_LODR", "FEMA1999", "CONTRACT1872",
    "COMP2002", "IBC2016", "DPDP2023",
  ],
  advisory: [
    "CA2013", "SEBI_LODR", "FEMA1999", "CONTRACT1872",
    "ARBITRATION1996", "COMP2002", "IBC2016",
  ],
  real_estate: ["STAMP", "CONTRACT1872", "CA2013"],
};

// ── which body each obligation belongs to ───────────────────────────────────
export const OBLIGATION_BODY: Record<string, string> = {
  "CA13-S96-AGM": "CA2013",
  "CA13-S173-BOARD": "CA2013",
  "CA13-S149-BOARD-SIZE": "CA2013",
  "CA13-S149-3-RESIDENT": "CA2013",
  "CA13-S137-AOC4": "CA2013",
  "CA13-S92-RETURN": "CA2013",
  "CA13-S135-CSR": "CA2013",
  "CA13-S2-85-SMALL": "CA2013",
  "CA13-S185-LOANS-DIRECTORS": "CA2013",
  "CA13-S186-LOAN-INVESTMENT": "CA2013",
  "CA13-S188-RPT": "CA2013",
  "CA13-S177-AUDIT-CTTE": "CA2013",
  "CA13-S203-KMP": "CA2013",
  "CA13-S180-BORROWING-LIMIT": "CA2013",
  "CA13-S184-DIRECTOR-INTEREST": "CA2013",
  "CA13-S164-2A-DISQ": "CA2013",
  "CA13-S139-AUDITOR": "CA2013",
  "CA13-S117-SPECIAL-RES": "CA2013",
  "CA13-S136-CIRCULATE-FS": "CA2013",
  "CA13-S77-CHARGE-REG": "CA2013",
  "CA13-S12-REG-OFFICE": "CA2013",
};

// ── queries ─────────────────────────────────────────────────────────────────

export function body(key: string): Body {
  const b = BY_KEY.get(key);
  if (!b) {
    throw new Error(
      `no body of law declared for '${key}'. ` +
        `Declared: ${[...BY_KEY.keys()].sort().join(", ")}`,
    );
  }
  return b;
}

export function inCorpus(): readonly Body[] {
  return BODIES.filter((b) => b.status === IN_CORPUS);
}

export function currentOnly(): readonly Body[] {
  return BODIES.filter((b) => b.status === CURRENT_ONLY);
}

export function declaredUnheld(): readonly Body[] {
  return BODIES.filter((b) => b.status === DECLARED);
}

export function bodiesForPracticeArea(area: string | null): readonly Body[] {
  if (area === null) {
    return BODIES.filter((b) => b.status !== OUT_OF_SCOPE);
  }
  const keys = PRACTICE_AREA_BODIES[area];
  if (!keys) {
    return BODIES.filter((b) => b.status !== OUT_OF_SCOPE);
  }
  return keys.map((k) => BY_KEY.get(k)).filter((b): b is Body => !!b);
}

export function scopeForPracticeArea(
  area: string | null,
): { answerable: Body[]; currentOnly: Body[]; declared: Body[] } {
  const bodies = bodiesForPracticeArea(area);
  return {
    answerable: bodies.filter((b) => isAnswerable(b)),
    currentOnly: bodies.filter((b) => b.status === CURRENT_ONLY),
    declared: bodies.filter((b) => b.status === DECLARED),
  };
}

export function refusalFor(key: string): string {
  const b = body(key);
  if (b.status === IN_CORPUS) {
    throw new Error(`${key} is in corpus; it is answered, not refused`);
  }
  if (b.status === OUT_OF_SCOPE) {
    return `${b.name} is outside this product's scope. ${b.note}`;
  }
  if (b.status === CURRENT_ONLY) {
    return (
      `${b.name} (${b.regulator}): the current consolidated text is held, ` +
      `but it is a snapshot, not a history. A question about what this ` +
      `body required on a past date cannot be answered from it. ${b.note}`
    );
  }
  return (
    `${b.name} (${b.regulator}) is within scope — it covers ${b.covers} — ` +
    `but no instrument has been acquired, so nothing here can be decided. ` +
    `${b.note} This is a statement about what we hold, not a finding that ` +
    `no obligation applies.`
  );
}

export function coverage(): string {
  const held = inCorpus().length;
  const inScope = BODIES.filter((b) => b.status !== OUT_OF_SCOPE).length;
  return `${held} of ${inScope} in-scope bodies of law are held`;
}

export function reportText(): string {
  const lines: string[] = [
    "SCOPE — compliance across Indian corporate law",
    "",
    `  ${coverage()}`,
    "",
  ];

  const sections: Array<[string, BodyStatus]> = [
    ["HELD — obligations can be decided, on any date", IN_CORPUS],
    ["CURRENT ONLY — text held, but a consolidation: no history", CURRENT_ONLY],
    ["DECLARED — in scope, nothing acquired, must refuse", DECLARED],
    ["OUT OF SCOPE — deliberately excluded", OUT_OF_SCOPE],
  ];

  for (const [label, st] of sections) {
    const rows = BODIES.filter((b) => b.status === st);
    if (rows.length === 0) continue;
    lines.push(`  ${label}`);
    for (const b of rows) {
      lines.push(`    ${b.key.padEnd(10)} ${b.name.slice(0, 58)}`);
      if (b.feed) {
        lines.push(`               feed: ${b.feed}`);
      }
    }
    lines.push("");
  }

  lines.push(
    "DECLARED is an active refusal, not a weaker form of HELD: a question",
  );
  lines.push(
    "there is answered with what we would need, never with silence.",
  );
  return lines.join("\n");
}

export { isAnswerable, isPointInTime };
