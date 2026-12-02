"use client";

import {
    useState,
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    forwardRef,
    useImperativeHandle,
    useMemo,
    useId,
    type ForwardedRef,
} from "react";
import {
    ArrowRight,
    Globe2,
    Square,
    Waypoints,
    X,
} from "lucide-react";
import { AddDocButton } from "./AddDocButton";
import { PlaybookPickerModal } from "../playbooks/PlaybookPickerModal";
import {
    PlaybookPillUI,
    COMPOSER_SEND_BUTTON_CLASS,
    ExcerptModalUI,
    ExcerptPillUI,
} from "@mike/ui";
import { UploadOverlay } from "./UploadOverlay";
import { DocumentPill } from "../shared/DocumentPill";
import { AddDocumentsModal } from "../modals/AddDocumentsModal";
import { AssistantWorkflowModal } from "./AssistantWorkflowModal";
import { WORKFLOW_SLASH_MENU_ID, WorkflowSlashMenu } from "./WorkflowSlashMenu";
import {
    exactSlashWorkflow,
    matchingSlashWorkflows,
    slashCommandQuery,
    withoutSlashCommand,
    workflowSlashCommand,
} from "./workflowSlashCommands";
import { ApiKeyMissingPopup } from "../popups/ApiKeyMissingPopup";
import { ModelToggle, type ReasoningLevel } from "./ModelToggle";
import { NoModelsWarningPopup } from "../popups/NoModelsWarningPopup";
import { WarningPopup } from "../popups/WarningPopup";
import {
    useSelectedModel,
    useSelectedReasoning,
} from "@/app/hooks/useSelectedModel";
import { useUserProfile } from "@/app/contexts/UserProfileContext";
import { useModelApiKeys } from "@/app/hooks/useModelApiKeys";
import { useModelRouterSelections } from "@/app/hooks/useModelRouterSelections";
import {
    getModelProvider,
    isModelAvailable,
    type ModelProvider,
} from "@/app/lib/modelAvailability";
import type { Document, Message, Workflow } from "../shared/types";
import type { DirectoryTab } from "../shared/useDirectoryData";
import { cn } from "@/app/lib/utils";
import { LIQUID_GLASS_TRANSLUCENT_CLASS } from "@/app/components/ui/liquid-surface";
import {
    UploadBatchError,
    failedUploadMessage,
    listWorkflows,
    uploadProjectDocuments,
    uploadStandaloneDocuments,
    type UploadProgress,
} from "@/app/lib/mikeApi";
import { useWorkspaceIdentity } from "@/app/hooks/useWorkspaceIdentity";
import { useDocumentWorkspace } from "@/app/contexts/WorkspaceContext";
import {
    SUPPORTED_DOCUMENT_ACCEPT,
    formatUnsupportedDocumentWarning,
    partitionSupportedDocumentFiles,
} from "@/app/lib/documentUploadValidation";
import { userFacingApiError } from "@/app/lib/userFacingError";
import { serializeExcerpts, type MessageExcerpt, type NoModelsReason } from "@mike/client";
import { useConfiguredModels } from "@/app/hooks/useConfiguredModels";
import { Scale } from "lucide-react";
import type { PlacedonSource } from "@/app/lib/placedonConnection";
import { LegalSourceIcon } from "@/app/components/shared/LegalSourceIcon";

export interface ChatInputHandle {
    addDoc: (doc: Document) => void;
    addFiles: (files: File[]) => void;
    /** Quotes a passage of an assistant response above the next message. */
    addExcerpt: (excerpt: MessageExcerpt) => void;
    startWorkflow: (
        workflow: { id: string; title: string },
        prompt?: string,
    ) => void;
    startWorkflowDocumentSelection: (
        workflow: { id: string; title: string },
        prompt?: string,
        options?: { initialDocumentTab?: DirectoryTab },
    ) => void;
    /** Attaches a playbook to run on the documents, as the picker does. */
    attachPlaybook: (playbook: { id: string; title: string }) => void;
}

interface Props {
    onSubmit: (message: Message) => void;
    onPlacedonSubmit?: (message: Message) => void;
    assistantMode?: "mike" | "placedon";
    assistantModeReady?: boolean;
    researchModeLocked?: boolean;
    onAssistantModeChange?: (mode: "mike" | "placedon") => void;
    placedonSources?: PlacedonSource[];
    placedonSourcesState?: "loading" | "loaded" | "error";
    onRetryPlacedonSources?: () => void;
    selectedPlacedonSources?: string[];
    onSelectedPlacedonSourcesChange?: (sourceIds: string[]) => void;
    allowPublicWeb?: boolean;
    onAllowPublicWebChange?: (allowed: boolean) => void;
    onCancel: () => void;
    isLoading: boolean;
    /**
     * Whether the caller may write into this chat. False renders a read-only
     * composer — sending, attaching, and drop-uploads stay off, matching
     * what the server would refuse for a project viewer.
     *
     * `null` means the answer has not arrived. The composer is closed exactly
     * as for `false`, but the placeholder stays neutral: telling an owner
     * "Viewing only — sending needs edit access" for the length of a fetch,
     * on every cold load, is a wrong statement about their access, not a
     * loading state.
     */
    canSend?: boolean | null;
    /**
     * Whether this chat's history is still on its way. Kept apart from
     * `canSend` on purpose: both close the composer, but only one of them is
     * about permissions, and saying the wrong one is a lie to the reader.
     * While an answer is still streaming into the thread `isLoading` is set
     * too, and the composer says so.
     */
    chatLoading?: boolean;
    hideAddDocButton?: boolean;
    hideWorkflowButton?: boolean;
    projectName?: string;
    projectCmNumber?: string | null;
    projectId?: string;
    /** Whether window-level file drops should be captured by this composer. */
    enableGlobalFileDrop?: boolean;
    /** Whether dropped files should be added to the project or only attached. */
    dropUploadsToProject?: boolean;
    onDocumentsUploaded?: (documents: Document[]) => void;
    onDocumentClick?: (document: Document) => void;
    chatModel?: string | null;
    chatReasoningLevel?: ReasoningLevel | null;
    chatKey?: string | null;
}

