"use client";

import { useState } from "react";
import Link from "next/link";
import { Scale, Loader2, AlertTriangle } from "lucide-react";
import { askComplianceQuestion, type ComplianceAskResult } from "@/app/lib/mikeApi";
import { cn } from "@/app/lib/utils";

type ResearchResult = ComplianceAskResult;

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
    EVIDENCE_ONLY: { label: "Source evidence only", color: "text-blue-700 bg-blue-50" },
    SCENARIO_ANALYSIS: { label: "Scenario analysis · review required", color: "text-amber-700 bg-amber-50" },
    VERIFIED: { label: "Verified", color: "text-green-700 bg-green-50" },
    PARTIAL: { label: "Partial", color: "text-amber-700 bg-amber-50" },
    NEEDS_LAWYER: { label: "Lawyer review needed", color: "text-red-700 bg-red-50" },
    ABSTAINED: { label: "No supported answer", color: "text-gray-600 bg-gray-50" },
    BLOCKED: { label: "Research unavailable", color: "text-gray-600 bg-gray-50" },
    SOURCE_UNAVAILABLE: { label: "Source unavailable", color: "text-red-600 bg-red-50" },
    FAILED: { label: "Failed", color: "text-red-600 bg-red-50" },
};

const EXAMPLE_QUESTIONS = [
    "Does our company need a CSR committee?",
    "What are the board meeting requirements for a private company?",
    "Is our company classified as a small company under s.2(85)?",
    "What related-party transaction approvals do we need under s.188?",
];

function AnswerCard({ result }: { result: ResearchResult }) {
    const [citationsOpen, setCitationsOpen] = useState(false);
    const statusCfg = STATUS_LABELS[result.status] ?? { label: result.status, color: "text-gray-600 bg-gray-50" };

    return (
        <div className="rounded-xl border border-gray-100 p-5 space-y-4">
            <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-gray-400" />
                <span className={cn("rounded-md px-2 py-0.5 text-xs font-medium", statusCfg.color)}>
                    {statusCfg.label}
                </span>
            </div>

            {result.text_blocks.length > 0 && (
                <div className="prose prose-sm max-w-none text-gray-700">
                    {result.text_blocks.map((block, i) => (
                        <p key={i}>{block.text}</p>
                    ))}
                </div>
            )}

            {result.detail && (
                <p className="text-xs text-gray-500 italic">{result.detail}</p>
            )}

            {result.citations.length > 0 && (
                <div>
                    <button
                        type="button"
                        className="text-xs text-blue-600 hover:underline"
                        onClick={() => setCitationsOpen(!citationsOpen)}
                    >
                        {citationsOpen ? "Hide" : "Show"} {result.citations.length} citation{result.citations.length !== 1 ? "s" : ""}
                    </button>
                    {citationsOpen && (
                        <div className="mt-2 space-y-2">
                            {result.citations.map((c, i) => (
                                <div key={i} className="rounded-lg bg-gray-50 px-3 py-2 text-xs">
                                    <div className="font-medium text-gray-700">{c.provision}</div>
                                    <div className="text-gray-500 mt-0.5">{c.text}</div>
                                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-gray-500">
                                                <span>{c.publisher} · {c.sourceVersion}</span>
                                                {c.sourceUrl.startsWith("https://www.indiacode.nic.in/") && (
                                                    <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">
                                                        Open source document
                                                    </a>
                                                )}
                                            </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export function ComplianceAsk() {
    const [question, setQuestion] = useState("");
    const [result, setResult] = useState<ResearchResult | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    async function handleAsk(q: string) {
        const trimmed = q.trim();
        if (!trimmed) return;
        setQuestion(trimmed);
        setLoading(true);
        setError("");
        setResult(null);

        const profileRaw = sessionStorage.getItem("compliance_profile");
        const profile = profileRaw ? JSON.parse(profileRaw) as Record<string, unknown> : undefined;

        try {
            const res = await askComplianceQuestion(trimmed, profile);
            setResult(res);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : "Research request failed");
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="mx-auto max-w-2xl space-y-6 p-6">
            <div>
                <h1 className="font-serif text-2xl text-gray-800">Ask a Compliance Question</h1>
                <p className="mt-1 text-sm text-gray-500">
                    Ask about Companies Act 2013 obligations for your company profile.
                </p>
            </div>

            <div className="flex gap-2">
                <input
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="e.g. Does our company need an audit committee?"
                    className="flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-400 focus:outline-none"
                    onKeyDown={(e) => {
                        if (e.key === "Enter") handleAsk(question);
                    }}
                />
                <button
                    type="button"
                    disabled={loading || !question.trim()}
                    onClick={() => handleAsk(question)}
                    className="rounded-lg bg-gray-800 px-4 py-2 text-sm text-white hover:bg-gray-700 disabled:opacity-50"
                >
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Ask"}
                </button>
            </div>

            {!result && !loading && !error && (
                <div className="space-y-2">
                    <p className="text-xs text-gray-400 uppercase tracking-wide">Try asking</p>
                    <div className="flex flex-wrap gap-2">
                        {EXAMPLE_QUESTIONS.map((eq) => (
                            <button
                                key={eq}
                                type="button"
                                className="rounded-lg bg-gray-50 px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-100"
                                onClick={() => handleAsk(eq)}
                            >
                                {eq}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {loading && (
                <div className="flex items-center gap-2 text-sm text-gray-500">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Researching…
                </div>
            )}

            {error && (
                <div className="flex items-start gap-2 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {result && <AnswerCard result={result} />}

            <Link href="/compliance/matrix" className="inline-block text-sm text-blue-600 hover:underline">
                ← Back to matrix
            </Link>
        </div>
    );
}
