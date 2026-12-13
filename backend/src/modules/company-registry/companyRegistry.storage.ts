import { createHash } from "node:crypto";
import type { Db } from "../../lib/supabase";
import { getOrgRoleOrThrow } from "../../lib/access";
import {
  failure,
  internalFailure,
  ok,
  type ServiceResult,
} from "../../lib/serviceResult";
import {
  build,
  render,
  REGISTER,
  Money,
  type CompanyProfile,
  type Evidence,
  type ObligationRow,
} from "../indian-law/indianLaw.service";
import {
  normalizeCin,
  normalizeCompanyName,
  validateAndDecodeCin,
  type InferredCompanyClass,
} from "./companyRegistry.cin";
import {
  parseMcaMasterText,
  type ParsedMcaMasterData,
} from "./companyRegistry.mcaParser";
import {
  buildComplianceProfileFromFacts,
  OFFICIAL_MCA_PORTAL_URLS,
} from "./companyRegistry.lookup";

export type CompanyIdentityStatus =
  | "UNCONFIRMED"
  | "CANDIDATE_MATCH"
  | "CONFIRMED_BY_USER";

export type CompanySnapshotVerificationStatus =
  | "DETERMINISTIC"
  | "OFFICIAL_LEAD_UNCONFIRMED"
  | "USER_UPLOAD_UNCONFIRMED"
  | "USER_CONFIRMED";

export type CompanyRow = {
  id: string;
  user_id: string;
  organization_id: string | null;
  cin: string | null;
  canonical_name: string;
  normalized_name: string;
  company_class: InferredCompanyClass | null;
  listing_status: "listed" | "unlisted" | null;
  incorporation_date: string | null;
  roc: string | null;
  state: string | null;
  company_status: string | null;
  registered_address: string | null;
  nic_code: string | null;
  identity_status: CompanyIdentityStatus;
  source_id: string;
  source_version: string;
  source_updated_at: string | null;
  source_url: string | null;
  content_hash: string;
  retrieved_at: string;
  created_at: string;
  updated_at: string;
};

export type CompanySnapshotRow = {
  id: string;
  company_id: string;
  user_id: string;
  organization_id: string | null;
  source_id: string;
  source_version: string;
  source_url: string | null;
  source_updated_at: string | null;
  content_hash: string;
  retrieved_at: string;
  verification_status: CompanySnapshotVerificationStatus;
  facts: unknown[];
  unmatched_fields: string[];
  raw_metadata: Record<string, unknown>;
  created_at: string;
};

export type CompanyConfirmationRow = {
  id: string;
  company_id: string;
  snapshot_id: string | null;
  confirmed_by: string;
  confirmed_cin: string | null;
  confirmed_name: string;
  decision: "CONFIRMED" | "REJECTED" | "AMBIGUOUS_NEEDS_REVIEW";
  confirmed_fields: Record<string, unknown>;
  notes: string | null;
  created_at: string;
};

export type CompanyWorkspaceDetail = {
  company: CompanyRow;
  snapshots: CompanySnapshotRow[];
  confirmations: CompanyConfirmationRow[];
  officialPortalUrls: typeof OFFICIAL_MCA_PORTAL_URLS;
};

export type CreateCompanyWorkspaceInput = {
  userId: string;
  organizationId?: string | null;
  cin?: string | null;
  canonicalName: string;
  companyClass?: InferredCompanyClass | null;
  listingStatus?: "listed" | "unlisted" | null;
  incorporationDate?: string | null;
  roc?: string | null;
  state?: string | null;
  companyStatus?: string | null;
  registeredAddress?: string | null;
  sourceId?: string;
  sourceVersion?: string;
  sourceUpdatedAt?: string | null;
  sourceUrl?: string | null;
  verificationStatus?: CompanySnapshotVerificationStatus;
  rawMetadata?: Record<string, unknown>;
};

export type ConfirmCompanyIdentityInput = {
  userId: string;
  companyId: string;
  decision: "CONFIRMED" | "REJECTED" | "AMBIGUOUS_NEEDS_REVIEW";
  confirmedCin?: string | null;
  confirmedName: string;
  snapshotId?: string | null;
  companyClass?: InferredCompanyClass | null;
  listingStatus?: "listed" | "unlisted" | null;
  incorporationDate?: string | null;
  roc?: string | null;
  state?: string | null;
  companyStatus?: string | null;
  registeredAddress?: string | null;
  notes?: string | null;
};

