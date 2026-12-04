"use client";

import { useRef, useState } from "react";
import {
    ClipboardCheck,
    Cloud,
    FilePlus2,
    Globe2,
    Info,
    Upload,
    Waypoints,
} from "lucide-react";
import {
    Dropdown,
    DropdownCheckboxItem,
    DropdownContent,
    DropdownItem,
    DropdownLabel,
    DropdownSeparator,
    DropdownTrigger,
} from "@mike/ui";
import type { PlacedonSource } from "@/app/lib/legalResearch";
import { LegalSourceIcon } from "@/app/components/shared/LegalSourceIcon";
import { Modal } from "@/app/components/modals/Modal";

interface Props {
    title?: string;
    locked?: boolean;
    disabled?: boolean;
    onStartNewChat?: () => void;
    onBrowseAll: () => void;
    onLocalFiles: () => void;
    /** Adds the workflow and playbook pickers to the menu. */
    onWorkflows?: () => void;
    onPlaybooks?: () => void;
    placedonSources?: PlacedonSource[];
    placedonSourcesState?: "loading" | "loaded" | "error";
    selectedPlacedonSources?: string[];
    onSelectedPlacedonSourcesChange?: (sourceIds: string[]) => void;
    onRetryPlacedonSources?: () => void;
    allowPublicWeb?: boolean;
    onAllowPublicWebChange?: (allowed: boolean) => void;
}

