import { Scale } from "lucide-react";
import { useState } from "react";
import type { Message } from "@/app/components/shared/types";

type PlacedonResearch = NonNullable<Message["placedonResearch"]>;

const STATUS_LABELS: Record<string, string> = {
  ANSWERED: "Legal research",
  VERIFIED: "Legal research",
  PARTIAL: "Partial answer",
  NEEDS_LAWYER: "Needs lawyer review",
  NEEDS_CLARIFICATION: "More detail needed",
  ABSTAINED: "No answer",
  UNANSWERED: "No answer yet",
  FAILED: "Research failed",
  CANCELLED: "Research cancelled",
  COMPLETED: "Research complete",
  QUEUED: "Researching",
  RUNNING: "Researching",
  SENDING: "Sending to Placedon",
  OUTCOME_UNKNOWN: "Status not confirmed",
};

function defaultDetail(status: string): string | undefined {
  if (["FAILED", "CANCELLED", "OUTCOME_UNKNOWN"].includes(status)) {
    return "This is a processing status, not a finding about the law.";
  }
  if (status === "NEEDS_LAWYER") {
    return "The result needs review by a lawyer before you rely on it.";
  }
  if (status === "PARTIAL") {
    return "Some parts of the question remain unanswered. Review the cited passages.";
  }
  if (status === "ABSTAINED" || status === "UNANSWERED") {
    return "Placedon did not return a supported legal answer for this question.";
  }
  if (status === "QUEUED" || status === "RUNNING" || status === "SENDING") {
    return "Placedon is still processing this question.";
  }
  return undefined;
}

export function PlacedonResearchMessage({ research, onRefreshRun }: {
  research: PlacedonResearch;
  onRefreshRun?: (runId: string) => Promise<void>;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const envelope = research.envelope;
  const status = (envelope?.status ?? research.status).toUpperCase();
  const blocks = envelope?.text_blocks ?? [];
  const citations = envelope?.citations ?? [];
  const bodies = envelope?.bodies ?? [];
  const files = envelope?.files ?? [];
  const label = STATUS_LABELS[status] ?? "Research status";
  const detail = research.detail ?? defaultDetail(status);
  const hasAnswer = blocks.length > 0 && ["ANSWERED", "VERIFIED", "PARTIAL", "NEEDS_LAWYER"].includes(status);

  return (
    <section className="w-full rounded-2xl border border-gray-200 bg-white px-4 py-4 text-gray-900 shadow-sm" aria-label={label}>
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Scale className="h-4 w-4 text-gray-600" aria-hidden="true" />
        <span>{label}</span>
        {envelope?.as_of && <span className="font-normal text-gray-500">As of {envelope.as_of}</span>}
      </div>

      {hasAnswer ? (
        <div className="mt-3 space-y-3 text-sm leading-6">
          {blocks.map((block, index) => (
            <p key={`${block.citation_ids.join("-")}-${index}`}>{block.text}</p>
          ))}
        </div>
      ) : detail ? (
        <p className="mt-2 text-sm leading-6 text-gray-600">{detail}</p>
      ) : null}

      {research.run_id && onRefreshRun && ["QUEUED", "RUNNING", "SENDING", "OUTCOME_UNKNOWN"].includes(status) && (
        <button
          type="button"
          className="mt-3 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-60"
          disabled={refreshing}
          onClick={() => {
            setRefreshing(true);
            void onRefreshRun(research.run_id!).finally(() => setRefreshing(false));
          }}
        >
          {refreshing ? "Checking status…" : "Refresh research status"}
        </button>
      )}

      {hasAnswer && citations.length > 0 && (
        <details className="mt-3 border-t border-gray-100 pt-3 text-sm">
          <summary className="cursor-pointer font-medium text-gray-700">
            {citations.length === 1 ? "1 cited passage" : `${citations.length} cited passages`}
          </summary>
          <ol className="mt-3 space-y-3">
            {citations.map((citation) => (
              <li key={citation.id} className="rounded-xl bg-gray-50 p-3">
                <p className="font-medium">{citation.instrument}, {citation.provision}</p>
                <p className="mt-1 text-xs text-gray-500">{citation.source} · retrieved {citation.fetched_at}</p>
                <blockquote className="mt-2 border-l-2 border-gray-300 pl-3 text-gray-700">{citation.quote}</blockquote>
              </li>
            ))}
          </ol>
        </details>
      )}

      {bodies.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-medium text-gray-700">What was checked</summary>
          <ul className="mt-2 space-y-2">
            {bodies.map((body, index) => (
              <li key={`${body.name}-${index}`} className="text-gray-600">
                <span className="font-medium text-gray-800">{body.name} · {body.status}</span> — {body.note}
              </li>
            ))}
          </ul>
        </details>
      )}

      {files.some((file) => file.state !== "READ") && (
        <div className="mt-3 border-t border-gray-100 pt-3 text-sm text-amber-800">
          {files.filter((file) => file.state !== "READ").map((file, index) => (
            <p key={`${file.name}-${index}`}>{file.name}: {file.reason || file.state}</p>
          ))}
        </div>
      )}

      {hasAnswer && <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-500">Check the cited text before relying on this research.</p>}
    </section>
  );
}
