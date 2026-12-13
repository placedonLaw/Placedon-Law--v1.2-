import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const accessMocks = vi.hoisted(() => ({
  getOrgRoleOrThrow: vi.fn<(...args: unknown[]) => Promise<"owner" | "admin" | "member" | null>>(async () => null),
}));

vi.mock("../../../lib/access", () => ({
  getOrgRoleOrThrow: accessMocks.getOrgRoleOrThrow,
}));

import {
  confirmCompanyInsolvencyLink,
  createCompanyCorporateEventService,
  listCompanyInsolvencyStatus,
  listInsolvencyAnnouncements,
  matchCompanyToInsolvencyAnnouncements,
  syncIbbiPublicAnnouncements,
} from "../insolvency.storage";
import { createOrUpsertCompanyWorkspace } from "../../company-registry/companyRegistry.service";
import type { Db } from "../../../lib/supabase";

type Row = Record<string, unknown>;

function createFakeDb(): Db {
  const tables: Record<string, Row[]> = {
    companies: [],
    company_snapshots: [],
    company_identity_confirmations: [],
    insolvency_announcement_batches: [],
    insolvency_announcements: [],
    company_insolvency_links: [],
  };

  function makeBuilder(table: string) {
    let filters: Array<(row: Row) => boolean> = [];
    let pendingInsert: Row | null = null;
    let pendingUpdate: Row | null = null;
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
        return { data: mode === "all" ? matched : matched[0] ?? null, error: null };
      }

      let rows = applyFilters();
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
      in(col: string, vals: unknown[]) {
        const set = new Set(vals);
        filters.push((r) => set.has(r[col]));
        return builder;
      },
      ilike(col: string, pattern: string) {
        const needle = pattern.replace(/^%|%$/g, "").toLowerCase();
        filters.push((r) => String(r[col] ?? "").toLowerCase().includes(needle));
        return builder;
      },
      or(expr: string) {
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
      order() {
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

const SAMPLE_IBBI_HTML = `
  <p>Total Records -14835</p>
  <table>
    <tr>
      <th>S. No.</th>
      <th>Type of PA</th>
      <th>Date of Announcement</th>
      <th>Last date of Submission</th>
      <th>Name of Corporate Debtor</th>
      <th>Name of Applicant</th>
      <th>Name of Insolvency Professional</th>
      <th>Public Announcement</th>
      <th>Remarks</th>
    </tr>
    <tr>
      <td>1</td>
      <td>Public Announcement of Corporate Insolvency Resolution Process</td>
      <td>14-09-2026</td>
      <td>25-09-2026</td>
      <td>ACME LEGAL TECH PRIVATE LIMITED</td>
      <td>State Bank of India</td>
      <td>Mr. Anil Rajkotia</td>
      <td><a href="https://ibbi.gov.in//uploads/press/acme_cirp.pdf">Download</a></td>
      <td>NCLT Mumbai</td>
    </tr>
    <tr>
      <td>2</td>
      <td>Public Announcement of Liquidation Process</td>
      <td>15-09-2026</td>
      <td>30-09-2026</td>
      <td>UNRELATED INFRA LIMITED</td>
      <td>Operational Creditor</td>
      <td>Ms. Kavita Rao</td>
      <td></td>
      <td></td>
    </tr>
  </table>
`;

describe("insolvency storage, deduplication, tenant isolation, and human link confirmation", () => {
  beforeEach(() => {
    accessMocks.getOrgRoleOrThrow.mockReset();
    accessMocks.getOrgRoleOrThrow.mockResolvedValue(null);
  });

  it("deduplicates synced IBBI announcements, creates UNCONFIRMED company links, and exposes confirmed events after human confirmation", async () => {
    const db = createFakeDb();

    const companyRes = await createOrUpsertCompanyWorkspace(db, {
      userId: "user-1",
      cin: "U72900MH2015PTC261234",
      canonicalName: "Acme Legal Tech Pvt Ltd",
    });
    expect(companyRes.ok).toBe(true);
    if (!companyRes.ok) return;

    const firstSync = await syncIbbiPublicAnnouncements(db, {
      userId: "user-1",
      html: SAMPLE_IBBI_HTML,
    });
    expect(firstSync.ok).toBe(true);
    if (!firstSync.ok) return;
    expect(firstSync.data.insertedCount).toBe(2);
    expect(firstSync.data.existingCount).toBe(0);
    expect(firstSync.data.candidateLinksCreated).toBe(1);
    expect(firstSync.data.observation.attribution).toContain("ibbi.gov.in");
    expect(firstSync.data.observation.blindness).toBe("FLOOR");

    // Re-syncing the same page must be idempotent
    const secondSync = await syncIbbiPublicAnnouncements(db, {
      userId: "user-1",
      html: SAMPLE_IBBI_HTML,
    });
    expect(secondSync.ok).toBe(true);
    if (!secondSync.ok) return;
    expect(secondSync.data.insertedCount).toBe(0);
    expect(secondSync.data.existingCount).toBe(2);
    expect(secondSync.data.candidateLinksCreated).toBe(0);

    const beforeConfirm = await listCompanyInsolvencyStatus(db, {
      userId: "user-1",
      companyId: companyRes.data.company.id,
    });
    expect(beforeConfirm.ok).toBe(true);
    if (!beforeConfirm.ok) return;
    expect(beforeConfirm.data.candidates).toHaveLength(1);
    expect(beforeConfirm.data.confirmed).toHaveLength(0);
    expect(beforeConfirm.data.confirmedEvents).toEqual([]);
    expect(beforeConfirm.data.blindness).toBe("FLOOR");

    const linkId = beforeConfirm.data.candidates[0].link.id;
    const confirmRes = await confirmCompanyInsolvencyLink(db, {
      userId: "user-1",
      companyId: companyRes.data.company.id,
      linkId,
      decision: "CONFIRMED_BY_USER",
      notes: "Confirmed matching corporate debtor name and ROC Mumbai jurisdiction.",
    });
    expect(confirmRes.ok).toBe(true);

    const corporateEventSvc = createCompanyCorporateEventService(db, "user-1");
    const events = await corporateEventSvc.listByCompany(companyRes.data.company.id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      companyId: companyRes.data.company.id,
      eventType: "IBBI_CIRP",
      eventDate: "2026-09-14",
      humanConfirmed: true,
    });
  });

  it("refuses header-mismatched IBBI pages and enforces tenant isolation", async () => {
    const db = createFakeDb();

    const mismatched = await syncIbbiPublicAnnouncements(db, {
      userId: "user-1",
      html: "<p>Total Records -10</p><table><tr><th>Wrong</th><th>Header</th></tr></table>",
    });
    expect(mismatched).toMatchObject({
      ok: false,
      kind: "unavailable",
      code: "ibbi_header_mismatch",
    });

    await syncIbbiPublicAnnouncements(db, {
      userId: "user-1",
      html: SAMPLE_IBBI_HTML,
    });

    const user2List = await listInsolvencyAnnouncements(db, { userId: "user-2" });
    expect(user2List.ok).toBe(true);
    if (user2List.ok) {
      expect(user2List.data.announcements).toEqual([]);
    }

    const companyRes = await createOrUpsertCompanyWorkspace(db, {
      userId: "user-1",
      cin: "U72900MH2015PTC261234",
      canonicalName: "Acme Legal Tech Pvt Ltd",
    });
    expect(companyRes.ok).toBe(true);
    if (!companyRes.ok) return;

    const matchUser2 = await matchCompanyToInsolvencyAnnouncements(db, {
      userId: "user-2",
      companyId: companyRes.data.company.id,
    });
    expect(matchUser2).toEqual({
      ok: false,
      kind: "not_found",
      detail: "Company workspace not found.",
    });
  });
});