export type CompanyComplianceAssessmentInput = {
  userId: string;
  companyId: string;
  asOf: string;
  requireConfirmedIdentity?: boolean;
  profileOverrides?: {
    companyClass?: InferredCompanyClass;
    incorporationDate?: string;
    isListed?: boolean | null;
    isSection8?: boolean | null;
    isGovernmentCompany?: boolean | null;
    isNidhi?: boolean | null;
    isProducerCompany?: boolean | null;
    governedBySpecialAct?: boolean | null;
    isHoldingCompany?: boolean | null;
    isSubsidiaryCompany?: boolean | null;
    isDormant?: boolean | null;
    paidUpCapital?: { amount: number; financialYear: string } | null;
    turnover?: { amount: number; financialYear: string } | null;
    netWorth?: { amount: number; financialYear: string } | null;
    netProfit?: { amount: number; financialYear: string } | null;
    freeReserves?: { amount: number; financialYear: string } | null;
    securitiesPremium?: { amount: number; financialYear: string } | null;
    borrowings?: { amount: number; financialYear: string } | null;
    depositsAccepted?: { amount: number; financialYear: string } | null;
    memberCount?: number | null;
    directorCount?: number | null;
    independentDirectorCount?: number | null;
    womenDirectorCount?: number | null;
    latestFinancialYear?: string | null;
  };
  evidence?: Record<string, unknown>;
};

export type CompanyComplianceAssessmentResult = {
  companyId: string;
  cin: string | null;
  canonicalName: string;
  identityStatus: CompanyIdentityStatus;
  asOf: string;
  requiresHumanLegalReview: true;
  rows: ObligationRow[];
  summary: string;
  counts: {
    totalObligations: number;
    needsAttention: number;
    satisfied: number;
    notSatisfied: number;
    undetermined: number;
    doesNotApply: number;
  };
};

function isMissingRelationError(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === "42P01" || !!error?.message?.includes("does not exist");
}

function sha256Json(payload: unknown): string {
  return createHash("sha256").update(JSON.stringify(payload), "utf8").digest("hex");
}

function parseDmyOrIsoDate(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dmy = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(trimmed);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return null;
}

async function ensureOrganizationAccess(
  userId: string,
  organizationId: string | null | undefined,
  db: Db,
): Promise<ServiceResult<boolean>> {
  if (!organizationId) return ok(false);
  try {
    const role = await getOrgRoleOrThrow(userId, organizationId, db);
    if (!role) {
      return failure("not_found", "Company workspace not found.");
    }
    return ok(true);
  } catch (error) {
    return internalFailure(error);
  }
}

async function loadAuthorizedCompanyRow(
  db: Db,
  userId: string,
  companyId: string,
): Promise<ServiceResult<CompanyRow>> {
  const { data, error } = await db
    .from("companies")
    .select("*")
    .eq("id", companyId)
    .maybeSingle();

  if (error) {
    if (isMissingRelationError(error)) {
      return failure("unavailable", "Company intelligence database migration is not applied.", "migration_required");
    }
    return internalFailure(error);
  }
  const row = data as CompanyRow | null;
  if (!row) {
    return failure("not_found", "Company workspace not found.");
  }

  if (row.organization_id) {
    const orgCheck = await ensureOrganizationAccess(userId, row.organization_id, db);
    if (!orgCheck.ok) return orgCheck;
  } else if (row.user_id !== userId) {
    return failure("not_found", "Company workspace not found.");
  }

  return ok(row);
}

