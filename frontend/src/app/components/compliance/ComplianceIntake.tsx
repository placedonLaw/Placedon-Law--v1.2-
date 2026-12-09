"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FormTextInput, FieldLabel } from "@/app/components/ui/form-field";
import { cn } from "@/app/lib/utils";

type CompanyClass = "private" | "public" | "opc";

interface FigureInput {
    amount: string;
    financialYear: string;
}

const EMPTY_FIGURE: FigureInput = { amount: "", financialYear: "" };

const CLASS_OPTIONS: { value: CompanyClass; label: string }[] = [
    { value: "private", label: "Private" },
    { value: "public", label: "Public" },
    { value: "opc", label: "One Person Company" },
];

function parseFigure(f: FigureInput) {
    if (!f.amount || !f.financialYear) return null;
    const n = Number(f.amount);
    if (!Number.isFinite(n) || n < 0) return null;
    return { amount: Math.round(n), financialYear: f.financialYear };
}

export function ComplianceIntake() {
    const router = useRouter();
    const [companyClass, setCompanyClass] = useState<CompanyClass>("private");
    const [incorporationDate, setIncorporationDate] = useState("");
    const [asOf, setAsOf] = useState(new Date().toISOString().slice(0, 10));
    const [cin, setCin] = useState("");

    const [isListed, setIsListed] = useState<boolean | null>(null);

    const [paidUpCapital, setPaidUpCapital] = useState<FigureInput>({ ...EMPTY_FIGURE });
    const [turnover, setTurnover] = useState<FigureInput>({ ...EMPTY_FIGURE });
    const [netWorth, setNetWorth] = useState<FigureInput>({ ...EMPTY_FIGURE });
    const [netProfit, setNetProfit] = useState<FigureInput>({ ...EMPTY_FIGURE });
    const [borrowings, setBorrowings] = useState<FigureInput>({ ...EMPTY_FIGURE });
    const [freeReserves, setFreeReserves] = useState<FigureInput>({ ...EMPTY_FIGURE });
    const [securitiesPremium, setSecuritiesPremium] = useState<FigureInput>({ ...EMPTY_FIGURE });

    const [memberCount, setMemberCount] = useState("");
    const [directorCount, setDirectorCount] = useState("");

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState("");

    function handleSubmit(e: FormEvent) {
        e.preventDefault();
        if (!incorporationDate || !asOf) {
            setError("Incorporation date and as-of date are required.");
            return;
        }

        const profile: Record<string, unknown> = {
            companyClass,
            incorporationDate,
            asOf,
        };
        if (cin) profile.cin = cin;
        if (isListed !== null) profile.isListed = isListed;

        const figs: [string, FigureInput][] = [
            ["paidUpCapital", paidUpCapital],
            ["turnover", turnover],
            ["netWorth", netWorth],
            ["netProfit", netProfit],
            ["borrowings", borrowings],
            ["freeReserves", freeReserves],
            ["securitiesPremium", securitiesPremium],
        ];
        for (const [k, v] of figs) {
            const p = parseFigure(v);
            if (p) profile[k] = p;
        }
        if (memberCount) profile.memberCount = Number(memberCount);
        if (directorCount) profile.directorCount = Number(directorCount);

        // Store in sessionStorage for the matrix page to pick up
        sessionStorage.setItem("compliance_profile", JSON.stringify(profile));
        setSubmitting(true);
        router.push("/compliance/matrix");
    }

    return (
        <form onSubmit={handleSubmit} className="mx-auto max-w-2xl space-y-6 p-6">
            <h1 className="font-serif text-2xl text-gray-800">Company Profile</h1>
            <p className="text-sm text-gray-500">
                Enter company details to check Companies Act 2013 obligations.
            </p>

            {error && (
                <div className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>
            )}

            {/* Company class */}
            <div>
                <FieldLabel>Company class</FieldLabel>
                <div className="flex gap-2">
                    {CLASS_OPTIONS.map((o) => (
                        <button
                            key={o.value}
                            type="button"
                            onClick={() => setCompanyClass(o.value)}
                            className={cn(
                                "rounded-lg border px-3 py-1.5 text-sm transition-colors",
                                companyClass === o.value
                                    ? "border-blue-500 bg-blue-50 text-blue-700"
                                    : "border-gray-200 text-gray-600 hover:border-gray-300",
                            )}
                        >
                            {o.label}
                        </button>
                    ))}
                </div>
            </div>

            {/* Dates */}
            <div className="grid grid-cols-2 gap-4">
                <div>
                    <FieldLabel>Incorporation date</FieldLabel>
                    <FormTextInput
                        type="date"
                        value={incorporationDate}
                        onChange={(e) => setIncorporationDate(e.target.value)}
                        required
                    />
                </div>
                <div>
                    <FieldLabel>As of date</FieldLabel>
                    <FormTextInput
                        type="date"
                        value={asOf}
                        onChange={(e) => setAsOf(e.target.value)}
                        required
                    />
                </div>
            </div>

            {/* CIN */}
            <div>
                <FieldLabel>CIN (optional)</FieldLabel>
                <FormTextInput
                    value={cin}
                    onChange={(e) => setCin(e.target.value)}
                    placeholder="e.g. U72200KA2020PTC123456"
                />
            </div>

            {/* Listed */}
            <div>
                <FieldLabel>Listed on stock exchange?</FieldLabel>
                <div className="flex gap-2">
                    {[
                        { v: true, l: "Yes" },
                        { v: false, l: "No" },
                        { v: null, l: "Unknown" },
                    ].map((o) => (
                        <button
                            key={String(o.v)}
                            type="button"
                            onClick={() => setIsListed(o.v)}
                            className={cn(
                                "rounded-lg border px-3 py-1.5 text-sm transition-colors",
                                isListed === o.v
                                    ? "border-blue-500 bg-blue-50 text-blue-700"
                                    : "border-gray-200 text-gray-600 hover:border-gray-300",
                            )}
                        >
                            {o.l}
                        </button>
                    ))}
                </div>
            </div>

            {/* Figures */}
            <h2 className="pt-2 font-serif text-lg text-gray-700">Financial figures (whole rupees)</h2>
            {(
                [
                    ["Paid-up capital", paidUpCapital, setPaidUpCapital],
                    ["Turnover", turnover, setTurnover],
                    ["Net worth", netWorth, setNetWorth],
                    ["Net profit", netProfit, setNetProfit],
                    ["Borrowings", borrowings, setBorrowings],
                    ["Free reserves", freeReserves, setFreeReserves],
                    ["Securities premium", securitiesPremium, setSecuritiesPremium],
                ] as [string, FigureInput, (v: FigureInput) => void][]
            ).map(([label, val, set]) => (
                <div key={label} className="grid grid-cols-[1fr_140px] gap-2">
                    <div>
                        <FieldLabel>{label} (₹)</FieldLabel>
                        <FormTextInput
                            type="number"
                            min="0"
                            step="1"
                            value={val.amount}
                            onChange={(e) => set({ ...val, amount: e.target.value })}
                            placeholder="Whole rupees"
                        />
                    </div>
                    <div>
                        <FieldLabel>FY</FieldLabel>
                        <FormTextInput
                            value={val.financialYear}
                            onChange={(e) => set({ ...val, financialYear: e.target.value })}
                            placeholder="2024-25"
                        />
                    </div>
                </div>
            ))}

            {/* Counts */}
            <div className="grid grid-cols-2 gap-4">
                <div>
                    <FieldLabel>Member count</FieldLabel>
                    <FormTextInput
                        type="number"
                        min="0"
                        value={memberCount}
                        onChange={(e) => setMemberCount(e.target.value)}
                    />
                </div>
                <div>
                    <FieldLabel>Director count</FieldLabel>
                    <FormTextInput
                        type="number"
                        min="0"
                        value={directorCount}
                        onChange={(e) => setDirectorCount(e.target.value)}
                    />
                </div>
            </div>

            <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
                {submitting ? "Checking…" : "Check compliance"}
            </button>
        </form>
    );
}
