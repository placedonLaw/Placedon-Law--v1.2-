import { Scale } from "lucide-react";
import { useId, useState } from "react";
import type { Message } from "@/app/components/shared/types";
import { legalResearchSourceLabel } from "@/app/lib/legalResearch";

type PlacedonResearch = NonNullable<Message["placedonResearch"]>;

const STATUS_LABELS: Record<string, string> = {
  ANSWERED: "Answer",
  VERIFIED: "Answer",
  BLOCKED: "Research unavailable",
  PARTIAL: "Partial answer",
  NEEDS_LAWYER: "Lawyer review needed",
  NEEDS_CLARIFICATION: "More detail needed",
  ABSTAINED: "No supported answer",
  UNANSWERED: "No supported answer",
  FAILED: "Couldn’t complete",
  CANCELLED: "Stopped",
  COMPLETED: "Complete",
  QUEUED: "Queued",
  RUNNING: "Researching",
  SENDING: "Sending question",
  OUTCOME_UNKNOWN: "Status unknown",
};

const CHECK_LABELS: Record<string, string> = {
  SEARCHED: "Searched",
  SEARCHED_EMPTY: "Searched · no match",
  NOT_SEARCHED: "Not searched",
  BLOCKED: "Blocked by policy",
  NOT_CONNECTED: "Not connected",
  AVAILABLE: "Available",
};

const TRACE_STATUS_LABELS: Record<string, string> = {
  COMPLETED: "Complete",
  BLOCKED: "Blocked",
  NOT_RUN: "Not run",
  FAILED: "Failed",
};

const TRACE_REASON_LABELS: Record<string, string> = {
  NO_ELIGIBLE_SOURCE: "No approved source was available",
  MODEL_ROUTE_NOT_APPROVED: "No approved model route is configured",
  REGION_POLICY_MISMATCH: "The model route is outside the approved region",
  DOCUMENT_CONTEXT_REQUIRED: "Authorized document content is missing",
  DOCUMENT_AUTHORIZATION_REQUIRED: "Document access is not approved",
  EVIDENCE_ADAPTER_NOT_CONFIGURED: "Legal evidence retrieval is not configured",
  MODEL_ADAPTER_NOT_CONFIGURED: "Model generation is not configured",
  LAWYER_REVIEW_ADAPTER_NOT_CONFIGURED: "Lawyer review queue is not configured",
  INVALID_OR_EMPTY_EVIDENCE: "No usable authorized evidence was found",
  CITATION_INTEGRITY_FAILED: "Citation checks did not pass",
  HISTORICAL_LAW_VERSION_NOT_AVAILABLE: "Historical law version is not available",
  SOURCE_SEARCHED: "Source searched; evidence found",
  NO_MATCHING_EVIDENCE: "Source searched; no matching evidence",
  SOURCE_SEARCH_INCOMPLETE: "Research is incomplete because a selected source failed",
  SOURCE_HTTP_401: "The source provider rejected its server credential",
  SOURCE_HTTP_403: "The source provider denied access; check its access terms",
  SOURCE_HTTP_429: "The source provider rate limit was reached; retry later",
  SOURCE_HTTP_503: "The source provider is temporarily unavailable",
  SOURCE_INVALID_JSON: "The source provider returned an unreadable response",
  SOURCE_FEED_EMPTY: "The selected feed returned no readable entries",
  SOURCE_RESPONSE_TOO_LARGE: "The source response exceeded the configured safety limit",
  ECOURTSINDIA_CREDENTIAL_REQUIRED: "The eCourtsIndia API credential is not configured",
  DATA_GOV_IN_CREDENTIAL_OR_RESOURCE_REQUIRED: "The data.gov.in API key or dataset resource ID is not configured",
};

