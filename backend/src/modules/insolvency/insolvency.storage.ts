import type { Db } from "../../lib/supabase";
import { getOrgRoleOrThrow } from "../../lib/access";
import {
  failure,
  internalFailure,
  ok,
  type ServiceResult,
} from "../../lib/serviceResult";
import type {
  CorporateEventRecord,
  CorporateEventService,
} from "../legal-datasets/legalDatasets.service";
import {
  getCompanyWorkspace,
  listCompanyWorkspaces,
  scoreCompanyNameSimilarity,
} from "../company-registry/companyRegistry.service";
import {
  buildIbbiAbsenceDisclaimer,
  buildIbbiObservation,
  fetchIbbiListingPage,
  IBBI_ATTRIBUTION_TEXT,
  IBBI_BLINDNESS,
  IBBI_SOURCE_ID,
  type IbbiAnnouncement,
  type IbbiFetchObservation,
  type IbbiFetchOptions,
  type ProceedingCategory,
} from "./insolvency.ibbi";

export type InsolvencyBatchRow = {
  id: string;
  user_id: string;
  organization_id: string | null;
  source_id: string;
  entry_url: string;
  page_number: number;
  content_sha256: string;
  retrieved_at: string;
  header_matched: boolean;
  parsed_count: number;
  total_records_stated: number | null;
  blindness: "FLOOR";
  attribution_text: string;
  absence_means: string;
  empty_means: string;
  created_at: string;
};

export type InsolvencyAnnouncementRow = {
  id: string;
  user_id: string;
  organization_id: string | null;
  batch_id: string | null;
  source_id: string;
  dedup_key: string;
  pa_type: string;
  proceeding_category: ProceedingCategory;
  announced_raw: string;
  announced_date: string | null;
  last_submission_raw: string;
  last_submission_date: string | null;
  corporate_debtor: string;
  corporate_debtor_normalized: string;
  applicant: string;
  insolvency_professional: string;
  document_url: string;
  remarks: string;
  attribution_text: string;
  blindness: "FLOOR";
  content_sha256: string;
  source_url: string;
  retrieved_at: string;
  created_at: string;
  updated_at: string;
};

export type CompanyInsolvencyLinkStatus =
  | "CANDIDATE_UNCONFIRMED"
  | "CONFIRMED_BY_USER"
  | "REJECTED_BY_USER";

export type CompanyInsolvencyMatchMethod = "CIN_EXACT" | "NAME_SIMILARITY" | "MANUAL";

