"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FileText, CheckCircle, Circle, AlertCircle } from "lucide-react";
import { checkCompliance, type ComplianceCheckResult, type ComplianceRow } from "@/app/lib/mikeApi";
import { cn } from "@/app/lib/utils";

type ItemStatus = "collected" | "missing" | "partial";

interface EvidenceItem {
    description: string;
    status: ItemStatus;
}

interface ObligationEvidence {
    obligationId: string;
    duty: string;
    provision: string;
    state: string;
    items: EvidenceItem[];
}

function deriveEvidence(rows: ComplianceRow[]): ObligationEvidence[] {
    return rows
        .filter((r) => r.state !== "DOES_NOT_APPLY")
        .map((r) => {
            const items: EvidenceItem[] = [];

            if (r.evidence.length > 0) {
                for (const e of r.evidence) {
                    items.push({ description: e, status: "collected" });
                }
            }

            if (r.missingFacts.length > 0) {
                for (const f of r.missingFacts) {
                    items.push({ description: f, status: "missing" });
                }
            }

            if (items.length === 0) {
                items.push({
                    description: r.basis || "Assessment basis recorded",
                    status: r.state === "APPLIES_SATISFIED" ? "collected" : "partial",
                });
            }

            return {
                obligationId: r.obligationId,
                duty: r.duty,
                provision: r.provision,
                state: r.state,
                items,
            };
        });
}

const STATUS_ICON = {
    collected: <CheckCircle className="h-4 w-4 text-green-500" />,
    missing: <AlertCircle className="h-4 w-4 text-amber-500" />,
    partial: <Circle className="h-4 w-4 text-gray-400" />,
};

function ObligationCard({ ob }: { ob: ObligationEvidence }) {
    const [expanded, setExpanded] = useState(false);
    const missingCount = ob.items.filter((i) => i.status === "missing").length;

    return (
        <div className="rounded-xl border border-gray-100 p-4">
            <button
                type="button"
                className="flex w-full items-start justify-between text-left"
                onClick={() => setExpanded(!expanded)}
            >
                <div className="flex items-start gap-2">
                    <FileText className="mt-0.5 h-4 w-4 text-gray-400" />
                    <div>
                        <div className="text-sm font-medium text-gray-800">{ob.duty}</div>
                        <div className="text-xs text-gray-500">{ob.provision}</div>
                    </div>
                </div>
                {missingCount > 0 && (
                    <span className="shrink-0 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                        {missingCount} missing
                    </span>
                )}
            </button>
            {expanded && (
                <div className="mt-3 space-y-1.5 border-t border-gray-100 pt-3">
                    {ob.items.map((item, i) => (
                        <div key={i} className="flex items-start gap-2 text-xs text-gray-600">
                            {STATUS_ICON[item.status]}
                            <span className={cn(item.status === "missing" && "font-medium text-amber-700")}>
                                {item.description}
                            </span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

export function EvidencePack() {
    const [evidence, setEvidence] = useState<ObligationEvidence[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        const raw = sessionStorage.getItem("compliance_profile");
        if (!raw) {
            setError("No company profile found. Run a compliance check first.");
            setLoading(false);
            return;
        }
        checkCompliance(JSON.parse(raw) as Record<string, unknown>)
            .then((r) => setEvidence(deriveEvidence(r.rows)))
            .catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed"))
            .finally(() => setLoading(false));
    }, []);

    if (loading) {
        return (
            <div className="mx-auto max-w-2xl animate-pulse space-y-3 p-6">
                <div className="h-8 w-56 rounded bg-gray-100" />
                {Array.from({ length: 5 }, (_, i) => (
                    <div key={i} className="h-14 rounded-xl bg-gray-50" />
                ))}
            </div>
        );
    }

    if (error) {
        return (
            <div className="mx-auto max-w-2xl p-6">
                <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
                <Link href="/compliance" className="mt-4 inline-block text-sm text-blue-600 hover:underline">
                    ← Back to intake
                </Link>
            </div>
        );
    }

    const totalMissing = evidence.reduce(
        (n, ob) => n + ob.items.filter((i) => i.status === "missing").length,
        0,
    );

    return (
        <div className="mx-auto max-w-2xl space-y-6 p-6">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="font-serif text-2xl text-gray-800">Evidence Pack</h1>
                    <p className="text-sm text-gray-500">
                        {evidence.length} obligations · {totalMissing} items still needed
                    </p>
                </div>
                <Link href="/compliance/matrix" className="text-sm text-blue-600 hover:underline">
                    View matrix →
                </Link>
            </div>

            <div className="space-y-2">
                {evidence.map((ob) => (
                    <ObligationCard key={ob.obligationId} ob={ob} />
                ))}
            </div>
        </div>
    );
}
