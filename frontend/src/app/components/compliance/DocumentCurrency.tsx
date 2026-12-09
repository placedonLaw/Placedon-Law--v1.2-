"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Clock, CheckCircle, AlertTriangle, HelpCircle } from "lucide-react";
import { listObligations, type ObligationInfo } from "@/app/lib/mikeApi";
import { cn } from "@/app/lib/utils";

type CurrencyStatus = "current" | "stale" | "unknown";

interface InstrumentCurrency {
    provision: string;
    gazetteRef: string | null;
    status: CurrencyStatus;
    note: string;
}

function deriveInstruments(obligations: ObligationInfo[]): InstrumentCurrency[] {
    const seen = new Set<string>();
    const instruments: InstrumentCurrency[] = [];

    for (const ob of obligations) {
        if (seen.has(ob.provision)) continue;
        seen.add(ob.provision);

        const hasGazette = ob.provision.includes("Rule") || ob.provision.includes("G.S.R.");
        instruments.push({
            provision: ob.provision,
            gazetteRef: hasGazette ? "Delegated legislation — gazette ref needed" : null,
            status: hasGazette ? "unknown" : "current",
            note: hasGazette
                ? "This obligation relies on delegated legislation whose currency has not been verified against the Gazette of India."
                : "Primary legislation (Companies Act 2013). Currency tracked via India Code.",
        });
    }

    return instruments;
}

const STATUS_CONFIG = {
    current: { icon: CheckCircle, color: "text-green-600", bg: "bg-green-50", label: "Current" },
    stale: { icon: AlertTriangle, color: "text-amber-600", bg: "bg-amber-50", label: "Possibly stale" },
    unknown: { icon: HelpCircle, color: "text-gray-500", bg: "bg-gray-50", label: "Not verified" },
} as const;

function InstrumentRow({ item }: { item: InstrumentCurrency }) {
    const [expanded, setExpanded] = useState(false);
    const cfg = STATUS_CONFIG[item.status];
    const Icon = cfg.icon;

    return (
        <div className="rounded-xl border border-gray-100 p-4">
            <button
                type="button"
                className="flex w-full items-start justify-between text-left"
                onClick={() => setExpanded(!expanded)}
            >
                <div className="flex items-start gap-2">
                    <Icon className={cn("mt-0.5 h-4 w-4", cfg.color)} />
                    <div>
                        <div className="text-sm font-medium text-gray-800">{item.provision}</div>
                        {item.gazetteRef && (
                            <div className="text-xs text-gray-500">{item.gazetteRef}</div>
                        )}
                    </div>
                </div>
                <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-medium", cfg.bg, cfg.color)}>
                    {cfg.label}
                </span>
            </button>
            {expanded && (
                <div className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-600">
                    {item.note}
                </div>
            )}
        </div>
    );
}

export function DocumentCurrency() {
    const [instruments, setInstruments] = useState<InstrumentCurrency[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        listObligations()
            .then((obs) => setInstruments(deriveInstruments(obs)))
            .catch((e: unknown) => setError(e instanceof Error ? e.message : "Failed"))
            .finally(() => setLoading(false));
    }, []);

    if (loading) {
        return (
            <div className="mx-auto max-w-2xl animate-pulse space-y-3 p-6">
                <div className="h-8 w-56 rounded bg-gray-100" />
                {Array.from({ length: 4 }, (_, i) => (
                    <div key={i} className="h-14 rounded-xl bg-gray-50" />
                ))}
            </div>
        );
    }

    if (error) {
        return (
            <div className="mx-auto max-w-2xl p-6">
                <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
            </div>
        );
    }

    const unverified = instruments.filter((i) => i.status === "unknown").length;

    return (
        <div className="mx-auto max-w-2xl space-y-6 p-6">
            <div>
                <h1 className="font-serif text-2xl text-gray-800">Document Currency</h1>
                <div className="mt-1 flex items-center gap-2 text-sm text-gray-500">
                    <Clock className="h-4 w-4" />
                    <span>{instruments.length} instruments · {unverified} not yet verified</span>
                </div>
            </div>

            {unverified > 0 && (
                <div className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
                    {unverified} instrument{unverified > 1 ? "s" : ""} rely on delegated legislation whose
                    gazette notification has not been acquired and verified. Compliance decisions for
                    these obligations carry UNKNOWN status until the source instrument is confirmed current.
                </div>
            )}

            <div className="space-y-2">
                {instruments.map((item) => (
                    <InstrumentRow key={item.provision} item={item} />
                ))}
            </div>

            <Link href="/compliance/matrix" className="inline-block text-sm text-blue-600 hover:underline">
                ← Back to matrix
            </Link>
        </div>
    );
}
