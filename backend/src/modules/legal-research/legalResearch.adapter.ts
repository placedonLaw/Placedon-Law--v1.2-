import type { PlacedonSource } from "../placedon/placedon.service";
import type { RetrievedLegalPassage, UpstreamSourceGrant, LegalSourceAvailability, LegalSourceRights } from "./legalResearch.policy";

const UPSTREAM_TO_NATIVE: Record<string, string> = {
  "in.companies_act_2013": "in.companies_act_2013",
  "in.supreme_court": "in.supreme_court",
  "in.high_courts": "in.high_courts",
  "in.public_web": "in.public_web",
};

function resolveAvailability(status: string): LegalSourceAvailability {
  const lower = status.toLowerCase();
  if (lower.includes("available") || lower.includes("connected")) return "AVAILABLE";
  if (lower.includes("licence") || lower.includes("license")) return "LICENSE_REQUIRED";
  if (lower.includes("unavailable")) return "TEMPORARILY_UNAVAILABLE";
  return "NOT_CONNECTED";
}

function resolveRights(source: PlacedonSource): LegalSourceRights {
  const allowed = source.switchable ? "ALLOWED" as const : "UNKNOWN" as const;
  return {
    commercialUse: allowed,
    aiProcessing: allowed,
    display: allowed,
    cacheEvidenceText: "UNKNOWN",
  };
}

export function upstreamSourcesToGrants(
  upstreamSources: readonly PlacedonSource[],
): UpstreamSourceGrant[] {
  const grants: UpstreamSourceGrant[] = [];
  for (const source of upstreamSources) {
    const nativeId = UPSTREAM_TO_NATIVE[source.id] ?? source.id;
    grants.push({
      id: nativeId,
      availability: resolveAvailability(source.status),
      rights: resolveRights(source),
    });
  }
  return grants;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPassageShape(value: unknown): value is {
  id: string; source_id: string; source_version: string; text: string; authorized: boolean;
} {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.source_id === "string" &&
    typeof value.source_version === "string" &&
    typeof value.text === "string" &&
    typeof value.authorized === "boolean"
  );
}

export function extractPassagesFromUpstream(
  upstreamResult: Record<string, unknown>,
): RetrievedLegalPassage[] {
  const envelope = isRecord(upstreamResult.envelope) ? upstreamResult.envelope : upstreamResult;
  const raw = Array.isArray(envelope.passages) ? envelope.passages
    : isRecord(envelope.evidence) && Array.isArray((envelope.evidence as Record<string, unknown>).passages)
      ? (envelope.evidence as Record<string, unknown>).passages as unknown[]
      : null;
  if (!raw) return [];
  return raw.filter(isPassageShape).map((p) => ({
    id: p.id,
    sourceId: UPSTREAM_TO_NATIVE[p.source_id] ?? p.source_id,
    sourceVersion: p.source_version,
    text: p.text,
    authorizedForRequest: p.authorized,
  }));
}
