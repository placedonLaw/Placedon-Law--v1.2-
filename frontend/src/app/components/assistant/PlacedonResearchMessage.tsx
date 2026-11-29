import { Scale } from "lucide-react";
import { useId, useState } from "react";
import type { Message } from "@/app/components/shared/types";

type PlacedonResearch = NonNullable<Message["placedonResearch"]>;

const STATUS_LABELS: Record<string, string> = {
  ANSWERED: "Answer",
  VERIFIED: "Answer",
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

function defaultDetail(status: string): string | undefined {
  if (status === "FAILED") return "This is a processing failure, not a finding about the law.";
  if (status === "CANCELLED") return "This request was stopped before a supported answer was returned.";
  if (status === "OUTCOME_UNKNOWN") return "The request may still be processing. Check its status before starting another attempt.";
  if (status === "NEEDS_LAWYER") return "A lawyer should review this answer before it is relied on.";
  if (status === "PARTIAL") return "Some parts of the question remain unanswered. Check the cited passages.";
  if (status === "ABSTAINED" || status === "UNANSWERED") return "No supported legal answer was returned for this question.";
  if (status === "NEEDS_CLARIFICATION") return "Add the missing detail, then ask again.";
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

export function PlacedonResearchMessage({ research, onRefreshRun }: {
  research: PlacedonResearch;
  onRefreshRun?: (runId: string) => Promise<void>;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  const traceId = useId();
  const envelope = research.envelope;
  const status = (envelope?.status ?? research.status).toUpperCase();
  const blocks = envelope?.text_blocks ?? [];
  const citations = envelope?.citations ?? [];
  const bodies = envelope?.bodies ?? [];
  const files = envelope?.files ?? [];
  const label = STATUS_LABELS[status] ?? "Research status";
  const detail = research.detail ?? defaultDetail(status);
  const hasAnswer = blocks.length > 0 && ["ANSWERED", "VERIFIED", "PARTIAL", "NEEDS_LAWYER"].includes(status);
  const hasTrace = citations.length > 0 || bodies.length > 0 || files.length > 0;
  const traceLabel = `How this answer was built${citations.length ? ` · ${citations.length} ${citations.length === 1 ? "source" : "sources"}` : ""}`;
  const refreshAvailable = !!research.run_id && !!onRefreshRun && ["QUEUED", "RUNNING", "SENDING", "OUTCOME_UNKNOWN"].includes(status);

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
