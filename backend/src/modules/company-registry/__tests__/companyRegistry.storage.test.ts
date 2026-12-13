import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const accessMocks = vi.hoisted(() => ({
  getOrgRoleOrThrow: vi.fn<(...args: unknown[]) => Promise<"owner" | "admin" | "member" | null>>(async () => null),
}));

vi.mock("../../../lib/access", () => ({
  getOrgRoleOrThrow: accessMocks.getOrgRoleOrThrow,
}));

import {
  assessCompanyCompliance,
  confirmCompanyIdentity,
  createOrUpsertCompanyWorkspace,
  getCompanyWorkspace,
  listCompanyWorkspaces,
  recordMcaUploadSnapshot,
} from "../companyRegistry.storage";
import type { Db } from "../../../lib/supabase";

type Row = Record<string, unknown>;

function createFakeDb(initial?: Partial<Record<string, Row[]>>): Db {
  const tables: Record<string, Row[]> = {
    companies: [...(initial?.companies ?? [])],
    company_snapshots: [...(initial?.company_snapshots ?? [])],
    company_identity_confirmations: [...(initial?.company_identity_confirmations ?? [])],
  };

  function makeBuilder(table: string) {
    let filters: Array<(row: Row) => boolean> = [];
    let pendingInsert: Row | null = null;
    let pendingUpdate: Row | null = null;
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitCount: number | null = null;

    const applyFilters = () =>
      (tables[table] ?? []).filter((r) => filters.every((fn) => fn(r)));

    const execute = async (mode: "all" | "single" | "maybeSingle") => {
      const now = new Date().toISOString();
      if (pendingInsert) {
        const row: Row = {
          id: randomUUID(),
          created_at: now,
          updated_at: now,
          retrieved_at: now,
          ...pendingInsert,
        };
        tables[table].push(row);
        return { data: mode === "all" ? [row] : row, error: null };
      }
      if (pendingUpdate) {
        const matched = applyFilters();
        for (const r of matched) Object.assign(r, pendingUpdate);
        const first = matched[0] ?? null;
        return { data: mode === "all" ? matched : first, error: null };
      }

      let rows = applyFilters();
      if (orderCol) {
        const col = orderCol;
        rows = [...rows].sort((a, b) => {
          const av = String(a[col] ?? "");
          const bv = String(b[col] ?? "");
          return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      if (limitCount !== null) rows = rows.slice(0, limitCount);
      if (mode === "all") return { data: rows, error: null };
      if (mode === "maybeSingle") return { data: rows[0] ?? null, error: null };
      if (!rows[0]) return { data: null, error: { message: "No rows" } };
      return { data: rows[0], error: null };
    };

    const builder: Record<string, unknown> = {
      select() {
        return builder;
      },
      insert(payload: Row) {
        pendingInsert = payload;
        return builder;
      },
      update(payload: Row) {
        pendingUpdate = payload;
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      is(col: string, val: unknown) {
        filters.push((r) => (r[col] ?? null) === val);
        return builder;
      },
      or(expr: string) {
        // Supports "cin.eq.X,normalized_name.ilike.%Y%"
        const parts = expr.split(",");
        filters.push((r) =>
          parts.some((p) => {
            if (p.startsWith("cin.eq.")) return r.cin === p.slice("cin.eq.".length);
            if (p.startsWith("normalized_name.ilike.%") && p.endsWith("%")) {
              const needle = p.slice("normalized_name.ilike.%".length, -1);
              return String(r.normalized_name ?? "").includes(needle);
            }
            return false;
          }),
        );
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending ?? true;
        return builder;
      },
      limit(n: number) {
        limitCount = n;
        return builder;
      },
      maybeSingle() {
        return execute("maybeSingle");
      },
      single() {
        return execute("single");
      },
      then(resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) {
        return execute("all").then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    from(table: string) {
      return makeBuilder(table);
    },
  } as unknown as Db;
}

describe("companyRegistry storage & compliance integration", () => {
  beforeEach(() => {
    accessMocks.getOrgRoleOrThrow.mockReset();
    accessMocks.getOrgRoleOrThrow.mockResolvedValue(null);
  });

  it("deduplicates by tenant + CIN, appends provenance snapshots, and protects confirmed identity", async () => {
    const db = createFakeDb();

    const first = await createOrUpsertCompanyWorkspace(db, {
      userId: "user-1",
      cin: "u72900mh2015ptc261234",
      canonicalName: "Acme Legal Tech Pvt Ltd",
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.data.created).toBe(true);
    expect(first.data.company.identity_status).toBe("CANDIDATE_MATCH");

    const confirm = await confirmCompanyIdentity(db, {
      userId: "user-1",
      companyId: first.data.company.id,
      decision: "CONFIRMED",
      confirmedName: "ACME LEGAL TECH PRIVATE LIMITED",
      incorporationDate: "2015-08-14",
      notes: "Verified against uploaded MCA Master Data PDF.",
    });
    expect(confirm.ok).toBe(true);
    if (!confirm.ok) return;
    expect(confirm.data.company.identity_status).toBe("CONFIRMED_BY_USER");

    const duplicate = await createOrUpsertCompanyWorkspace(db, {
      userId: "user-1",
      cin: "U72900MH2015PTC261234",
      canonicalName: "STALE LEAD NAME",
      sourceId: "in.mca_company_master",
    });
    expect(duplicate.ok).toBe(true);
    if (!duplicate.ok) return;
    expect(duplicate.data.created).toBe(false);
    // Must not overwrite lawyer-confirmed canonical_name or status
    expect(duplicate.data.company.canonical_name).toBe("ACME LEGAL TECH PRIVATE LIMITED");
    expect(duplicate.data.company.identity_status).toBe("CONFIRMED_BY_USER");

    const detail = await getCompanyWorkspace(db, {
      userId: "user-1",
      companyId: first.data.company.id,
    });
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.data.snapshots).toHaveLength(2);
      expect(detail.data.confirmations).toHaveLength(1);
    }
  });

  it("enforces strict tenant isolation across personal and organization workspaces", async () => {
    const db = createFakeDb();
    const created = await createOrUpsertCompanyWorkspace(db, {
      userId: "user-1",
      cin: "U72900MH2015PTC261234",
      canonicalName: "User 1 Private Co",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const foreignGet = await getCompanyWorkspace(db, {
      userId: "user-2",
      companyId: created.data.company.id,
    });
    expect(foreignGet).toEqual({ ok: false, kind: "not_found", detail: "Company workspace not found." });

    const foreignList = await listCompanyWorkspaces(db, { userId: "user-2" });
    expect(foreignList).toEqual({ ok: true, data: [] });

    const unauthorizedOrg = await createOrUpsertCompanyWorkspace(db, {
      userId: "user-2",
      organizationId: "org-999",
      cin: "U72900MH2015PTC261234",
      canonicalName: "Org 999 Co",
    });
    expect(unauthorizedOrg).toEqual({ ok: false, kind: "not_found", detail: "Company workspace not found." });

    accessMocks.getOrgRoleOrThrow.mockResolvedValue("member");
    const orgCreated = await createOrUpsertCompanyWorkspace(db, {
      userId: "user-2",
      organizationId: "org-999",
      cin: "U72900MH2015PTC261234",
      canonicalName: "Org 999 Co",
    });
    expect(orgCreated.ok).toBe(true);
  });

  it("ingests uploaded MCA Master Data as UNCONFIRMED snapshot and blocks CIN mismatch", async () => {
    const db = createFakeDb();
    const created = await createOrUpsertCompanyWorkspace(db, {
      userId: "user-1",
      cin: "U72900MH2015PTC261234",
      canonicalName: "Acme Legal Tech",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const upload = await recordMcaUploadSnapshot(db, {
      userId: "user-1",
      companyId: created.data.company.id,
      uploadedOn: "2026-12-13",
      text: [
        "CIN: U72900MH2015PTC261234",
        "Company Name: ACME LEGAL TECH PRIVATE LIMITED",
        "ROC Code: RoC-Mumbai",
        "Date of Incorporation: 14/08/2015",
        "Whether Listed or not: Unlisted",
        "Registered Address: BKC, Mumbai, Maharashtra 400051",
        "Directors/Signatory Details",
        "01234567 DIRECTOR ALPHA",
      ].join("\n"),
    });
    expect(upload.ok).toBe(true);
    if (!upload.ok) return;
    expect(upload.data.snapshot.verification_status).toBe("USER_UPLOAD_UNCONFIRMED");
    expect(upload.data.company.identity_status).toBe("CANDIDATE_MATCH");
    expect(upload.data.company.incorporation_date).toBe("2015-08-14");
    expect(JSON.stringify(upload.data.snapshot)).not.toContain("01234567");

    const mismatch = await recordMcaUploadSnapshot(db, {
      userId: "user-1",
      companyId: created.data.company.id,
      uploadedOn: "2026-12-13",
      text: "CIN: L65190MH1994PLC080618\nCompany Name: WRONG CO",
    });
    expect(mismatch).toMatchObject({ ok: false, kind: "conflict", code: "cin_mismatch" });
  });

  it("wires verified company profile to deterministic Companies Act compliance engine", async () => {
    const db = createFakeDb();
    const created = await createOrUpsertCompanyWorkspace(db, {
      userId: "user-1",
      cin: "U72900MH2015PTC261234",
      canonicalName: "Acme Legal Tech Private Limited",
      incorporationDate: "2015-08-14",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const blocked = await assessCompanyCompliance(db, {
      userId: "user-1",
      companyId: created.data.company.id,
      asOf: "2026-12-13",
      requireConfirmedIdentity: true,
    });
    expect(blocked).toMatchObject({ ok: false, kind: "conflict", code: "identity_unconfirmed" });

    await confirmCompanyIdentity(db, {
      userId: "user-1",
      companyId: created.data.company.id,
      decision: "CONFIRMED",
      confirmedName: "Acme Legal Tech Private Limited",
      incorporationDate: "2015-08-14",
    });

    const assessment = await assessCompanyCompliance(db, {
      userId: "user-1",
      companyId: created.data.company.id,
      asOf: "2026-12-13",
      requireConfirmedIdentity: true,
    });
    expect(assessment.ok).toBe(true);
    if (assessment.ok) {
      expect(assessment.data.requiresHumanLegalReview).toBe(true);
      expect(assessment.data.counts.totalObligations).toBeGreaterThan(5);
      expect(assessment.data.rows.length).toBe(assessment.data.counts.totalObligations);
    }
  });
});