function readableStep(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

function defaultDetail(status: string): string | undefined {
  if (status === "FAILED") return "This is a processing failure, not a finding about the law.";
  if (status === "CANCELLED") return "This request was stopped before a supported answer was returned.";
  if (status === "OUTCOME_UNKNOWN") return "The request may still be processing. Check its status before starting another attempt.";
  if (status === "NEEDS_LAWYER") return "A lawyer should review this answer before it is relied on.";
  if (status === "PARTIAL") return "Some parts of the question remain unanswered. Check the cited passages.";
  if (status === "ABSTAINED" || status === "UNANSWERED") return "No supported legal answer was returned for this question.";
  if (status === "NEEDS_CLARIFICATION") return "Add the missing detail, then ask again.";
  if (status === "BLOCKED") return "No approved source and model route are available. No model call was made; this is not a finding about the law.";
  if (status === "COMPLETED") return "The run finished without returning a supported legal answer.";
  if (["QUEUED", "RUNNING", "SENDING"].includes(status)) return "This request is still processing.";
  return undefined;
}

function retrievedDate(value: string): string | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function readableStatus(value: string): string {
  return CHECK_LABELS[value.toUpperCase()] ?? value.toLowerCase().replaceAll("_", " ");
}

export function PlacedonResearchMessage({ research, onRefreshRun, onRetryUnknownRequest }: {
  research: PlacedonResearch;
  onRefreshRun?: (runId: string) => Promise<void>;
  onRetryUnknownRequest?: () => Promise<void>;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [traceOpen, setTraceOpen] = useState(() =>
    research.status.toUpperCase() === "BLOCKED" && (research.trace?.length ?? 0) > 0,
  );
  const [showAllEvidence, setShowAllEvidence] = useState(false);
  const [expandedPassages, setExpandedPassages] = useState<string[]>([]);
  const traceId = useId();
  const envelope = research.envelope;
  const status = (envelope?.status ?? research.status).toUpperCase();
  const blocks = envelope?.text_blocks ?? [];
  const citations = envelope?.citations ?? [];
  const bodies = envelope?.bodies ?? [];
  const files = envelope?.files ?? [];
  const workflowTrace = research.trace ?? [];
  const claims = research.claims ?? [];
  const evidence = research.evidence ?? [];
  const researchIssues = research.researchIssues ?? [];
  const hasPublicWebEvidence = evidence.some((passage) => passage.sourceId === "in.public_web");
  const hasCourtEvidence = evidence.some((passage) => passage.sourceId === "in.ecourtsindia");
  const hasCompanyEvidence = evidence.some((passage) => passage.sourceId === "in.mca_company_master");
  const hasOfficialFeedEvidence = evidence.some((passage) => ["in.sebi_rss", "in.rbi_rss", "in.nse_rss"].includes(passage.sourceId));
  const isResearchLead = hasPublicWebEvidence || hasOfficialFeedEvidence;
  const evidenceUnit = isResearchLead ? "lead" : "passage";
  const evidenceHeading = hasCourtEvidence ? "Indian court research" : hasCompanyEvidence ? "MCA company records" : hasOfficialFeedEvidence ? "Official source leads" : hasPublicWebEvidence ? "Public web research leads" : "Retrieved legislation";
  const label = status === "BLOCKED" && evidence.length > 0
    ? "Evidence found · answer not generated"
    : STATUS_LABELS[status] ?? "Research status";
  const detail = research.detail ?? (status === "BLOCKED" && evidence.length > 0
    ? "Evidence was retrieved, but no supported answer was generated. Review the passages and official sources below."
    : defaultDetail(status));
  const hasAnswer = (blocks.length > 0 || (status === "NEEDS_LAWYER" && claims.length > 0)) && ["ANSWERED", "VERIFIED", "PARTIAL", "NEEDS_LAWYER"].includes(status);
  const hasTrace = workflowTrace.length > 0 || citations.length > 0 || bodies.length > 0 || files.length > 0 || evidence.length > 0 || researchIssues.length > 0;
  const traceCount = citations.length || evidence.length || workflowTrace.length;
  const traceUnit = citations.length > 0
    ? (traceCount === 1 ? "citation" : "citations")
    : evidence.length > 0
      ? (traceCount === 1 ? "passage" : "passages")
      : (traceCount === 1 ? "step" : "steps");
  const traceLabel = `${hasAnswer ? "How this answer was built" : "Sources and processing"}${traceCount ? ` · ${traceCount} ${traceUnit}` : ""}`;
  const refreshAvailable = !!research.run_id && !!onRefreshRun && ["QUEUED", "RUNNING", "SENDING", "OUTCOME_UNKNOWN"].includes(status);
  const visibleEvidence = showAllEvidence ? evidence : evidence.slice(0, 3);

  async function refresh() {
    if (!research.run_id || !onRefreshRun || refreshing) return;
    setRefreshing(true);
    try {
      await onRefreshRun(research.run_id);
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <section className="w-full rounded-2xl border border-gray-200 bg-white px-4 py-4 text-gray-900 shadow-sm" aria-label={label}>
      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        <Scale className="h-4 w-4 text-gray-600" aria-hidden="true" />
        <span>{label}</span>
        {envelope?.as_of && <span className="font-normal text-gray-500">Law checked as of {envelope.as_of}</span>}
      </div>

      {hasAnswer ? (
        <div className="mt-3 space-y-3 text-sm leading-6">
          {status === "NEEDS_LAWYER" && claims.length > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950" role="note">
              <p className="font-semibold">Draft for lawyer review · not approved</p>
              <div className="mt-2 space-y-3">
                {claims.map((claim, index) => (
                  <div key={`claim-${index}`}>
                    <p>{claim.text}</p>
                    {claim.citations.length > 0 && (
                      <ul className="mt-1 space-y-1 text-xs leading-5 text-amber-900">
                        {claim.citations.map((citation, citationIndex) => (
                          <li key={`${citation.passageId}-${citationIndex}`}>
                            Evidence passage {citation.passageId}: “{citation.quote}”
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          {blocks.map((block, index) => (
            <p key={`${block.citation_ids.join("-")}-${index}`}>
              {block.text}
              {block.citation_ids.map((citationId) => {
                const citationIndex = citations.findIndex((citation) => citation.id === citationId);
                if (citationIndex < 0) return null;
                const citation = citations[citationIndex]!;
                return (
                  <button
                    key={citationId}
                    type="button"
                    className="ml-1 inline-flex min-h-6 min-w-6 items-center justify-center rounded-full bg-gray-100 px-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                    aria-label={`Open source ${citationIndex + 1}: ${citation.instrument}, ${citation.provision}`}
                    aria-expanded={traceOpen}
                    aria-controls={traceId}
                    onClick={() => setTraceOpen(true)}
                  >
                    {citationIndex + 1}
                  </button>
                );
              })}
            </p>
          ))}
        </div>
      ) : detail ? (
        <p className="mt-2 text-sm leading-6 text-gray-600" role={status === "FAILED" ? "alert" : "status"}>{detail}</p>
      ) : null}

      {evidence.length > 0 && (
        <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 p-3" aria-label={evidenceHeading}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="text-sm font-semibold text-gray-900">{evidenceHeading} · {evidence.length} {evidence.length === 1 ? evidenceUnit : `${evidenceUnit}s`}</p>
            <p className="text-xs text-gray-600">{hasCourtEvidence ? "Independent provider · verify against the court record" : hasOfficialFeedEvidence ? "Headline/summary only · open the original document" : hasPublicWebEvidence ? "Research leads · verify with official sources" : "Evidence only · no AI answer generated"}</p>
          </div>
          <ol className="mt-2 space-y-3">
            {visibleEvidence.map((passage, index) => {
              const expanded = expandedPassages.includes(passage.id);
              const isLong = passage.text.length > 720;
              const excerpt = isLong && !expanded
                ? `${passage.text.slice(0, 720).replace(/\s+\S*$/, "")}…`
                : passage.text;
              return (
              <li key={passage.id} className="rounded-lg border border-gray-200 bg-white p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="text-sm font-medium text-gray-900">
                    {index + 1}. {passage.title}{passage.sectionNumber ? ` · Section ${passage.sectionNumber}` : ""}
                  </p>
                  <a className="text-xs font-medium text-blue-700 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                    href={passage.sourceUrl} target="_blank" rel="noreferrer noopener">
                    {passage.sourceClass === "THIRD_PARTY" ? "Open provider record" : passage.sourceId === "in.public_web" ? "Open source" : "Open source document"}
                  </a>
                </div>
                {passage.sectionTitle && <p className="mt-1 text-xs text-gray-600">{passage.sectionTitle}</p>}
                <blockquote className="mt-2 border-l-2 border-gray-300 pl-3 text-sm leading-6 text-gray-700">{excerpt}</blockquote>
                {isLong && (
                  <button
                    type="button"
                    className="mt-2 rounded-md text-xs font-medium text-blue-700 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                    aria-expanded={expanded}
                    onClick={() => setExpandedPassages((current) => expanded
                      ? current.filter((id) => id !== passage.id)
                      : [...current, passage.id])}
                  >
                    {expanded ? "Show less" : "Read full passage"}
                  </button>
                )}
                <p className="mt-2 text-xs text-gray-500">
                  {passage.publisher} · {passage.sourceId === "in.public_web" ? `searched via ${passage.sourceVersion}` : passage.sourceClass === "THIRD_PARTY" ? `third-party record${passage.court ? ` · ${passage.court}` : ""}${passage.cnr ? ` · CNR ${passage.cnr}` : ""}${passage.caseNumber ? ` · ${passage.caseNumber}` : ""}${passage.decisionDate ? ` · date ${passage.decisionDate}` : ""}` : `source ${passage.sourceVersion}${passage.year ? ` · Act year ${passage.year}` : ""}${passage.actStatus ? ` · snapshot status: ${passage.actStatus}` : ""}`}{passage.retrievedAt ? ` · retrieved ${retrievedDate(passage.retrievedAt) ?? passage.retrievedAt}` : ""}
                </p>
              </li>
              );
            })}
            {evidence.length > 3 && (
              <li className="pt-1">
                <button
                  type="button"
                  className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                  aria-expanded={showAllEvidence}
                  onClick={() => setShowAllEvidence((value) => !value)}
                >
                  {showAllEvidence ? "Show fewer passages" : `Show all ${evidence.length} passages`}
                </button>
              </li>
            )}
          </ol>
        </div>
      )}

      {refreshAvailable && (
        <button
          type="button"
          className="mt-3 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-60"
          disabled={refreshing}
          onClick={() => void refresh()}
        >
          {refreshing ? "Checking…" : "Check status"}
        </button>
      )}

      {status === "OUTCOME_UNKNOWN" && research.retry && onRetryUnknownRequest && (
        <button
          type="button"
          className="mt-3 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-60"
          disabled={retrying}
          onClick={async () => {
            if (retrying) return;
            setRetrying(true);
            try {
              await onRetryUnknownRequest();
            } finally {
              setRetrying(false);
            }
          }}
        >
          {retrying ? "Checking…" : "Check same request"}
        </button>
      )}

      {hasTrace && (
        <div className="mt-3 border-t border-gray-100 pt-3">
          <button
            type="button"
            className="text-sm font-medium text-gray-700 hover:text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            aria-expanded={traceOpen}
            aria-controls={traceId}
            onClick={() => setTraceOpen((open) => !open)}
          >
            {traceLabel}
          </button>
          {traceOpen && (
            <div id={traceId} role="region" aria-label="Sources and checks" className="mt-3 space-y-4 text-sm">
              {workflowTrace.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Workflow steps</h3>
                  <ol className="mt-2 space-y-2">
                    {workflowTrace.map((entry, index) => (
                      <li key={`${entry.step}-${index}`} className="flex items-center justify-between gap-4 text-gray-700">
                        <span>{entry.sourceId ? legalResearchSourceLabel(entry.sourceId) : readableStep(entry.step)}</span>
                        <span className="shrink-0 text-right text-xs text-gray-500">
                          {TRACE_STATUS_LABELS[entry.status.toUpperCase()] ?? "Recorded"}
                          {entry.reason ? <span className="block">{TRACE_REASON_LABELS[entry.reason] ?? TRACE_REASON_LABELS[entry.reason.split(":", 1)[0]] ?? readableStep(entry.reason)}</span> : null}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              {researchIssues.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Deep research coverage</h3>
                  <ol className="mt-2 space-y-2">
                    {researchIssues.map((issue) => (
                      <li key={issue.id} className="rounded-lg bg-gray-50 px-3 py-2">
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-medium text-gray-800">{issue.label}</span>
                          <span className="shrink-0 text-xs text-gray-500">
                            {readableStatus(issue.status)} · {issue.evidenceIds.length} {issue.evidenceIds.length === 1 ? "passage" : "passages"}
                          </span>
                        </div>
                        <p className="mt-1 text-xs leading-5 text-gray-600">Search: {issue.query}</p>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-2 text-xs text-gray-500">These are deterministic search angles, not a model-generated legal issue analysis.</p>
                </div>
              )}
              {citations.length > 0 && (
                <ol className="space-y-3">
                  {citations.map((citation, index) => {
                    const date = retrievedDate(citation.fetched_at);
                    return (
                      <li key={citation.id} className="rounded-xl bg-gray-50 p-3">
                        <p className="font-medium"><span className="mr-2 text-gray-500">{index + 1}.</span>{citation.instrument}, {citation.provision}</p>
                        <p className="mt-1 text-xs text-gray-500">{citation.source}{date ? ` · retrieved ${date}` : ""}</p>
                        <blockquote className="mt-2 border-l-2 border-gray-300 pl-3 leading-6 text-gray-700">{citation.quote}</blockquote>
                      </li>
                    );
                  })}
                </ol>
              )}
              {bodies.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Sources checked</h3>
                  <ul className="mt-2 space-y-2">
                    {bodies.map((body, index) => (
                      <li key={`${body.name}-${index}`} className="text-gray-600">
                        <span className="font-medium text-gray-800">{body.name} · {readableStatus(body.status)}</span>{body.note ? ` — ${body.note}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {files.some((file) => file.state !== "READ") && (
                <div className="rounded-xl bg-amber-50 p-3 text-amber-900">
                  <h3 className="font-medium">Files not fully reviewed</h3>
                  <ul className="mt-1 space-y-1 text-sm">
                    {files.filter((file) => file.state !== "READ").map((file, index) => (
                      <li key={`${file.name}-${index}`}>{file.name} · {readableStatus(file.state)}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {hasAnswer && <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-500">Review the cited text before relying on this answer.</p>}
    </section>
  );
}
