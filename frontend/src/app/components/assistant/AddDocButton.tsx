"use client";

import { useRef } from "react";
import {
    ClipboardCheck,
    Cloud,
    PlusIcon,
    Upload,
    Waypoints,
} from "lucide-react";
import {
    Dropdown,
    DropdownContent,
    DropdownItem,
    DropdownSeparator,
    DropdownTrigger,
} from "@mike/ui";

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
}

/** The composer's + menu: documents, then workflows and playbooks. */
export function AddDocButton({
    title = "Add to message",
    locked = false,
    disabled = false,
    onStartNewChat,
    onBrowseAll,
    onLocalFiles,
    onWorkflows,
    onPlaybooks,
}: Props) {
    const openingDialog = useRef(false);
    return (
        <Dropdown>
            <DropdownTrigger asChild>
                <button
                    type="button"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                    title={title}
                    aria-label={title}
                    disabled={disabled}
                >
                    <PlusIcon aria-hidden="true" className="h-4 w-4 shrink-0" />
                </button>
            </DropdownTrigger>
            <DropdownContent
                side="top"
                align="start"
                sideOffset={8}
                collisionPadding={12}
                className="min-w-36"
                onCloseAutoFocus={(event) => {
                    // Let the newly opened picker own focus instead of returning
                    // it to the composer trigger as the menu unmounts.
                    if (openingDialog.current) event.preventDefault();
                    openingDialog.current = false;
                }}
            >
                {locked ? (
                    <DropdownItem disabled={!onStartNewChat} onSelect={onStartNewChat}>
                        <PlusIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-gray-500" />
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
    );
}