/** The composer's attachment menu: documents, sources, workflows, and playbooks. */
export function AddDocButton({
    title = "Add to message",
    locked = false,
    disabled = false,
    onStartNewChat,
    onBrowseAll,
    onLocalFiles,
    onWorkflows,
    onPlaybooks,
    placedonSources = [],
    placedonSourcesState = "loaded",
    selectedPlacedonSources = [],
    onSelectedPlacedonSourcesChange,
    onRetryPlacedonSources,
    allowPublicWeb = false,
    onAllowPublicWebChange,
}: Props) {
    const openingDialog = useRef(false);
    const [sourceDetails, setSourceDetails] = useState<PlacedonSource | null>(null);
    const publicSourceReady = placedonSources.some(
        (source) => source.tier === "PUBLIC" && source.switchable,
    );
    const connectedSources = placedonSources.filter((source) => source.switchable);
    const unavailableSources = placedonSources.filter((source) => !source.switchable);
    return (
        <>
        <Dropdown>
            <DropdownTrigger asChild>
                <button
                    type="button"
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-full px-3 text-xs font-medium text-gray-700 transition-colors hover:text-gray-950 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                    title={title}
                    aria-label={selectedPlacedonSources.length > 0
                        ? `${title}, ${selectedPlacedonSources.length} research source${selectedPlacedonSources.length === 1 ? "" : "s"} selected`
                        : title}
                    disabled={disabled}
                >
                    <FilePlus2 aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
                    <span>Files &amp; sources</span>
                    {selectedPlacedonSources.length > 0 && (
                        <span className="text-[10px] text-gray-500" aria-hidden="true">{selectedPlacedonSources.length}</span>
                    )}
                </button>
            </DropdownTrigger>
            <DropdownContent
                side="bottom"
                align="start"
                sideOffset={8}
                collisionPadding={12}
                className="w-80 max-w-[calc(100vw-2rem)]"
                onCloseAutoFocus={(event) => {
                    // Let the newly opened picker own focus instead of returning
                    // it to the composer trigger as the menu unmounts.
                    if (openingDialog.current) event.preventDefault();
                    openingDialog.current = false;
                }}
            >
                {locked ? (
                    <DropdownItem disabled={!onStartNewChat} onSelect={onStartNewChat}>
                            <FilePlus2 aria-hidden="true" className="h-4 w-4 shrink-0 text-gray-500" />
                        Start a new chat to add files
                    </DropdownItem>
                ) : (
                    <>
                        <DropdownItem onSelect={onLocalFiles}>
                            <Upload aria-hidden="true" className="h-4 w-4 shrink-0 text-gray-500" />
                            Upload Documents
                        </DropdownItem>
                        <DropdownItem onSelect={() => {
                            openingDialog.current = true;
                            onBrowseAll();
                        }}>
                            <Cloud aria-hidden="true" className="h-4 w-4 shrink-0 text-gray-500" />
                            Saved Documents
                        </DropdownItem>
                        <DropdownSeparator />
                        <DropdownLabel className="px-3 pt-1 text-[11px] font-semibold normal-case tracking-normal text-gray-700">
                            Sources for research
                        </DropdownLabel>
                        {placedonSourcesState === "loading" && placedonSources.length === 0 ? (
                            <p role="status" className="px-3 py-1.5 text-xs text-gray-500">Loading source status…</p>
                        ) : placedonSourcesState === "error" && placedonSources.length === 0 ? (
                            <>
                                <p role="status" className="px-3 py-1.5 text-xs text-gray-600">Couldn’t load source status.</p>
                                {onRetryPlacedonSources && (
                                    <DropdownItem onSelect={onRetryPlacedonSources} className="mt-1 -mx-2 font-medium text-blue-700">
                                        Try again
                                    </DropdownItem>
                                )}
                            </>
                        ) : placedonSources.length === 0 ? (
                            <p role="status" className="px-3 py-1.5 text-xs text-gray-500">No sources are configured yet.</p>
                        ) : (
                            <>
                                {connectedSources.length > 0 && (
                                    <DropdownLabel className="px-3 pt-1 text-[10px] font-semibold normal-case tracking-normal text-gray-500">
                                        Available sources
                                    </DropdownLabel>
                                )}
                                {connectedSources.map((source) => {
                                    const selected = selectedPlacedonSources.includes(source.id);
                                    const needsConsent = source.tier === "PUBLIC" && source.switchable && !allowPublicWeb;
                                    return (
                                        <DropdownCheckboxItem
                                            key={source.id}
                                            checked={selected}
                                            disabled={needsConsent}
                                            onCheckedChange={(checked) => {
                                                const next = checked
                                                    ? [...selectedPlacedonSources, source.id]
                                                    : selectedPlacedonSources.filter((id) => id !== source.id);
                                                onSelectedPlacedonSourcesChange?.(next);
                                            }}
                                            aria-label={`Use ${source.label} in deep research`}
                                            className="items-start whitespace-normal py-2"
                                        >
                                            {source.icon === "web" ? <Globe2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" /> : <LegalSourceIcon kind={source.icon} className="mt-0.5 h-4 w-4 shrink-0" />}
                                            <span className="min-w-0 flex-1 whitespace-normal [overflow-wrap:anywhere]">
                                                <span className="block text-xs font-medium leading-5">{source.label}</span>
                                                {source.summary && <span className="block text-[10px] font-normal leading-4 text-gray-500">{source.summary}</span>}
                                                {needsConsent && <span className="block text-[10px] font-normal leading-4 text-gray-500">Consent required for this question</span>}
                                            </span>
                                        </DropdownCheckboxItem>
                                    );
                                })}
                                {unavailableSources.length > 0 && (
                                    <>
                                        {connectedSources.length > 0 && <DropdownSeparator />}
                                        <DropdownLabel className="px-3 pt-1 text-[10px] font-semibold normal-case tracking-normal text-gray-500">
                                            Not connected
                                        </DropdownLabel>
                                        {unavailableSources.map((source) => (
                                            <DropdownItem
                                                key={source.id}
                                                onSelect={() => {
                                                    openingDialog.current = true;
                                                    setSourceDetails(source);
                                                }}
                                                aria-label={`View details for ${source.label}, ${source.status}`}
                                                className="items-start whitespace-normal py-2"
                                            >
                                                {source.icon === "web" ? <Globe2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" /> : <LegalSourceIcon kind={source.icon} className="mt-0.5 h-4 w-4 shrink-0 opacity-60" />}
                                                <span className="min-w-0 flex-1 whitespace-normal [overflow-wrap:anywhere]">
                                                    <span className="block text-xs font-medium leading-5">{source.label}</span>
                                                    <span className="block text-[10px] font-normal leading-4 text-gray-500">{source.status}</span>
                                                </span>
                                                <Info aria-hidden="true" className="mt-1 h-3.5 w-3.5 shrink-0 text-gray-500" />
                                            </DropdownItem>
                                        ))}
                                    </>
                                )}
                                {connectedSources.length === 0 && unavailableSources.length > 0 && (
                                    <p role="status" className="mx-2 mb-1 rounded-lg bg-amber-50 px-2.5 py-2 text-xs leading-5 text-amber-900">
                                        No legal source is connected yet. These sources stay unavailable until access and usage rights are confirmed.
                                    </p>
                                )}
                                {publicSourceReady && (
                                    <DropdownCheckboxItem
                                        checked={allowPublicWeb}
                                        onCheckedChange={(allowed) => {
                                            onAllowPublicWebChange?.(allowed);
                                            if (!allowed) {
                                                onSelectedPlacedonSourcesChange?.(selectedPlacedonSources.filter((id) =>
                                                    placedonSources.some((source) => source.id === id && source.tier !== "PUBLIC"),
                                                ));
                                            }
                                        }}
                                        aria-label="Allow public web search for this question"
                                        className="items-start whitespace-normal text-[11px] leading-4"
                                    >
                                        <Globe2 aria-hidden="true" className="mt-0.5 h-4 w-4 text-gray-500" />
                                        <span>
                                            <span className="block">Send this question to public web search</span>
                                            <span className="mt-0.5 block text-[10px] font-normal leading-4 text-gray-600">
                                                Only the question is sent to Tavily. Do not include confidential client details. Results are research leads, not legal authority.
                                            </span>
                                        </span>
                                    </DropdownCheckboxItem>
                                )}
                            </>
                        )}
                        {(onWorkflows || onPlaybooks) && <DropdownSeparator />}
                    </>
                )}
                {!locked && onWorkflows && (
                    <DropdownItem onSelect={() => {
                        openingDialog.current = true;
                        onWorkflows();
                    }}>
                        <Waypoints aria-hidden="true" className="h-4 w-4 shrink-0 text-gray-500" />
                        Workflows
                    </DropdownItem>
                )}
                {!locked && onPlaybooks && (
                    <DropdownItem onSelect={() => {
                        openingDialog.current = true;
                        onPlaybooks();
                    }}>
                        <ClipboardCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-gray-500" />
                        Playbooks
                    </DropdownItem>
                )}
            </DropdownContent>
        </Dropdown>
        <Modal
            open={sourceDetails !== null}
            onClose={() => setSourceDetails(null)}
            breadcrumbs={sourceDetails ? ["Sources", sourceDetails.label] : ["Sources"]}
            size="sm"
            cancelAction={false}
        >
            {sourceDetails && (
                <div className="space-y-4 p-4 text-sm">
                    <div>
                        <p className="font-medium text-gray-900">{sourceDetails.label}</p>
                        <p className="mt-1 text-gray-600">{sourceDetails.summary ?? "Indian legal research source."}</p>
                    </div>
                    <div className="rounded-xl bg-gray-50 p-3">
                        <p className="text-xs font-semibold text-gray-700">Connection status</p>
                        <p className="mt-1 text-sm text-gray-700">{sourceDetails.status}</p>
                        <p className="mt-2 text-xs leading-5 text-gray-600">
                            {sourceDetails.switchable
                                ? "This source can be selected for this question. The result will show the material actually retrieved."
                                : "This source is not queried and cannot be selected until an authorized connector and its permitted uses are configured."}
                        </p>
                    </div>
                    {!sourceDetails.switchable && (
                        <>
                            <p className="text-xs leading-5 text-gray-600">No search is sent to this source. A workspace administrator must confirm access, display and processing rights, and regional handling before enabling it.</p>
                            {sourceDetails.officialPortalUrl && (
                                <div className="rounded-xl border border-gray-200 p-3">
                                    <a
                                        href={sourceDetails.officialPortalUrl}
                                        target="_blank"
                                        rel="noreferrer noopener"
                                        className="font-medium text-blue-700 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                                    >
                                        Open official search portal
                                    </a>
                                    <p className="mt-1 text-xs leading-5 text-gray-600">This opens the court portal separately. Results are not added to this Placedon conversation.</p>
                                </div>
                            )}
                        </>
                    )}
                </div>
            )}
        </Modal>
        </>
    );
}