export type CompanyInsolvencyLinkRow = {
  id: string;
  company_id: string;
  announcement_id: string;
  user_id: string;
  organization_id: string | null;
  match_method: CompanyInsolvencyMatchMethod;
  match_confidence: number;
  link_status: CompanyInsolvencyLinkStatus;
  confirmed_by: string | null;
  confirmed_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type LinkedInsolvencyAnnouncement = {
  link: CompanyInsolvencyLinkRow;
  announcement: InsolvencyAnnouncementRow;
};

export type SyncIbbiResult = {
  batch: InsolvencyBatchRow;
  observation: Omit<IbbiFetchObservation, "announcements">;
  insertedCount: number;
  existingCount: number;
  candidateLinksCreated: number;
  announcements: InsolvencyAnnouncementRow[];
};

export type CompanyInsolvencySummary = {
  companyId: string;
  cin: string | null;
  canonicalName: string;
  sourceId: typeof IBBI_SOURCE_ID;
  attributionText: typeof IBBI_ATTRIBUTION_TEXT;
  blindness: typeof IBBI_BLINDNESS;
  absenceDisclaimer: string;
  confirmed: LinkedInsolvencyAnnouncement[];
  candidates: LinkedInsolvencyAnnouncement[];
  rejected: LinkedInsolvencyAnnouncement[];
  confirmedEvents: CorporateEventRecord[];
};

const MIN_AUTO_NAME_SIMILARITY = 0.72;

function isMissingRelationError(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === "42P01" || !!error?.message?.includes("does not exist");
}

async function ensureOrganizationAccess(
  userId: string,
  organizationId: string | null | undefined,
  db: Db,
): Promise<ServiceResult<boolean>> {
  if (!organizationId) return ok(false);
  try {
    const role = await getOrgRoleOrThrow(userId, organizationId, db);
    if (!role) return failure("not_found", "Insolvency workspace not found.");
    return ok(true);
  } catch (error) {
    return internalFailure(error);
  }
}

function evaluateCandidateMatch(
  company: { cin: string | null; canonical_name: string },
  announcement: { corporate_debtor: string; remarks?: string; embeddedCin?: string | null },
): { method: CompanyInsolvencyMatchMethod; confidence: number } | null {
  if (company.cin) {
    if (announcement.embeddedCin && announcement.embeddedCin === company.cin) {
      return { method: "CIN_EXACT", confidence: 1 };
    }
    const blob = `${announcement.corporate_debtor} ${announcement.remarks ?? ""}`.toUpperCase();
    if (blob.includes(company.cin)) {
      return { method: "CIN_EXACT", confidence: 1 };
    }
  }

  const score = scoreCompanyNameSimilarity(company.canonical_name, announcement.corporate_debtor);
  if (score >= MIN_AUTO_NAME_SIMILARITY) {
    return { method: "NAME_SIMILARITY", confidence: score };
  }
  return null;
}

async function upsertCandidateLink(
  db: Db,
  input: {
    companyId: string;
    announcementId: string;
    userId: string;
    organizationId: string | null;
    method: CompanyInsolvencyMatchMethod;
    confidence: number;
  },
): Promise<{ row: CompanyInsolvencyLinkRow | null; created: boolean; error?: unknown }> {
  const { data: existing, error: selError } = await db
    .from("company_insolvency_links")
    .select("*")
    .eq("company_id", input.companyId)
    .eq("announcement_id", input.announcementId)
    .maybeSingle();

  if (selError) return { row: null, created: false, error: selError };
  if (existing) {
    return { row: existing as CompanyInsolvencyLinkRow, created: false };
  }

  const { data: inserted, error: insError } = await db
    .from("company_insolvency_links")
    .insert({
      company_id: input.companyId,
      announcement_id: input.announcementId,
      user_id: input.userId,
      organization_id: input.organizationId,
      match_method: input.method,
      match_confidence: input.confidence,
      link_status: "CANDIDATE_UNCONFIRMED",
    })
    .select("*")
    .single();

  if (insError) return { row: null, created: false, error: insError };
  return { row: inserted as CompanyInsolvencyLinkRow, created: true };
}

export async function syncIbbiPublicAnnouncements(
  db: Db,
  input: {
    userId: string;
    organizationId?: string | null;
    page?: number;
    html?: string;
    entryUrl?: string;
    retrievedAt?: string;
    fetchOptions?: IbbiFetchOptions;
  },
): Promise<ServiceResult<SyncIbbiResult>> {
  const orgId = input.organizationId ?? null;
  const orgCheck = await ensureOrganizationAccess(input.userId, orgId, db);
  if (!orgCheck.ok) return orgCheck;

  let observation: IbbiFetchObservation;
  if (input.html !== undefined) {
    observation = buildIbbiObservation({
      html: input.html,
      entryUrl: input.entryUrl,
      pageNumber: input.page ?? 1,
      retrievedAt: input.retrievedAt,
    });
  } else {
    try {
      observation = await fetchIbbiListingPage({
        ...(input.fetchOptions ?? {}),
        page: input.page ?? 1,
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unable to fetch IBBI public announcements.";
      return failure("unavailable", detail, "ibbi_fetch_failed");
    }
  }

  const { data: batchData, error: batchError } = await db
    .from("insolvency_announcement_batches")
    .insert({
      user_id: input.userId,
      organization_id: orgId,
      source_id: observation.sourceId,
      entry_url: observation.entryUrl,
      page_number: observation.pageNumber,
      content_sha256: observation.contentSha256,
      retrieved_at: observation.retrievedAt,
      header_matched: observation.headerMatched,
      parsed_count: observation.parsedCount,
      total_records_stated: observation.totalRecordsStated,
      blindness: observation.blindness,
      attribution_text: observation.attribution,
      absence_means: observation.absenceMeans,
      empty_means: observation.emptyMeans,
    })
    .select("*")
    .single();

  if (batchError || !batchData) {
    if (isMissingRelationError(batchError)) {
      return failure("unavailable", "Insolvency database migration is not applied.", "migration_required");
    }
    return internalFailure(batchError ?? new Error("Failed to persist IBBI batch provenance"));
  }
  const batch = batchData as InsolvencyBatchRow;

  if (!observation.headerMatched) {
    return failure(
      "unavailable",
      "IBBI public announcement table header did not match expected schema; positional extraction refused to prevent mis-mapping corporate debtors.",
      "ibbi_header_mismatch",
    );
  }

  const persistedRows: InsolvencyAnnouncementRow[] = [];
  let insertedCount = 0;
  let existingCount = 0;

  for (const item of observation.announcements) {
    let existingQuery = db
      .from("insolvency_announcements")
      .select("*")
      .eq("dedup_key", item.dedupKey);
    existingQuery = orgId
      ? existingQuery.eq("organization_id", orgId)
      : existingQuery.eq("user_id", input.userId).is("organization_id", null);

    const { data: found, error: findErr } = await existingQuery.maybeSingle();
    if (findErr) return internalFailure(findErr);

    if (found) {
      existingCount += 1;
      persistedRows.push(found as InsolvencyAnnouncementRow);
      continue;
    }

    const { data: ins, error: insErr } = await db
      .from("insolvency_announcements")
      .insert({
        user_id: input.userId,
        organization_id: orgId,
        batch_id: batch.id,
        source_id: observation.sourceId,
        dedup_key: item.dedupKey,
        pa_type: item.paType,
        proceeding_category: item.proceedingCategory,
        announced_raw: item.announcedRaw,
        announced_date: item.announcedDate,
        last_submission_raw: item.lastSubmissionRaw,
        last_submission_date: item.lastSubmissionDate,
        corporate_debtor: item.corporateDebtor,
        corporate_debtor_normalized: item.corporateDebtorNormalized,
        applicant: item.applicant,
        insolvency_professional: item.insolvencyProfessional,
        document_url: item.documentUrl,
        remarks: item.remarks,
        attribution_text: observation.attribution,
        blindness: observation.blindness,
        content_sha256: observation.contentSha256,
        source_url: observation.entryUrl,
        retrieved_at: observation.retrievedAt,
      })
      .select("*")
      .single();

    if (insErr || !ins) {
      return internalFailure(insErr ?? new Error("Failed to insert IBBI announcement row"));
    }
    insertedCount += 1;
    persistedRows.push(ins as InsolvencyAnnouncementRow);
  }

  // Opportunistically create CANDIDATE_UNCONFIRMED links against existing accessible companies
  let candidateLinksCreated = 0;
  const companiesRes = await listCompanyWorkspaces(db, {
    userId: input.userId,
    organizationId: orgId,
    limit: 100,
  });

  if (companiesRes.ok && companiesRes.data.length > 0) {
    const parsedByKey = new Map<string, IbbiAnnouncement>(
      observation.announcements.map((a) => [a.dedupKey, a]),
    );
    for (const company of companiesRes.data) {
      for (const row of persistedRows) {
        const parsedMeta = parsedByKey.get(row.dedup_key);
        const match = evaluateCandidateMatch(company, {
          corporate_debtor: row.corporate_debtor,
          remarks: row.remarks,
          embeddedCin: parsedMeta?.embeddedCin ?? null,
        });
        if (!match) continue;
        const linkRes = await upsertCandidateLink(db, {
          companyId: company.id,
          announcementId: row.id,
          userId: input.userId,
          organizationId: orgId,
          method: match.method,
          confidence: match.confidence,
        });
        if (linkRes.error) return internalFailure(linkRes.error);
        if (linkRes.created) candidateLinksCreated += 1;
      }
    }
  }

  const { announcements: _omit, ...observationSummary } = observation;

  return ok({
    batch,
    observation: observationSummary,
    insertedCount,
    existingCount,
    candidateLinksCreated,
    announcements: persistedRows,
  });
}

export async function listInsolvencyAnnouncements(
  db: Db,
  input: {
    userId: string;
    organizationId?: string | null;
    category?: ProceedingCategory;
    query?: string;
    limit?: number;
  },
): Promise<
  ServiceResult<{
    sourceId: typeof IBBI_SOURCE_ID;
    attributionText: typeof IBBI_ATTRIBUTION_TEXT;
    blindness: typeof IBBI_BLINDNESS;
    absenceDisclaimer: string;
    announcements: InsolvencyAnnouncementRow[];
  }>
> {
  const orgId = input.organizationId ?? null;
  const orgCheck = await ensureOrganizationAccess(input.userId, orgId, db);
  if (!orgCheck.ok) return orgCheck;

  let query = db.from("insolvency_announcements").select("*");
  query = orgId
    ? query.eq("organization_id", orgId)
    : query.eq("user_id", input.userId).is("organization_id", null);

  if (input.category) {
    query = query.eq("proceeding_category", input.category);
  }
  if (input.query?.trim()) {
    const norm = input.query.trim().toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    if (norm) {
      query = query.ilike("corporate_debtor_normalized", `%${norm}%`);
    }
  }

  const limit = Math.max(1, Math.min(input.limit ?? 25, 100));
  const { data, error } = await query
    .order("announced_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    if (isMissingRelationError(error)) {
      return failure("unavailable", "Insolvency database migration is not applied.", "migration_required");
    }
    return internalFailure(error);
  }

  return ok({
    sourceId: IBBI_SOURCE_ID,
    attributionText: IBBI_ATTRIBUTION_TEXT,
    blindness: IBBI_BLINDNESS,
    absenceDisclaimer: buildIbbiAbsenceDisclaimer(null),
    announcements: (data ?? []) as InsolvencyAnnouncementRow[],
  });
}

export async function matchCompanyToInsolvencyAnnouncements(
  db: Db,
  input: { userId: string; companyId: string; limit?: number },
): Promise<
  ServiceResult<{
    companyId: string;
    attributionText: typeof IBBI_ATTRIBUTION_TEXT;
    blindness: typeof IBBI_BLINDNESS;
    absenceDisclaimer: string;
    matchedCount: number;
    newlyLinkedCount: number;
    links: LinkedInsolvencyAnnouncement[];
  }>
> {
  const workspaceRes = await getCompanyWorkspace(db, {
    userId: input.userId,
    companyId: input.companyId,
  });
  if (!workspaceRes.ok) return workspaceRes;

  const company = workspaceRes.data.company;
  let query = db.from("insolvency_announcements").select("*");
  query = company.organization_id
    ? query.eq("organization_id", company.organization_id)
    : query.eq("user_id", input.userId).is("organization_id", null);

  const { data: announcementRows, error } = await query
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    if (isMissingRelationError(error)) {
      return failure("unavailable", "Insolvency database migration is not applied.", "migration_required");
    }
    return internalFailure(error);
  }

  const rows = (announcementRows ?? []) as InsolvencyAnnouncementRow[];
  const links: LinkedInsolvencyAnnouncement[] = [];
  let newlyLinkedCount = 0;

  for (const announcement of rows) {
    const match = evaluateCandidateMatch(company, announcement);
    if (!match) continue;
    const upserted = await upsertCandidateLink(db, {
      companyId: company.id,
      announcementId: announcement.id,
      userId: input.userId,
      organizationId: company.organization_id,
      method: match.method,
      confidence: match.confidence,
    });
    if (upserted.error) return internalFailure(upserted.error);
    if (upserted.row) {
      if (upserted.created) newlyLinkedCount += 1;
      links.push({ link: upserted.row, announcement });
    }
  }

  return ok({
    companyId: company.id,
    attributionText: IBBI_ATTRIBUTION_TEXT,
    blindness: IBBI_BLINDNESS,
    absenceDisclaimer: buildIbbiAbsenceDisclaimer(null),
    matchedCount: links.length,
    newlyLinkedCount,
    links: links.slice(0, Math.max(1, Math.min(input.limit ?? 50, 100))),
  });
}

export async function confirmCompanyInsolvencyLink(
  db: Db,
  input: {
    userId: string;
    companyId: string;
    linkId: string;
    decision: "CONFIRMED_BY_USER" | "REJECTED_BY_USER";
    notes?: string | null;
  },
): Promise<ServiceResult<CompanyInsolvencyLinkRow>> {
  const workspaceRes = await getCompanyWorkspace(db, {
    userId: input.userId,
    companyId: input.companyId,
  });
  if (!workspaceRes.ok) return workspaceRes;

  const { data: existing, error: selErr } = await db
    .from("company_insolvency_links")
    .select("*")
    .eq("id", input.linkId)
    .eq("company_id", input.companyId)
    .maybeSingle();

  if (selErr) return internalFailure(selErr);
  if (!existing) {
    return failure("not_found", "Company insolvency link not found.");
  }

  const nowIso = new Date().toISOString();
  const { data: updated, error: updErr } = await db
    .from("company_insolvency_links")
    .update({
      link_status: input.decision,
      confirmed_by: input.userId,
      confirmed_at: nowIso,
      notes: input.notes ?? existing.notes ?? null,
      updated_at: nowIso,
    })
    .eq("id", input.linkId)
    .eq("company_id", input.companyId)
    .select("*")
    .single();

  if (updErr || !updated) {
    return internalFailure(updErr ?? new Error("Failed to update insolvency link confirmation"));
  }

  return ok(updated as CompanyInsolvencyLinkRow);
}

export async function listCompanyInsolvencyStatus(
  db: Db,
  input: { userId: string; companyId: string },
): Promise<ServiceResult<CompanyInsolvencySummary>> {
  const workspaceRes = await getCompanyWorkspace(db, {
    userId: input.userId,
    companyId: input.companyId,
  });
  if (!workspaceRes.ok) return workspaceRes;

  const company = workspaceRes.data.company;
  const { data: linkRows, error: linkErr } = await db
    .from("company_insolvency_links")
    .select("*")
    .eq("company_id", company.id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (linkErr) {
    if (isMissingRelationError(linkErr)) {
      return failure("unavailable", "Insolvency database migration is not applied.", "migration_required");
    }
    return internalFailure(linkErr);
  }

  const links = (linkRows ?? []) as CompanyInsolvencyLinkRow[];
  const announcementById = new Map<string, InsolvencyAnnouncementRow>();

  if (links.length > 0) {
    const ids = Array.from(new Set(links.map((l) => l.announcement_id)));
    const { data: annRows, error: annErr } = await db
      .from("insolvency_announcements")
      .select("*")
      .in("id", ids);

    if (annErr) return internalFailure(annErr);
    for (const row of (annRows ?? []) as InsolvencyAnnouncementRow[]) {
      announcementById.set(row.id, row);
    }
  }

  const confirmed: LinkedInsolvencyAnnouncement[] = [];
  const candidates: LinkedInsolvencyAnnouncement[] = [];
  const rejected: LinkedInsolvencyAnnouncement[] = [];
  const confirmedEvents: CorporateEventRecord[] = [];

  for (const link of links) {
    const announcement = announcementById.get(link.announcement_id);
    if (!announcement) continue;
    const item = { link, announcement };
    if (link.link_status === "CONFIRMED_BY_USER") {
      confirmed.push(item);
      confirmedEvents.push({
        id: link.id,
        companyId: company.id,
        eventType: `IBBI_${announcement.proceeding_category}`,
        eventDate: announcement.announced_date,
        sourceId: announcement.source_id,
        evidenceId: announcement.id,
        retrievedAt: announcement.retrieved_at,
        contentHash: announcement.content_sha256,
        humanConfirmed: true,
      });
    } else if (link.link_status === "REJECTED_BY_USER") {
      rejected.push(item);
    } else {
      candidates.push(item);
    }
  }

  return ok({
    companyId: company.id,
    cin: company.cin,
    canonicalName: company.canonical_name,
    sourceId: IBBI_SOURCE_ID,
    attributionText: IBBI_ATTRIBUTION_TEXT,
    blindness: IBBI_BLINDNESS,
    absenceDisclaimer: buildIbbiAbsenceDisclaimer(null),
    confirmed,
    candidates,
    rejected,
    confirmedEvents,
  });
}

export function createCompanyCorporateEventService(
  db: Db,
  userId: string,
): CorporateEventService {
  return {
    async listByCompany(companyId: string): Promise<readonly CorporateEventRecord[]> {
      const res = await listCompanyInsolvencyStatus(db, { userId, companyId });
      if (!res.ok) return [];
      return res.data.confirmedEvents;
    },
  };
}