export async function createOrUpsertCompanyWorkspace(
  db: Db,
  input: CreateCompanyWorkspaceInput,
): Promise<ServiceResult<{ company: CompanyRow; snapshot: CompanySnapshotRow; created: boolean }>> {
  const orgId = input.organizationId ?? null;
  const orgCheck = await ensureOrganizationAccess(input.userId, orgId, db);
  if (!orgCheck.ok) return orgCheck;

  let normalizedCinValue: string | null = null;
  let decodedClass: InferredCompanyClass | null = null;
  let decodedListing: "listed" | "unlisted" | null = null;
  let decodedState: string | null = null;
  let decodedNic: string | null = null;

  if (input.cin?.trim()) {
    const check = validateAndDecodeCin(input.cin);
    if (!check.valid) {
      return failure("validation", check.reason, "invalid_cin");
    }
    normalizedCinValue = check.decoded.cin;
    decodedClass = check.decoded.inferredClass;
    decodedListing = check.decoded.listingStatus;
    decodedState = check.decoded.stateName;
    decodedNic = check.decoded.nicCode;
  }

  const canonicalName = input.canonicalName.trim();
  if (!canonicalName) {
    return failure("validation", "Company canonicalName is required.");
  }
  const normalizedName = normalizeCompanyName(canonicalName);
  const nowIso = new Date().toISOString();
  const sourceId = input.sourceId?.trim() || (normalizedCinValue ? "in.cin_deterministic" : "user.manual");
  const sourceVersion = input.sourceVersion?.trim() || "v1";
  const verificationStatus: CompanySnapshotVerificationStatus =
    input.verificationStatus
    ?? (sourceId === "in.mca_company_master"
      ? "OFFICIAL_LEAD_UNCONFIRMED"
      : normalizedCinValue
        ? "DETERMINISTIC"
        : "USER_UPLOAD_UNCONFIRMED");

  const payloadForHash = {
    cin: normalizedCinValue,
    canonicalName,
    sourceId,
    sourceVersion,
    sourceUpdatedAt: input.sourceUpdatedAt ?? null,
    metadata: input.rawMetadata ?? {},
  };
  const contentHash = sha256Json(payloadForHash);

  let existing: CompanyRow | null = null;
  if (normalizedCinValue) {
    let query = db.from("companies").select("*").eq("cin", normalizedCinValue);
    query = orgId ? query.eq("organization_id", orgId) : query.eq("user_id", input.userId).is("organization_id", null);
    const { data, error } = await query.maybeSingle();
    if (error) {
      if (isMissingRelationError(error)) {
        return failure("unavailable", "Company intelligence database migration is not applied.", "migration_required");
      }
      return internalFailure(error);
    }
    existing = (data as CompanyRow | null) ?? null;
  }

  let companyRow: CompanyRow;
  let created = false;

  if (!existing) {
    const { data, error } = await db
      .from("companies")
      .insert({
        user_id: input.userId,
        organization_id: orgId,
        cin: normalizedCinValue,
        canonical_name: canonicalName,
        normalized_name: normalizedName,
        company_class: input.companyClass ?? decodedClass,
        listing_status: input.listingStatus ?? decodedListing,
        incorporation_date: input.incorporationDate ?? null,
        roc: input.roc ?? null,
        state: input.state ?? decodedState,
        company_status: input.companyStatus ?? null,
        registered_address: input.registeredAddress ?? null,
        nic_code: decodedNic,
        identity_status: normalizedCinValue ? "CANDIDATE_MATCH" : "UNCONFIRMED",
        source_id: sourceId,
        source_version: sourceVersion,
        source_updated_at: input.sourceUpdatedAt ?? null,
        source_url: input.sourceUrl ?? OFFICIAL_MCA_PORTAL_URLS.mcaMasterData,
        content_hash: contentHash,
        retrieved_at: nowIso,
      })
      .select("*")
      .single();

    if (error || !data) {
      if (isMissingRelationError(error)) {
        return failure("unavailable", "Company intelligence database migration is not applied.", "migration_required");
      }
      return internalFailure(error ?? new Error("Failed to create company workspace"));
    }
    companyRow = data as CompanyRow;
    created = true;
  } else {
    // Idempotent deduplication by tenant + CIN: keep CONFIRMED_BY_USER intact and do
    // not clobber lawyer-confirmed identity with an unconfirmed lead.
    const shouldRefreshLeadFields = existing.identity_status !== "CONFIRMED_BY_USER";
    const updates: Record<string, unknown> = {
      updated_at: nowIso,
    };
    if (shouldRefreshLeadFields) {
      updates.canonical_name = canonicalName;
      updates.normalized_name = normalizedName;
      if (input.companyClass ?? decodedClass) updates.company_class = input.companyClass ?? decodedClass;
      if (input.listingStatus ?? decodedListing) updates.listing_status = input.listingStatus ?? decodedListing;
      if (input.incorporationDate) updates.incorporation_date = input.incorporationDate;
      if (input.roc) updates.roc = input.roc;
      if (input.state ?? decodedState) updates.state = input.state ?? decodedState;
      if (input.companyStatus) updates.company_status = input.companyStatus;
      if (input.registeredAddress) updates.registered_address = input.registeredAddress;
      updates.source_id = sourceId;
      updates.source_version = sourceVersion;
      updates.source_updated_at = input.sourceUpdatedAt ?? existing.source_updated_at;
      updates.source_url = input.sourceUrl ?? existing.source_url;
      updates.content_hash = contentHash;
      updates.retrieved_at = nowIso;
    }

    const { data, error } = await db
      .from("companies")
      .update(updates)
      .eq("id", existing.id)
      .select("*")
      .single();

    if (error || !data) {
      return internalFailure(error ?? new Error("Failed to update company workspace"));
    }
    companyRow = data as CompanyRow;
  }

  const { data: snapData, error: snapError } = await db
    .from("company_snapshots")
    .insert({
      company_id: companyRow.id,
      user_id: input.userId,
      organization_id: companyRow.organization_id,
      source_id: sourceId,
      source_version: sourceVersion,
      source_url: input.sourceUrl ?? OFFICIAL_MCA_PORTAL_URLS.mcaMasterData,
      source_updated_at: input.sourceUpdatedAt ?? null,
      content_hash: contentHash,
      retrieved_at: nowIso,
      verification_status: verificationStatus,
      facts: [],
      unmatched_fields: [],
      raw_metadata: {
        cin: normalizedCinValue,
        canonicalName,
        ...(input.rawMetadata ?? {}),
      },
    })
    .select("*")
    .single();

  if (snapError || !snapData) {
    return internalFailure(snapError ?? new Error("Failed to persist company provenance snapshot"));
  }

  return ok({
    company: companyRow,
    snapshot: snapData as CompanySnapshotRow,
    created,
  });
}

