"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { checkCompliance, type ComplianceCheckResult, type ComplianceRow } from "@/app/lib/mikeApi";
import { cn } from "@/app/lib/utils";

const STATE_LABELS: Record<string, string> = {
    APPLIES_SATISFIED: "Satisfied",
    APPLIES_NOT_SATISFIED: "Not satisfied",
    APPLIES_UNDETERMINED: "Undetermined",
    DOES_NOT_APPLY: "Does not apply",
    CANNOT_DETERMINE: "Cannot determine",
    IN_PROGRESS: "In progress",
};

const STATE_COLORS: Record<string, string> = {
    APPLIES_SATISFIED: "bg-green-50 text-green-700",
    APPLIES_NOT_SATISFIED: "bg-red-50 text-red-700",
    APPLIES_UNDETERMINED: "bg-amber-50 text-amber-700",
    DOES_NOT_APPLY: "bg-gray-50 text-gray-500",
    CANNOT_DETERMINE: "bg-orange-50 text-orange-700",
    IN_PROGRESS: "bg-blue-50 text-blue-700",
};

function StatCard({ label, count, color }: { label: string; count: number; color: string }) {
    return (
        <div className={cn("rounded-xl px-4 py-3", color)}>
            <div className="text-2xl font-semibold">{count}</div>
            <div className="text-xs opacity-80">{label}</div>
        </div>
    );
}

function RowCard({ row }: { row: ComplianceRow }) {
    const [expanded, setExpanded] = useState(false);
    return (
        <div
            className={cn(
                "rounded-xl border border-gray-100 p-4 transition-colors",
                row.needsAttention && "border-l-4 border-l-amber-400",
            )}
        >
            <button
                type="button"
                className="flex w-full items-start justify-between text-left"
                onClick={() => setExpanded(!expanded)}
            >
                <div>
                    <div className="text-sm font-medium text-gray-800">{row.duty}</div>
                    <div className="text-xs text-gray-500">{row.provision}</div>
                </div>
                <span
                    className={cn(
                        "shrink-0 rounded-md px-2 py-0.5 text-xs font-medium",
                        STATE_COLORS[row.state] ?? "bg-gray-50 text-gray-500",
                    )}
                >
                    {STATE_LABELS[row.state] ?? row.state}
                </span>
            </button>
            {expanded && (
                <div className="mt-3 space-y-1 border-t border-gray-100 pt-3 text-xs text-gray-600">
                    <div><strong>Basis:</strong> {row.basis}</div>
                    {row.missingFacts.length > 0 && (
                        <div>
                            <strong>Missing facts:</strong> {row.missingFacts.join(", ")}
                        </div>
                    )}
                    {row.blockedBy && (
                        <div><strong>Blocked by:</strong> {row.blockedBy}</div>
                    )}
                    {row.evidence.length > 0 && (
                        <div><strong>Evidence:</strong> {row.evidence.join("; ")}</div>
                    )}
                    {row.period && (
                        <div><strong>Period:</strong> {row.period}</div>
                    )}
                </div>
            )}
        </div>
    );
}

type Filter = "all" | "attention" | "satisfied" | "not_satisfied" | "undetermined" | "does_not_apply";

export function ComplianceMatrix() {
    const [result, setResult] = useState<ComplianceCheckResult | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [filter, setFilter] = useState<Filter>("all");

    useEffect(() => {
        const raw = sessionStorage.getItem("compliance_profile");
        if (!raw) {
            setError("No company profile found. Please fill in the intake form first.");
            setLoading(false);
            return;
        }
        const profile = JSON.parse(raw) as Record<string, unknown>;
        checkCompliance(profile)
            .then(setResult)
            .catch((e: unknown) => {
                setError(e instanceof Error ? e.message : "Compliance check failed.");
            })
            .finally(() => setLoading(false));
    }, []);

    if (loading) {
        return (
            <div className="mx-auto max-w-3xl animate-pulse space-y-4 p-6">
                <div className="h-8 w-48 rounded bg-gray-100" />
                <div className="grid grid-cols-4 gap-3">
                    {Array.from({ length: 4 }, (_, i) => (
                        <div key={i} className="h-16 rounded-xl bg-gray-100" />
                    ))}
                </div>
                {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="h-16 rounded-xl bg-gray-50" />
                ))}
            </div>
        );
    }

    if (error) {
        return (
            <div className="mx-auto max-w-3xl p-6">
                <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
                <Link href="/compliance" className="mt-4 inline-block text-sm text-blue-600 hover:underline">
                    ← Back to intake form
                </Link>
            </div>
        );
    }

    if (!result) return null;

    const filtered = result.rows.filter((r) => {
        if (filter === "all") return true;
        if (filter === "attention") return r.needsAttention;
        if (filter === "satisfied") return r.state === "APPLIES_SATISFIED";
        if (filter === "not_satisfied") return r.state === "APPLIES_NOT_SATISFIED";
        if (filter === "undetermined") return r.state === "APPLIES_UNDETERMINED";
        if (filter === "does_not_apply") return r.state === "DOES_NOT_APPLY";
        return true;
    });

    const filters: { key: Filter; label: string; count: number }[] = [
        { key: "all", label: "All", count: result.totalObligations },
        { key: "attention", label: "Needs attention", count: result.needsAttention },
        { key: "satisfied", label: "Satisfied", count: result.satisfied },
        { key: "not_satisfied", label: "Not satisfied", count: result.notSatisfied },
        { key: "undetermined", label: "Undetermined", count: result.undetermined },
        { key: "does_not_apply", label: "N/A", count: result.doesNotApply },
    ];

    return (
        <div className="mx-auto max-w-3xl space-y-6 p-6">
            <div className="flex items-center justify-between">
                <h1 className="font-serif text-2xl text-gray-800">Compliance Matrix</h1>
                <Link href="/compliance" className="text-sm text-blue-600 hover:underline">
                    ← Edit profile
                </Link>
            </div>

            {/* Summary cards */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <StatCard label="Needs attention" count={result.needsAttention} color="bg-amber-50 text-amber-700" />
                <StatCard label="Satisfied" count={result.satisfied} color="bg-green-50 text-green-700" />
                <StatCard label="Not satisfied" count={result.notSatisfied} color="bg-red-50 text-red-700" />
                <StatCard label="Undetermined" count={result.undetermined} color="bg-gray-100 text-gray-600" />
            </div>

            {/* Filter tabs */}
            <div className="flex flex-wrap gap-1.5">
                {filters.map((f) => (
                    <button
                        key={f.key}
                        type="button"
                        onClick={() => setFilter(f.key)}
                        className={cn(
                            "rounded-lg px-2.5 py-1 text-xs transition-colors",
                            filter === f.key
                                ? "bg-gray-800 text-white"
                                : "bg-gray-100 text-gray-600 hover:bg-gray-200",
                        )}
                    >
                        {f.label} ({f.count})
                    </button>
                ))}
            </div>

            {/* Obligation rows */}
            <div className="space-y-2">
                {filtered.map((row) => (
                    <RowCard key={row.obligationId} row={row} />
                ))}
                {filtered.length === 0 && (
                    <div className="py-8 text-center text-sm text-gray-400">
                        No obligations match this filter.
                    </div>
                )}
            </div>
        </div>
    );
}