/**
 * What the closed composer tells the reader.
 *
 * Order matters. A reader without edit access is told about the grant even
 * while the thread loads, because that is the reason that will still be true
 * afterwards. Otherwise a load in progress explains itself — and when a
 * response is running (a turn started before the reader left keeps
 * `isLoading` set when they come back) it says which one, instead of
 * inventing a permission problem.
 */
function placeholderFor({
    canSend,
    chatLoading,
    isLoading,
    mode,
}: {
    canSend: boolean | null;
    chatLoading: boolean;
    isLoading: boolean;
    mode?: "mike" | "placedon";
}): string {
    if (canSend === null) return "Loading…";
    if (!canSend) return "Viewing only — sending needs edit access";
    if (!chatLoading) return mode === "placedon" ? "Ask a legal question…" : "How can I help?";
    return isLoading ? "A response is still arriving…" : "Loading this chat…";
}

function ChatInputForChatImpl(
    {
        onSubmit,
        onPlacedonSubmit,
        assistantMode = "mike",
        assistantModeReady = true,
        researchModeLocked = false,
        onAssistantModeChange,
        placedonSources = [],
        placedonSourcesState = "loaded",
        onRetryPlacedonSources,
        selectedPlacedonSources = [],
        onSelectedPlacedonSourcesChange,
        allowPublicWeb = false,
        onAllowPublicWebChange,
        onCancel,
        isLoading,
        canSend = true,
        chatLoading = false,
        hideAddDocButton,
        hideWorkflowButton,
        projectName,
        projectCmNumber,
        projectId,
        enableGlobalFileDrop = true,
        dropUploadsToProject = true,
        onDocumentsUploaded,
        onDocumentClick,
        chatModel,
        chatReasoningLevel,
        chatKey,
    }: Props,
    ref: ForwardedRef<ChatInputHandle>,
) {
    // A document attached to a chat outside a project belongs to the
    // workspace it is uploaded in.
    const workspace = useDocumentWorkspace();
    // Sending needs both a grant and a loaded thread; the placeholder below
    // names whichever one is missing.
    const composerOpen = canSend === true && !chatLoading;
    const [value, setValue] = useState("");
    const [placedonSourcesOpen, setPlacedonSourcesOpen] = useState(false);
    const sourcePickerId = useId();
    const [attachedDocs, setAttachedDocs] = useState<Document[]>([]);
    const [excerpts, setExcerpts] = useState<MessageExcerpt[]>([]);
    const [openExcerpt, setOpenExcerpt] = useState<MessageExcerpt | null>(
        null,
    );
    const [selectedWorkflow, setSelectedWorkflow] = useState<{
        id: string;
        title: string;
    } | null>(null);
    const {
        profile,
        loading: profileLoading,
        apiKeysDegraded,
        persistChatModelSelection,
        persistChatReasoningSelection,
    } = useUserProfile();
    // Unknown key state → availability is UNKNOWN; undefined makes every key
    // gate (submit check + model toggle) fail open instead of treating "we
    // couldn't ask" as "no keys configured". In an organization workspace
    // these are the organization's keys, not the profile's.
    const apiKeys = useModelApiKeys();
    const configuredModels = useConfiguredModels();
    const configuredModelIds = useMemo(
        () => configuredModels.map((model) => model.id),
        [configuredModels],
    );
    // A degraded profile is the local fallback, whose router lists are empty
    // because the truth is UNKNOWN. Passing them on would let one dropped
    // /user/profile request rewrite the saved composer selection to the
    // default — permanently. null means "not loaded", which the hook leaves
    // the stored selection alone for.
    // In an organization workspace these are the lists that govern its keys.
    const savedRouterSelections = useModelRouterSelections();
    const [model, setModel] = useSelectedModel({
        selectionKey: chatKey,
        chatModel,
        lastSelectedModel: profile?.lastSelectedChatModel,
        routerSelections:
            savedRouterSelections && !apiKeysDegraded
                ? savedRouterSelections
                : null,
        apiKeys,
        configuredModelIds,
    });
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const controlsRef = useRef<HTMLDivElement>(null);
    const [compactControls, setCompactControls] = useState(false);
    const [docSelectorOpen, setDocSelectorOpen] = useState(false);
    const [docSelectorInitialTab, setDocSelectorInitialTab] =
        useState<DirectoryTab>("files");
    const [workflowModalOpen, setWorkflowModalOpen] = useState(false);
    // A playbook picked to run on the attached documents, like a workflow.
    const [selectedPlaybook, setSelectedPlaybook] = useState<{
        id: string;
        title: string;
    } | null>(null);
    const [playbookModalOpen, setPlaybookModalOpen] = useState(false);
    const [playbookModalInitialId, setPlaybookModalInitialId] = useState<
        string | undefined
    >(undefined);
    // Set when the modal is opened from a pill, so it lands on that workflow
    // instead of the picker's default listing.
    const [workflowModalInitialId, setWorkflowModalInitialId] = useState<
        string | undefined
    >(undefined);
    const [apiKeyModalProvider, setApiKeyModalProvider] =
        useState<ModelProvider | null>(null);
    const [noModelsWarning, setNoModelsWarning] =
        useState<NoModelsReason | null>(null);
    const [modelRequiredWarning, setModelRequiredWarning] = useState(false);
    const [reasoningLevel, setReasoningLevel] = useSelectedReasoning({
        selectionKey: chatKey,
        chatReasoningLevel,
        lastSelectedReasoningLevel: profile?.lastSelectedReasoningLevel,
    });
    const [isDraggingFiles, setIsDraggingFiles] = useState(false);
    const [uploadingFiles, setUploadingFiles] = useState<
        Array<{ clientId: string; filename: string }>
    >([]);
    const [uploadWarning, setUploadWarning] = useState<string | null>(null);
    const [droppedDocuments, setDroppedDocuments] = useState<Document[]>([]);
    const [slashWorkflows, setSlashWorkflows] = useState<Workflow[] | null>(
        null,
    );
    const [activeSlashIndex, setActiveSlashIndex] = useState(0);
    const [slashMenuDismissed, setSlashMenuDismissed] = useState(false);
    const dragDepthRef = useRef(0);
    const localFileInputRef = useRef<HTMLInputElement>(null);
    const settingsSaveRef = useRef<Promise<boolean>>(Promise.resolve(true));
    // `ChatInput` keys this component by chat. Mark this generation inactive
    // during the keyed unmount so upload callbacks from the previous thread
    // cannot mutate its replacement or call outward with stale documents.
    const uploadGenerationActiveRef = useRef(true);
    useLayoutEffect(() => {
        uploadGenerationActiveRef.current = true;
        return () => {
            uploadGenerationActiveRef.current = false;
        };
    }, []);

    const handleModelChange = useCallback(
        (nextModel: string) => {
            setModel(nextModel);
            // Keep rapid picker changes ordered so the final database value
            // always matches the final visible selection.
            settingsSaveRef.current = settingsSaveRef.current
                .catch(() => false)
                .then(() => persistChatModelSelection(nextModel, chatKey));
        },
        [chatKey, persistChatModelSelection, setModel],
    );

    const handleReasoningChange = useCallback(
        (nextLevel: ReasoningLevel) => {
            setReasoningLevel(nextLevel);
            settingsSaveRef.current = settingsSaveRef.current
                .catch(() => false)
                .then(() =>
                    persistChatReasoningSelection(nextLevel, chatKey),
                );
        }, [
            chatKey,
            persistChatReasoningSelection,
            setReasoningLevel,
        ],
    );

    const chatSettingsLoading =
        !!chatKey &&
        (chatModel === undefined || chatReasoningLevel === undefined);

    const slashQuery = slashCommandQuery(value);
    const matchingWorkflows = matchingSlashWorkflows(
        slashWorkflows ?? [],
        slashQuery,
    );
    const slashCommandsLoading = slashQuery !== null && slashWorkflows === null;
    const slashMenuOpen =
        !slashMenuDismissed &&
        !selectedWorkflow &&
        slashQuery !== null &&
        matchingWorkflows.length > 0;
    const resolvedSlashIndex = Math.min(
        activeSlashIndex,
        Math.max(0, matchingWorkflows.length - 1),
    );

    useEffect(() => {
        const el = controlsRef.current;
        if (!el) return;
        const update = () => setCompactControls(el.offsetWidth < 430);
        update();
        const observer = new ResizeObserver(update);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (!slashCommandsLoading) return;

        let cancelled = false;
        listWorkflows("assistant", workspace ?? "personal")
            .then((workflows) => {
                if (!cancelled) setSlashWorkflows(workflows);
            })
            .catch(() => {
                if (!cancelled) setSlashWorkflows([]);
            });

        return () => {
            cancelled = true;
        };
    }, [slashCommandsLoading, workspace]);

    const handleAddDocsFromSelector = useCallback(
        (selectedDocs: Document[]) => {
            setAttachedDocs((prev) => {
                const existing = new Set(prev.map((d) => d.id));
                return [
                    ...prev,
                    ...selectedDocs.filter((d) => !existing.has(d.id)),
                ];
            });
        },
        [],
    );

    const addAttachedDocuments = useCallback((documents: Document[]) => {
        setAttachedDocs((prev) => {
            const existing = new Set(prev.map((document) => document.id));
            return [
                ...prev,
                ...documents.filter((document) => !existing.has(document.id)),
            ];
        });
    }, []);

    const handleDroppedFiles = useCallback(
        async (files: File[]) => {
            if (!composerOpen) {
                if (canSend === false) {
                    setUploadWarning(
                        "Only someone with edit access can add documents.",
                    );
                }
                return;
            }
            const { supported, unsupported } =
                partitionSupportedDocumentFiles(files);
            setUploadWarning(formatUnsupportedDocumentWarning(unsupported));
            if (supported.length === 0) return;

            const uploadInputs = supported.map((file) => ({
                file,
                clientId: crypto.randomUUID(),
            }));
            // Batches can overlap (a second drop or pick while one is still
            // uploading), so each adds its own pills and clears only those.
            const batchIds = new Set(
                uploadInputs.map(({ clientId }) => clientId),
            );
            setUploadingFiles((current) => [
                ...current,
                ...uploadInputs.map(({ clientId, file }) => ({
                    clientId,
                    filename: file.name,
                })),
            ]);
            const addCompletedDocument = (document: Document) => {
                if (!uploadGenerationActiveRef.current) return;
                addAttachedDocuments([document]);
                setDroppedDocuments((prev) => {
                    const existing = new Set(
                        prev.map((document) => document.id),
                    );
                    return [
                        ...prev,
                        ...(existing.has(document.id) ? [] : [document]),
                    ];
                });
            };
            const handleProgress = (progress: UploadProgress<Document>) => {
                if (!uploadGenerationActiveRef.current) return;
                if (
                    progress.status === "completed" ||
                    progress.status === "error"
                ) {
                    setUploadingFiles((current) =>
                        current.filter(
                            (upload) => upload.clientId !== progress.clientId,
                        ),
                    );
                }
                if (progress.status === "completed" && progress.result) {
                    addCompletedDocument(progress.result);
                }
            };
            try {
                const uploadsToProject = dropUploadsToProject && !!projectId;
                const outcomes = uploadsToProject
                    ? await uploadProjectDocuments(projectId, uploadInputs, {
                          onProgress: handleProgress,
                      })
                    : await uploadStandaloneDocuments(
                          uploadInputs,
                          { onProgress: handleProgress },
                          workspace,
                      );
                if (!uploadGenerationActiveRef.current) return;
                const uploaded = outcomes.flatMap((outcome) =>
                    outcome.status === "completed" && outcome.result
                        ? [outcome.result]
                        : [],
                );
                uploaded.forEach(addCompletedDocument);
                if (uploadsToProject && uploaded.length > 0) {
                    onDocumentsUploaded?.(uploaded);
                }
                if (outcomes.some((outcome) => outcome.status === "error")) {
                    setUploadWarning(failedUploadMessage(outcomes));
                }
            } catch (error) {
                if (!uploadGenerationActiveRef.current) return;
                setUploadWarning(
                    error instanceof UploadBatchError
                        ? failedUploadMessage(error.outcomes)
                        : userFacingApiError(
                              error,
                              "Documents could not be uploaded. Please try again.",
                          ),
                );
            } finally {
                if (uploadGenerationActiveRef.current) {
                    setUploadingFiles((current) =>
                        current.filter((upload) => !batchIds.has(upload.clientId)),
                    );
                }
            }
        },
        [
            workspace,
            addAttachedDocuments,
            canSend,
            composerOpen,
            dropUploadsToProject,
            onDocumentsUploaded,
            projectId,
        ],
    );

    useImperativeHandle(ref, () => ({
        addDoc: (doc: Document) => {
            setAttachedDocs((prev) => {
                if (prev.some((d) => d.id === doc.id)) return prev;
                return [...prev, doc];
            });
        },
        addFiles: (files: File[]) => {
            void handleDroppedFiles(files);
        },
        addExcerpt: (excerpt: MessageExcerpt) => {
            if (!composerOpen) return;
            setExcerpts((prev) =>
                prev.some(
                    (e) => e.text === excerpt.text && e.note === excerpt.note,
                )
                    ? prev
                    : [...prev, excerpt],
            );
            requestAnimationFrame(() => textareaRef.current?.focus());
        },
        attachPlaybook: (playbook) => {
            setSelectedPlaybook(playbook);
            requestAnimationFrame(() => textareaRef.current?.focus());
        },
        startWorkflow: (workflow, prompt) => {
            setSelectedWorkflow(workflow);
            if (prompt !== undefined) setValue(prompt);
            requestAnimationFrame(() => textareaRef.current?.focus());
        },
        startWorkflowDocumentSelection: (workflow, prompt, options) => {
            setSelectedWorkflow(workflow);
            setDocSelectorInitialTab(options?.initialDocumentTab ?? "files");
            if (prompt !== undefined) {
                setValue(prompt);
                requestAnimationFrame(() => {
                    if (!textareaRef.current) return;
                    textareaRef.current.style.height = "auto";
                    textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
                });
            }
            setDocSelectorOpen(true);
        },
    }));

    useEffect(() => {
        if (!enableGlobalFileDrop || !composerOpen) return;
        const hasFiles = (dataTransfer: DataTransfer | null) =>
            !!dataTransfer && Array.from(dataTransfer.types).includes("Files");

        const handleDragEnter = (event: DragEvent) => {
            if (!hasFiles(event.dataTransfer)) return;
            event.preventDefault();
            dragDepthRef.current += 1;
            setIsDraggingFiles(true);
        };
        const handleDragOver = (event: DragEvent) => {
            if (!hasFiles(event.dataTransfer)) return;
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        };
        const handleDragLeave = (event: DragEvent) => {
            if (!hasFiles(event.dataTransfer)) return;
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) setIsDraggingFiles(false);
        };
        const handleDrop = (event: DragEvent) => {
            if (!hasFiles(event.dataTransfer)) return;
            event.preventDefault();
            event.stopPropagation();
            dragDepthRef.current = 0;
            setIsDraggingFiles(false);
            void handleDroppedFiles(
                Array.from(event.dataTransfer?.files ?? []),
            );
        };

        window.addEventListener("dragenter", handleDragEnter);
        window.addEventListener("dragover", handleDragOver);
        window.addEventListener("dragleave", handleDragLeave);
        window.addEventListener("drop", handleDrop);
        return () => {
            window.removeEventListener("dragenter", handleDragEnter);
            window.removeEventListener("dragover", handleDragOver);
            window.removeEventListener("dragleave", handleDragLeave);
            window.removeEventListener("drop", handleDrop);
        };
    }, [composerOpen, enableGlobalFileDrop, handleDroppedFiles]);

    const updateInput = (el: HTMLTextAreaElement) => {
        setValue(el.value);
        setActiveSlashIndex(0);
        setSlashMenuDismissed(false);
        el.style.height = "auto";
        el.style.height = `${el.scrollHeight}px`;
    };

    const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
        const el = event.currentTarget;
        if (!composerOpen || event.clipboardData.files.length > 0) return;
        // Preserve spacing when inserting into an existing sentence or code.
        const replacesMessage = !el.value.trim()
            || (el.selectionStart === 0 && el.selectionEnd === el.value.length);
        if (!replacesMessage) return;
        const pasted = event.clipboardData.getData("text/plain");
        const trimmed = pasted.trim();
        if (!pasted || pasted === trimmed) return;
        event.preventDefault();
        el.setRangeText(trimmed, 0, el.value.length, "end");
        updateInput(el);
    };

    const hasAnnotatedExcerpt = excerpts.some((excerpt) => excerpt.note);

    const submitMessage = (
        query: string,
        workflow: { id: string; title: string } | null,
    ) => {
        // An annotated excerpt already says what is being asked about it.
        if ((!query && !hasAnnotatedExcerpt) || isLoading || (assistantMode === "placedon" && !assistantModeReady)) return;
        if (assistantMode === "mike" && !model) {
            setModelRequiredWarning(true);
            return;
        }
        if (
            assistantMode === "mike" &&
            apiKeys &&
            !isModelAvailable(model, apiKeys, configuredModelIds)
        ) {
            setApiKeyModalProvider(getModelProvider(model));
            return;
        }
        setValue("");
        if (textareaRef.current) {
            textareaRef.current.style.height = "auto";
        }

        const files = attachedDocs.map((d) => ({
            filename: d.filename,
            document_id: d.id,
            ...(d.current_version_id
                ? { version_id: d.current_version_id }
                : {}),
            ...(d.active_version_number != null
                ? { version_number: d.active_version_number }
                : {}),
        }));
        setAttachedDocs([]);
        setSelectedWorkflow(null);
        setSelectedPlaybook(null);
        setExcerpts([]);

        const submittedMessage: Message = {
            role: "user",
            content: assistantMode === "mike" ? serializeExcerpts(excerpts, query) : query,
            files: files.length > 0 ? files : undefined,
            workflow: workflow ?? undefined,
            playbook: selectedPlaybook ?? undefined,
            ...(assistantMode === "mike" ? { model, reasoning: reasoningLevel } : {}),
        };
        if (assistantMode === "placedon") onPlacedonSubmit?.(submittedMessage);
        else onSubmit?.(submittedMessage);
    };

    const selectSlashWorkflow = (workflow: Workflow) => {
        if (!workflowSlashCommand(workflow)) return;
        setSelectedWorkflow({
            id: workflow.id,
            title: workflow.metadata.title,
        });
        setValue((current) => withoutSlashCommand(current));
        setSlashMenuDismissed(true);
        if (textareaRef.current) {
            textareaRef.current.style.height = "auto";
            textareaRef.current.focus();
        }
    };

    const handleSubmit = () => {
        const query = value.trim();
        if (!composerOpen || slashCommandsLoading) return;
        const slashWorkflow = slashQuery
            ? exactSlashWorkflow(slashWorkflows ?? [], slashQuery)
            : undefined;
        if (slashWorkflow) {
            selectSlashWorkflow(slashWorkflow);
            return;
        }
        submitMessage(query, selectedWorkflow);
    };

    const handleActionClick = () => {
        if (isLoading) {
            onCancel();
        } else {
            handleSubmit();
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (slashMenuOpen && matchingWorkflows.length > 0) {
            if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveSlashIndex(
                    (resolvedSlashIndex + 1) % matchingWorkflows.length,
                );
                return;
            }
            if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveSlashIndex(
                    (resolvedSlashIndex - 1 + matchingWorkflows.length) %
                        matchingWorkflows.length,
                );
                return;
            }
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                selectSlashWorkflow(matchingWorkflows[resolvedSlashIndex]);
                return;
            }
        }
        if (slashMenuOpen && e.key === "Escape") {
            e.preventDefault();
            setSlashMenuDismissed(true);
            return;
        }
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSubmit();
        }
    };

    const selectedSource = placedonSources.find((source) =>
        selectedPlacedonSources.includes(source.id),
    );

    return (
        <>
            <div className="relative w-full">
                {slashMenuOpen && (
                    <WorkflowSlashMenu
                        workflows={matchingWorkflows}
                        activeIndex={resolvedSlashIndex}
                        onSelect={selectSlashWorkflow}
                    />
                )}
                <div
                    className={cn(
                        "rounded-[21px]",
                        LIQUID_GLASS_TRANSLUCENT_CLASS,
                    )}
                >
                    {/* Attached chips */}
                    {(selectedWorkflow ||
                        selectedPlaybook ||
                        attachedDocs.length > 0 ||
                        uploadingFiles.length > 0 ||
                        excerpts.length > 0) && (
                        <div className="flex flex-wrap gap-1.5 px-2 pt-2">
                            {selectedWorkflow && (
                                <div className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full text-xs bg-blue-600 text-white border border-white/20 shadow">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setWorkflowModalInitialId(
                                                selectedWorkflow.id,
                                            );
                                            setWorkflowModalOpen(true);
                                        }}
                                        aria-label={`Open workflow ${selectedWorkflow.title}`}
                                        className="inline-flex min-w-0 items-center gap-1 rounded-full transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                                    >
                                        <Waypoints className="h-2.5 w-2.5 shrink-0" />
                                        <span className="max-w-[140px] truncate">
                                            {selectedWorkflow.title}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setSelectedWorkflow(null)
                                        }
                                        className="rounded-full p-0.5 ml-0.5 text-white/60 hover:text-white hover:bg-white/20 transition-colors"
                                    >
                                        <X className="h-2.5 w-2.5" />
                                    </button>
                                </div>
                            )}
                            {selectedPlaybook && (
                                <PlaybookPillUI
                                    title={selectedPlaybook.title}
                                    onOpen={() => {
                                        setPlaybookModalInitialId(
                                            selectedPlaybook.id,
                                        );
                                        setPlaybookModalOpen(true);
                                    }}
                                    onRemove={() => setSelectedPlaybook(null)}
                                />
                            )}
                            {attachedDocs.map((doc) => (
                                <DocumentPill
                                    key={doc.id}
                                    filename={doc.filename}
                                    fileType={doc.file_type}
                                    onOpen={
                                        onDocumentClick
                                            ? () => onDocumentClick(doc)
                                            : undefined
                                    }
                                    onRemove={() =>
                                        setAttachedDocs((prev) =>
                                            prev.filter((d) => d.id !== doc.id),
                                        )
                                    }
                                />
                            ))}
                            {/* Still uploading: in the same row as the
                                attached documents, side by side. */}
                            {uploadingFiles.map((upload) => (
                                <DocumentPill
                                    key={upload.clientId}
                                    filename={upload.filename}
                                    status="Uploading"
                                    loading
                                />
                            ))}
                            {excerpts.map((excerpt, index) => (
                                <ExcerptPillUI
                                    key={`${index}-${excerpt.text}`}
                                    excerpt={excerpt}
                                    onOpen={() => setOpenExcerpt(excerpt)}
                                    onRemove={() =>
                                        setExcerpts((prev) =>
                                            prev.filter((_, i) => i !== index),
                                        )
                                    }
                                />
                            ))}
                        </div>
                    )}

                    {/* Input */}
                    <div className="px-4 pt-4">
                        <textarea
                            ref={textareaRef}
                            rows={1}
                            disabled={!composerOpen}
                            placeholder={placeholderFor({
                                canSend,
                                chatLoading,
                                isLoading,
                                mode: assistantMode,
                            })}
                            value={value}
                            onChange={(event) => updateInput(event.target)}
                            onPaste={handlePaste}
                            onKeyDown={handleKeyDown}
                            role="combobox"
                            aria-autocomplete="list"
                            aria-controls={
                                slashMenuOpen
                                    ? WORKFLOW_SLASH_MENU_ID
                                    : undefined
                            }
                            aria-expanded={slashMenuOpen}
                            aria-activedescendant={
                                slashMenuOpen && matchingWorkflows.length > 0
                                    ? `${WORKFLOW_SLASH_MENU_ID}-${resolvedSlashIndex}`
                                    : undefined
                            }
                            className="w-full resize-none text-sm overflow-x-hidden overflow-y-auto border-0 text-base p-0 bg-transparent outline-none placeholder:text-gray-400 leading-6 max-h-48"
                        />
                    </div>

                    {/* Research mode banner */}
                    {assistantMode === "placedon" && composerOpen && (
                        <div className="mx-3 mt-1 flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-1.5 text-xs text-blue-800">
                            <Waypoints className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="font-medium">Legal Research</span>
                            {selectedPlacedonSources.length > 0 ? (
                                <span className="text-blue-600">
                                    · {selectedPlacedonSources.length} source{selectedPlacedonSources.length !== 1 ? "s" : ""} selected
                                </span>
                            ) : (
                                <span className="text-blue-500">· Select sources below</span>
                            )}
                            {!assistantModeReady && (
                                <span className="ml-auto text-amber-700">Connecting…</span>
                            )}
                        </div>
                    )}

                    {/* Controls */}
                    <div
                        ref={controlsRef}
                        className="relative flex items-center justify-between py-2 pr-2 pl-1.5"
                    >
                        <div className="flex items-center gap-1">
                            {!hideAddDocButton && composerOpen && assistantMode === "mike" && (
                                <AddDocButton
                                    onLocalFiles={() => localFileInputRef.current?.click()}
                                    onBrowseAll={() => {
                                        setDocSelectorInitialTab("files");
                                        setDocSelectorOpen(true);
                                    }}
                                    onWorkflows={
                                        hideWorkflowButton
                                            ? undefined
                                            : () => {
                                                  setWorkflowModalInitialId(
                                                      undefined,
                                                  );
                                                  setWorkflowModalOpen(true);
                                              }
                                    }
                                    onPlaybooks={
                                        hideWorkflowButton
                                            ? undefined
                                            : () => {
                                                  setPlaybookModalInitialId(
                                                      undefined,
                                                  );
                                                  setPlaybookModalOpen(true);
                                              }
                                    }
                                />
                            )}
                            {assistantMode === "placedon" && (
                                <>
                                    <button
                                        type="button"
                                        className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-gray-700 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
                                        aria-expanded={placedonSourcesOpen}
                                        aria-controls={sourcePickerId}
                                        aria-label={`Choose legal sources, ${selectedPlacedonSources.length} selected`}
                                        onClick={() => setPlacedonSourcesOpen((open) => !open)}
                                    >
                                        {selectedSource?.icon === "web" ? (
                                            <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
                                        ) : selectedSource ? (
                                            <LegalSourceIcon kind={selectedSource.icon} className="h-3.5 w-3.5" />
                                        ) : (
                                            <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                                        )}
                                        Sources{selectedPlacedonSources.length ? ` · ${selectedPlacedonSources.length}` : ""}
                                    </button>
                                    {placedonSourcesOpen && (
                                        <div id={sourcePickerId} role="group" aria-label="Legal sources" className="absolute bottom-full left-0 z-50 mb-2 max-h-72 w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-xl border border-gray-200 bg-white p-3 shadow-xl">
                                            <p className="mb-2 text-xs font-semibold text-gray-900">Legal sources</p>
                                            {placedonSources.length === 0 ? (
                                                <div className="text-xs leading-5 text-gray-600">
                                                    <p role="status" aria-live="polite">{placedonSourcesState === "loading" ? "Loading source catalog…" : placedonSourcesState === "error" ? "Couldn’t load source catalog." : "No legal sources are configured yet."}</p>
                                                    {placedonSourcesState === "error" && onRetryPlacedonSources && (
                                                        <button type="button" className="mt-1 font-medium text-blue-700 underline underline-offset-2" onClick={onRetryPlacedonSources}>Try again</button>
                                                    )}
                                                </div>
                                            ) : (
                                                <div className="space-y-1">
                                                    {placedonSources.map((source) => {
                                                        const selected = selectedPlacedonSources.includes(source.id);
                                                        const publicNeedsConsent = source.tier === "PUBLIC" && !allowPublicWeb;
                                                        return (
                                                            <label key={source.id} className={cn("flex gap-2 rounded-lg px-2 py-2 text-xs", source.switchable ? "cursor-pointer hover:bg-gray-50" : "cursor-not-allowed opacity-70")}>
                                                                <input
                                                                    type="checkbox"
                                                                    checked={selected}
                                                                    disabled={!source.switchable || publicNeedsConsent}
                                                                    onChange={(event) => {
                                                                        const next = event.target.checked
                                                                            ? [...selectedPlacedonSources, source.id]
                                                                            : selectedPlacedonSources.filter((id) => id !== source.id);
                                                                        onSelectedPlacedonSourcesChange?.(next);
                                                                    }}
                                                                />
                                                                {source.icon === "web" ? (
                                                                    <Globe2 className="mt-0.5 h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                                                                ) : (
                                                                    <LegalSourceIcon kind={source.icon} className="mt-0.5 h-4 w-4" />
                                                                )}
                                                                <span className="min-w-0">
                                                                    <span className="block font-medium text-gray-800">{source.label}</span>
                                                                    <span className="block text-gray-500">{source.status}</span>
                                                                </span>
                                                            </label>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                            {placedonSources.length > 0 && !placedonSources.some((source) => source.switchable) && (
                                                <p className="mt-2 border-t border-gray-100 pt-2 text-xs leading-5 text-gray-500">
                                                    Sources are not yet connected. Connect a legal data provider to enable search.
                                                </p>
                                            )}
                                            {placedonSources.some((source) => source.tier === "PUBLIC" && source.switchable) && (
                                                <label className="mt-3 flex items-start gap-2 border-t border-gray-100 pt-3 text-xs leading-5 text-gray-600">
                                                    <input
                                                        type="checkbox"
                                                        checked={allowPublicWeb}
                                                        onChange={(event) => {
                                                            const allowed = event.target.checked;
                                                            onAllowPublicWebChange?.(allowed);
                                                            if (!allowed) {
                                                                onSelectedPlacedonSourcesChange?.(selectedPlacedonSources.filter((id) =>
                                                                    placedonSources.some((source) => source.id === id && source.tier !== "PUBLIC"),
                                                                ));
                                                            }
                                                        }}
                                                    />
                                                    <span>Allow public web search for this question. Only the question is sent.</span>
                                                </label>
                                            )}
                                        </div>
                                    )}
                                </>
                            )}
                            {onAssistantModeChange && composerOpen && !researchModeLocked && (
                                <button
                                    type="button"
                                    className={cn(
                                        "inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
                                        assistantMode === "placedon"
                                            ? "bg-blue-600 text-white shadow-sm"
                                            : "text-gray-700 hover:bg-gray-100",
                                    )}
                                    aria-pressed={assistantMode === "placedon"}
                                    disabled={assistantMode === "mike" && (attachedDocs.length > 0 || !!selectedWorkflow || !!selectedPlaybook)}
                                    title={assistantMode === "mike" && (attachedDocs.length > 0 || selectedWorkflow || selectedPlaybook) ? "Remove files and workflows before switching to legal research" : undefined}
                                    onClick={() => onAssistantModeChange(assistantMode === "placedon" ? "mike" : "placedon")}
                                >
                                    <Waypoints className="h-3.5 w-3.5" aria-hidden="true" />
                                    {assistantMode === "placedon" ? "Deep Research" : "Research"}
                                </button>
                            )}
                        </div>

                        <div className="flex items-center gap-1">
                            {assistantMode === "mike" && !chatSettingsLoading && (
                                <ModelToggle
                                    value={model}
                                    onChange={handleModelChange}
                                    apiKeys={apiKeys}
                                    apiKeysLoading={
                                        profileLoading && !profile
                                    }
                                    routerSelections={savedRouterSelections}
                                    compact={compactControls}
                                    triggerClassName={cn(
                                        "h-7.5",
                                        compactControls && "w-7.5",
                                    )}
                                    onNoModelsClick={setNoModelsWarning}
                                    reasoningLevel={reasoningLevel}
                                    onReasoningChange={handleReasoningChange}
                                />
                            )}
                            <button
                                type="button"
                                aria-label={
                                    isLoading
                                        ? assistantMode === "placedon" ? "Research in progress" : "Stop response"
                                        : "Send message"
                                }
                                className={cn(
                                    COMPOSER_SEND_BUTTON_CLASS,
                                    "h-7.5 w-7.5 rounded-full",
                                )}
                                onClick={handleActionClick}
                                disabled={
                                    !isLoading &&
                                    (!composerOpen ||
                                        (!value.trim() &&
                                            !hasAnnotatedExcerpt) ||
                                        slashCommandsLoading) ||
                                    (isLoading && assistantMode === "placedon") ||
                                    (assistantMode === "placedon" && !assistantModeReady)
                                }
                            >
                                {isLoading ? (
                                    <Square
                                        className="h-4 w-4"
                                        fill="currentColor"
                                        strokeWidth={0}
                                    />
                                ) : (
                                    <ArrowRight className="h-4 w-4" />
                                )}
                            </button>
                        </div>
                    </div>
                    {assistantMode === "placedon" && !assistantModeReady && (
                        <p className="px-3 pb-2 text-xs text-amber-800" role="status">
                            {placedonSourcesState === "error"
                                ? "Couldn’t load legal research status. Your question won’t be sent."
                                : "Legal research isn’t ready yet. Your question won’t be sent."}
                        </p>
                    )}
                </div>
            </div>

            <input
                ref={localFileInputRef}
                type="file"
                accept={SUPPORTED_DOCUMENT_ACCEPT}
                multiple
                hidden
                aria-label="Upload Documents"
                disabled={!composerOpen}
                onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? []);
                    event.currentTarget.value = "";
                    if (files.length) void handleDroppedFiles(files);
                }}
            />
            <ExcerptModalUI
                excerpt={openExcerpt}
                onClose={() => setOpenExcerpt(null)}
            />
            <AddDocumentsModal
                open={docSelectorOpen}
                keepMounted
                onClose={() => setDocSelectorOpen(false)}
                onSelect={handleAddDocsFromSelector}
                initialSelectedDocuments={attachedDocs}
                externalUploadedDocuments={droppedDocuments}
                initialTab={docSelectorInitialTab}
                projectId={dropUploadsToProject ? projectId : undefined}
                uploadStateId={`assistant-chat:${projectId ?? "standalone"}`}
                breadcrumb={
                    selectedWorkflow
                        ? ["Assistant", selectedWorkflow.title, "Add Documents"]
                        : ["Assistant", "Add Documents"]
                }
            />
            <AssistantWorkflowModal
                open={workflowModalOpen}
                onClose={() => setWorkflowModalOpen(false)}
                onSelect={(wf) => {
                    setSelectedWorkflow({
                        id: wf.id,
                        title: wf.metadata.title,
                    });
                    setWorkflowModalOpen(false);
                }}
                projectName={projectName}
                projectCmNumber={projectCmNumber}
                initialWorkflowId={workflowModalInitialId}
            />
            <PlaybookPickerModal
                open={playbookModalOpen}
                onClose={() => setPlaybookModalOpen(false)}
                onSelect={(playbook) =>
                    setSelectedPlaybook({
                        id: playbook.id,
                        title: playbook.name || "Untitled playbook",
                    })
                }
                breadcrumbs={
                    projectName
                        ? ["Projects", projectName, "Assistant", "Add playbook"]
                        : ["Assistant", "Add playbook"]
                }
                initialPlaybookId={playbookModalInitialId}
            />
            <ApiKeyMissingPopup
                open={apiKeyModalProvider !== null}
                onClose={() => setApiKeyModalProvider(null)}
            />
            <NoModelsWarningPopup
                reason={noModelsWarning}
                onClose={() => setNoModelsWarning(null)}
            />
            <WarningPopup
                open={modelRequiredWarning}
                onClose={() => setModelRequiredWarning(false)}
                title="Select a model"
                message="Choose a model before sending your message."
            />
            <UploadOverlay
                open={isDraggingFiles}
                warning={uploadWarning}
                onWarningClose={() => setUploadWarning(null)}
            />
        </>
    );
}

const ChatInputForChat = forwardRef<ChatInputHandle, Props>(ChatInputForChatImpl);

/**
 * Chat composer whose draft and asynchronous uploads belong to one chat key.
 * Changing the key remounts the stateful implementation; its layout cleanup
 * invalidates callbacks before the replacement composer can be displayed.
 */
export const ChatInput = forwardRef<ChatInputHandle, Props>(function ChatInput(
    props,
    ref,
) {
    const identity = useWorkspaceIdentity();
    return (
        <ChatInputForChat
            key={`${identity}:${props.chatKey ?? "new-chat"}`}
            {...props}
            ref={ref}
        />
    );
});