export async function listCompanyWorkspaces(
  db: Db,
  input: { userId: string; organizationId?: string | null; query?: string; limit?: number },
): Promise<ServiceResult<CompanyRow[]>> {
  const orgId = input.organizationId ?? null;
  const orgCheck = await ensureOrganizationAccess(input.userId, orgId, db);
  if (!orgCheck.ok) return orgCheck;

  let query = db.from("companies").select("*");
  query = orgId
    ? query.eq("organization_id", orgId)
    : query.eq("user_id", input.userId).is("organization_id", null);

  if (input.query?.trim()) {
    const trimmed = input.query.trim();
    const cinNorm = normalizeCin(trimmed);
    const nameNorm = normalizeCompanyName(trimmed);
    query = query.or(`cin.eq.${cinNorm},normalized_name.ilike.%${nameNorm}%`);
  }

  const limit = Math.max(1, Math.min(input.limit ?? 25, 100));
  const { data, error } = await query
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (error) {
    if (isMissingRelationError(error)) {
      return failure("unavailable", "Company intelligence database migration is not applied.", "migration_required");
    }
    return internalFailure(error);
  }
  return ok((data ?? []) as CompanyRow[]);
}

export async function getCompanyWorkspace(
  db: Db,
  input: { userId: string; companyId: string },
): Promise<ServiceResult<CompanyWorkspaceDetail>> {
  const companyRes = await loadAuthorizedCompanyRow(db, input.userId, input.companyId);
  if (!companyRes.ok) return companyRes;

  const [snapshotsRes, confirmationsRes] = await Promise.all([
    db
      .from("company_snapshots")
      .select("*")
      .eq("company_id", input.companyId)
      .order("created_at", { ascending: false })
      .limit(20),
    db
      .from("company_identity_confirmations")
      .select("*")
      .eq("company_id", input.companyId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  if (snapshotsRes.error) return internalFailure(snapshotsRes.error);
  if (confirmationsRes.error) return internalFailure(confirmationsRes.error);

  return ok({
    company: companyRes.data,
    snapshots: (snapshotsRes.data ?? []) as CompanySnapshotRow[],
    confirmations: (confirmationsRes.data ?? []) as CompanyConfirmationRow[],
    officialPortalUrls: OFFICIAL_MCA_PORTAL_URLS,
  });
}

export async function recordMcaUploadSnapshot(
  db: Db,
  input: {
    userId: string;
    companyId: string;
    text: string;
    uploadedOn: string;
  },
): Promise<ServiceResult<{ parsed: ParsedMcaMasterData; snapshot: CompanySnapshotRow; company: CompanyRow }>> {
  const companyRes = await loadAuthorizedCompanyRow(db, input.userId, input.companyId);
  if (!companyRes.ok) return companyRes;

  let parsed: ParsedMcaMasterData;
  try {
    parsed = parseMcaMasterText({ text: input.text, uploadedOn: input.uploadedOn });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to parse uploaded MCA Master Data.";
    return failure("validation", message, "mca_parse_error");
  }

  const parsedCinRaw = parsed.byField.cin?.value ?? null;
  if (parsedCinRaw && companyRes.data.cin) {
    const normalizedParsed = normalizeCin(parsedCinRaw);
    if (normalizedParsed !== companyRes.data.cin) {
      return failure(
        "conflict",
        `Uploaded MCA Master Data CIN (${normalizedParsed}) does not match workspace CIN (${companyRes.data.cin}).`,
        "cin_mismatch",
      );
    }
  }

  const nowIso = new Date().toISOString();
  const { data: snapData, error: snapError } = await db
    .from("company_snapshots")
    .insert({
      company_id: companyRes.data.id,
      user_id: input.userId,
      organization_id: companyRes.data.organization_id,
      source_id: parsed.sourceId,
      source_version: `uploaded-${parsed.uploadedOn}`,
      source_url: OFFICIAL_MCA_PORTAL_URLS.mcaMasterData,
      source_updated_at: parsed.uploadedOn,
      content_hash: parsed.contentHash,
      retrieved_at: nowIso,
      verification_status: "USER_UPLOAD_UNCONFIRMED",
      facts: parsed.facts,
      unmatched_fields: parsed.unmatched,
      raw_metadata: {
        sourceLabel: parsed.sourceLabel,
        directorLinesDropped: parsed.directorLinesDropped,
      },
    })
    .select("*")
    .single();

  if (snapError || !snapData) {
    return internalFailure(snapError ?? new Error("Failed to record MCA upload snapshot"));
  }

  // Note: uploaded facts stay UNCONFIRMED until lawyer explicitly confirms via confirmCompanyIdentity().
  // Only fill previously null auxiliary leads if not already confirmed.
  let updatedCompany = companyRes.data;
  if (companyRes.data.identity_status !== "CONFIRMED_BY_USER") {
    const parsedIncorp = parseDmyOrIsoDate(parsed.byField.incorporated_on?.value);
    const cinCheck = parsedCinRaw ? validateAndDecodeCin(parsedCinRaw) : null;
    const listedFact = parsed.byField.listed?.value;
    const listingStatus =
      listedFact === "yes" ? "listed" : listedFact === "no" ? "unlisted" : companyRes.data.listing_status;

    const { data: patched, error: patchError } = await db
      .from("companies")
      .update({
        roc: companyRes.data.roc ?? parsed.byField.roc?.value ?? null,
        state: companyRes.data.state ?? parsed.byField.state?.value ?? null,
        company_status: companyRes.data.company_status ?? parsed.byField.status?.value ?? null,
        registered_address: companyRes.data.registered_address ?? parsed.byField.registered_address?.value ?? null,
        incorporation_date: companyRes.data.incorporation_date ?? parsedIncorp,
        listing_status: listingStatus,
        company_class: companyRes.data.company_class ?? (cinCheck?.valid ? cinCheck.decoded.inferredClass : null),
        updated_at: nowIso,
      })
      .eq("id", companyRes.data.id)
      .select("*")
      .single();

    if (!patchError && patched) {
      updatedCompany = patched as CompanyRow;
    }
  }

  return ok({
    parsed,
    snapshot: snapData as CompanySnapshotRow,
    company: updatedCompany,
  });
}

export async function confirmCompanyIdentity(
  db: Db,
  input: ConfirmCompanyIdentityInput,
): Promise<ServiceResult<{ company: CompanyRow; confirmation: CompanyConfirmationRow }>> {
  const companyRes = await loadAuthorizedCompanyRow(db, input.userId, input.companyId);
  if (!companyRes.ok) return companyRes;

  let confirmedCin: string | null = companyRes.data.cin;
  let decodedClass = companyRes.data.company_class;
  let decodedListing = companyRes.data.listing_status;
  let decodedState = companyRes.data.state;
  let decodedNic = companyRes.data.nic_code;

  if (input.confirmedCin !== undefined) {
    if (input.confirmedCin === null || input.confirmedCin.trim() === "") {
      confirmedCin = null;
    } else {
      const check = validateAndDecodeCin(input.confirmedCin);
      if (!check.valid) {
        return failure("validation", check.reason, "invalid_cin");
      }
      confirmedCin = check.decoded.cin;
      decodedClass = decodedClass ?? check.decoded.inferredClass;
      decodedListing = decodedListing ?? check.decoded.listingStatus;
      decodedState = decodedState ?? check.decoded.stateName;
      decodedNic = check.decoded.nicCode;
    }
  }

  const confirmedName = input.confirmedName.trim();
  if (!confirmedName) {
    return failure("validation", "confirmedName is required.");
  }

  const confirmedFields = {
    cin: confirmedCin,
    canonicalName: confirmedName,
    companyClass: input.companyClass ?? decodedClass,
    listingStatus: input.listingStatus ?? decodedListing,
    incorporationDate: input.incorporationDate ?? companyRes.data.incorporation_date,
    roc: input.roc ?? companyRes.data.roc,
    state: input.state ?? decodedState,
    companyStatus: input.companyStatus ?? companyRes.data.company_status,
    registeredAddress: input.registeredAddress ?? companyRes.data.registered_address,
  };

  const { data: confData, error: confError } = await db
    .from("company_identity_confirmations")
    .insert({
      company_id: companyRes.data.id,
      snapshot_id: input.snapshotId ?? null,
      confirmed_by: input.userId,
      confirmed_cin: confirmedCin,
      confirmed_name: confirmedName,
      decision: input.decision,
      confirmed_fields: confirmedFields,
      notes: input.notes ?? null,
    })
    .select("*")
    .single();

  if (confError || !confData) {
    return internalFailure(confError ?? new Error("Failed to record identity confirmation"));
  }

  const nextIdentityStatus: CompanyIdentityStatus =
    input.decision === "CONFIRMED"
      ? "CONFIRMED_BY_USER"
      : input.decision === "AMBIGUOUS_NEEDS_REVIEW"
        ? "CANDIDATE_MATCH"
        : "UNCONFIRMED";

  const nowIso = new Date().toISOString();
  const companyUpdates =
    input.decision === "CONFIRMED"
      ? {
          cin: confirmedCin,
          canonical_name: confirmedName,
          normalized_name: normalizeCompanyName(confirmedName),
          company_class: confirmedFields.companyClass,
          listing_status: confirmedFields.listingStatus,
          incorporation_date: confirmedFields.incorporationDate,
          roc: confirmedFields.roc,
          state: confirmedFields.state,
          company_status: confirmedFields.companyStatus,
          registered_address: confirmedFields.registeredAddress,
          nic_code: decodedNic,
          identity_status: nextIdentityStatus,
          updated_at: nowIso,
        }
      : {
          identity_status: nextIdentityStatus,
          updated_at: nowIso,
        };

  const { data: updatedCompany, error: updateError } = await db
    .from("companies")
    .update(companyUpdates)
    .eq("id", companyRes.data.id)
    .select("*")
    .single();

  if (updateError || !updatedCompany) {
    return internalFailure(updateError ?? new Error("Failed to update company identity status"));
  }

  return ok({
    company: updatedCompany as CompanyRow,
    confirmation: confData as CompanyConfirmationRow,
  });
}

function hydrateMoneyFigure(
  raw: { amount: number; financialYear: string } | null | undefined,
): { amount: Money; financialYear: string } | null {
  if (!raw) return null;
  return {
    amount: new Money(raw.amount),
    financialYear: raw.financialYear,
  };
}

export async function assessCompanyCompliance(
  db: Db,
  input: CompanyComplianceAssessmentInput,
): Promise<ServiceResult<CompanyComplianceAssessmentResult>> {
  const companyRes = await loadAuthorizedCompanyRow(db, input.userId, input.companyId);
  if (!companyRes.ok) return companyRes;

  const company = companyRes.data;
  if (input.requireConfirmedIdentity && company.identity_status !== "CONFIRMED_BY_USER") {
    return failure(
      "conflict",
      "Company identity has not been confirmed by a human reviewer; confirm CIN and incorporation details before statutory evaluation.",
      "identity_unconfirmed",
    );
  }

  const overrides = input.profileOverrides ?? {};
  const profileOverrides: Partial<Omit<CompanyProfile, "asOf">> = {
    ...(overrides.companyClass ? { companyClass: overrides.companyClass } : {}),
    ...(overrides.incorporationDate ? { incorporationDate: overrides.incorporationDate } : {}),
    ...(overrides.isListed !== undefined ? { isListed: overrides.isListed } : {}),
    ...(overrides.isSection8 !== undefined ? { isSection8: overrides.isSection8 } : {}),
    ...(overrides.isGovernmentCompany !== undefined ? { isGovernmentCompany: overrides.isGovernmentCompany } : {}),
    ...(overrides.isNidhi !== undefined ? { isNidhi: overrides.isNidhi } : {}),
    ...(overrides.isProducerCompany !== undefined ? { isProducerCompany: overrides.isProducerCompany } : {}),
    ...(overrides.governedBySpecialAct !== undefined ? { governedBySpecialAct: overrides.governedBySpecialAct } : {}),
    ...(overrides.isHoldingCompany !== undefined ? { isHoldingCompany: overrides.isHoldingCompany } : {}),
    ...(overrides.isSubsidiaryCompany !== undefined ? { isSubsidiaryCompany: overrides.isSubsidiaryCompany } : {}),
    ...(overrides.isDormant !== undefined ? { isDormant: overrides.isDormant } : {}),
    ...(overrides.paidUpCapital !== undefined ? { paidUpCapital: hydrateMoneyFigure(overrides.paidUpCapital) } : {}),
    ...(overrides.turnover !== undefined ? { turnover: hydrateMoneyFigure(overrides.turnover) } : {}),
    ...(overrides.netWorth !== undefined ? { netWorth: hydrateMoneyFigure(overrides.netWorth) } : {}),
    ...(overrides.netProfit !== undefined ? { netProfit: hydrateMoneyFigure(overrides.netProfit) } : {}),
    ...(overrides.freeReserves !== undefined ? { freeReserves: hydrateMoneyFigure(overrides.freeReserves) } : {}),
    ...(overrides.securitiesPremium !== undefined ? { securitiesPremium: hydrateMoneyFigure(overrides.securitiesPremium) } : {}),
    ...(overrides.borrowings !== undefined ? { borrowings: hydrateMoneyFigure(overrides.borrowings) } : {}),
    ...(overrides.depositsAccepted !== undefined ? { depositsAccepted: hydrateMoneyFigure(overrides.depositsAccepted) } : {}),
    ...(overrides.memberCount !== undefined ? { memberCount: overrides.memberCount } : {}),
    ...(overrides.directorCount !== undefined ? { directorCount: overrides.directorCount } : {}),
    ...(overrides.independentDirectorCount !== undefined ? { independentDirectorCount: overrides.independentDirectorCount } : {}),
    ...(overrides.womenDirectorCount !== undefined ? { womenDirectorCount: overrides.womenDirectorCount } : {}),
    ...(overrides.latestFinancialYear !== undefined ? { latestFinancialYear: overrides.latestFinancialYear } : {}),
  };

  const hydrated = buildComplianceProfileFromFacts({
    cin: company.cin,
    companyClass: company.company_class,
    incorporationDate: company.incorporation_date,
    listingStatus: company.listing_status,
    asOf: input.asOf,
    overrides: profileOverrides,
  });

  if (!hydrated.ok) {
    return failure("validation", hydrated.reason, "missing_required_company_facts");
  }

  const evidence = (input.evidence ?? {}) as Evidence;
  const rows = build(hydrated.profile, REGISTER, evidence);
  const summary = render(hydrated.profile, rows);

  return ok({
    companyId: company.id,
    cin: company.cin,
    canonicalName: company.canonical_name,
    identityStatus: company.identity_status,
    asOf: input.asOf,
    requiresHumanLegalReview: true,
    rows,
    summary,
    counts: {
      totalObligations: rows.length,
      needsAttention: rows.filter((r) => r.needsAttention).length,
      satisfied: rows.filter((r) => r.state === "APPLIES_SATISFIED").length,
      notSatisfied: rows.filter((r) => r.state === "APPLIES_NOT_SATISFIED").length,
      undetermined: rows.filter((r) => r.state === "APPLIES_UNDETERMINED").length,
      doesNotApply: rows.filter((r) => r.state === "DOES_NOT_APPLY").length,
    },
  });
}
