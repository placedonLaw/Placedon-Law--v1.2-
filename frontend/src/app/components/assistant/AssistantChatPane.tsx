"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAssistantChat } from "@/app/hooks/useAssistantChat";
import { useChatHistoryContext } from "@/app/contexts/ChatHistoryContext";
import { AssistantChatColumn } from "@/app/components/assistant/ChatView";
import type { AssistantDocumentPanel } from "@/app/components/assistant/useAssistantDocumentPanel";
import { loadAssistantChat } from "@/app/lib/assistantTurns";
import { can, roleFrom } from "@/app/lib/permissions";
import type { Chat } from "@/app/components/shared/types";
import type { MessageExcerpt } from "@mike/client";
import {
    getLegalResearchSources,
    resetResearchSelection,
    getLegalResearchRun,
    getLegalResearchRuns,
    createLegalResearchRun,
    legalResearchSourceLabel,
    resolveLegalTaskForSubmission,
    type PlacedonLegalTask,
    type PlacedonSource,
    type LegalResearchRun,
    type LegalResearchRunCursor,
} from "@/app/lib/legalResearch";
import { compareLegalConversationMessages } from "@/app/lib/legalResearchMessageOrder";
import { notifyError } from "@/app/lib/userFacingError";
import type { Message } from "@/app/components/shared/types";

function record(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : null;
}

function placedonEnvelope(value: unknown): NonNullable<Message["placedonResearch"]>["envelope"] {
    const result = record(value);
    const envelope = record(result?.envelope);
    if (!envelope || typeof envelope.status !== "string") return null;
    const textBlocks = Array.isArray(envelope.text_blocks) ? envelope.text_blocks.flatMap((item) => {
        const block = record(item);
        if (!block || typeof block.text !== "string") return [];
        const citationIds = Array.isArray(block.citation_ids)
            ? block.citation_ids.filter((item): item is string => typeof item === "string")
            : [];
        return [{ text: block.text, citation_ids: citationIds }];
    }) : [];
    const citations = Array.isArray(envelope.citations) ? envelope.citations.flatMap((item) => {
        const citation = record(item);
        if (!citation || [citation.id, citation.instrument, citation.provision, citation.source, citation.fetched_at, citation.quote].some((field) => typeof field !== "string")) return [];
        return [{
            id: citation.id as string,
            instrument: citation.instrument as string,
            provision: citation.provision as string,
            source: citation.source as string,
            fetched_at: citation.fetched_at as string,
            quote: citation.quote as string,
        }];
    }) : [];
    const bodies = Array.isArray(envelope.bodies) ? envelope.bodies.flatMap((item) => {
        const body = record(item);
        if (!body || [body.name, body.status, body.note].some((field) => typeof field !== "string")) return [];
        return [{ name: body.name as string, status: body.status as string, note: body.note as string }];
    }) : [];
    const files = Array.isArray(envelope.files) ? envelope.files.flatMap((item) => {
        const file = record(item);
        if (!file || typeof file.name !== "string" || typeof file.state !== "string") return [];
        const pages = typeof file.pages === "number" ? file.pages : file.pages === null ? null : undefined;
        const reason = typeof file.reason === "string" ? file.reason : file.reason === null ? null : undefined;
        return [{ name: file.name, state: file.state, ...(pages !== undefined ? { pages } : {}), ...(reason !== undefined ? { reason } : {}) }];
    }) : [];
    return {
        status: envelope.status.toUpperCase(),
        ...(typeof envelope.task === "string" ? { task: envelope.task } : {}),
        ...(typeof envelope.as_of === "string" ? { as_of: envelope.as_of } : {}),
        text_blocks: textBlocks,
        citations,
        bodies,
        files,
    };
}

function placedonTrace(value: unknown): NonNullable<Message["placedonResearch"]>["trace"] {
    if (!Array.isArray(value)) return [];
    return value.slice(0, 40).flatMap((item) => {
        const entry = record(item);
        if (!entry || typeof entry.step !== "string" || typeof entry.status !== "string") return [];
        return [{
            step: entry.step.slice(0, 100),
            status: entry.status.slice(0, 40),
            ...(typeof entry.reason === "string" ? { reason: entry.reason.slice(0, 80) } : {}),
            ...(typeof entry.sourceId === "string" ? { sourceId: entry.sourceId.slice(0, 100) } : {}),
        }];
    });
}

function placedonClaims(value: unknown): NonNullable<Message["placedonResearch"]>["claims"] {
    const result = record(value);
    if (!Array.isArray(result?.claims)) return [];
    return result.claims.slice(0, 100).flatMap((item) => {
        const claim = record(item);
        if (!claim || typeof claim.text !== "string" || !claim.text.trim()) return [];
        const citations = Array.isArray(claim.citations) ? claim.citations.flatMap((citationValue) => {
            const citation = record(citationValue);
            if (!citation || typeof citation.passageId !== "string" || typeof citation.quote !== "string") return [];
            return [{ passageId: citation.passageId.slice(0, 200), quote: citation.quote.slice(0, 8_000) }];
        }) : [];
        return [{ text: claim.text.slice(0, 20_000), citations }];
    });
}

function placedonEvidence(value: unknown): NonNullable<Message["placedonResearch"]>["evidence"] {
    const result = record(value);
    if (!Array.isArray(result?.evidence)) return [];
    return result.evidence.slice(0, 12).flatMap((item) => {
        const passage = record(item);
        if (!passage || typeof passage.id !== "string" || typeof passage.text !== "string" ||
            typeof passage.title !== "string" || typeof passage.sourceVersion !== "string") return [];
        let sourceUrl = "";
        if (typeof passage.sourceUrl === "string") {
            try {
                const parsed = new URL(passage.sourceUrl);
                if (parsed.protocol === "https:") sourceUrl = parsed.toString();
            } catch { /* Drop malformed source links while retaining passage text. */ }
        }
        if (!sourceUrl) return [];
        const sourceId = typeof passage.sourceId === "string"
            ? passage.sourceId.slice(0, 100)
            : "in.central_corporate_law";
        return [{
            id: passage.id.slice(0, 200),
            sourceId,
            title: passage.title.slice(0, 500),
            chapter: typeof passage.chapter === "string" ? passage.chapter.slice(0, 200) : "",
            sectionNumber: typeof passage.sectionNumber === "string" ? passage.sectionNumber.slice(0, 50) : "",
            sectionTitle: typeof passage.sectionTitle === "string" ? passage.sectionTitle.slice(0, 500) : "",
            text: passage.text.slice(0, 8_000),
            sourceUrl,
            publisher: typeof passage.publisher === "string" ? passage.publisher.slice(0, 300) : new URL(sourceUrl).hostname,
            sourceVersion: passage.sourceVersion.slice(0, 100),
            actStatus: typeof passage.actStatus === "string" ? passage.actStatus.slice(0, 80) : "",
            year: typeof passage.year === "number" && Number.isFinite(passage.year) ? passage.year : null,
            documentType: typeof passage.documentType === "string" ? passage.documentType.slice(0, 120) : undefined,
            court: typeof passage.court === "string" ? passage.court.slice(0, 200) : undefined,
            decisionDate: typeof passage.decisionDate === "string" ? passage.decisionDate.slice(0, 80) : undefined,
            caseNumber: typeof passage.caseNumber === "string" ? passage.caseNumber.slice(0, 120) : undefined,
            cnr: typeof passage.cnr === "string" ? passage.cnr.slice(0, 40) : undefined,
            sourceClass: passage.sourceClass === "OFFICIAL" || passage.sourceClass === "LICENSED" || passage.sourceClass === "THIRD_PARTY"
                ? passage.sourceClass
                : undefined,
            retrievedAt: typeof passage.retrievedAt === "string" ? passage.retrievedAt.slice(0, 80) : undefined,
        }];
    });
}

function placedonResearchIssues(value: unknown): NonNullable<Message["placedonResearch"]>["researchIssues"] {
    const result = record(value);
    if (!Array.isArray(result?.research_issues)) return [];
    return result.research_issues.slice(0, 3).flatMap((item) => {
        const issue = record(item);
        if (!issue || typeof issue.id !== "string" || typeof issue.label !== "string" ||
            typeof issue.query !== "string" || typeof issue.status !== "string") return [];
        return [{
            id: issue.id.slice(0, 80), label: issue.label.slice(0, 120), query: issue.query.slice(0, 4_000),
            status: issue.status.slice(0, 40),
            evidenceIds: Array.isArray(issue.evidenceIds)
                ? issue.evidenceIds.filter((id): id is string => typeof id === "string").slice(0, 100).map((id) => id.slice(0, 200))
                : [],
        }];
    });
}

function legalRunDetail(run: LegalResearchRun): string | undefined {
    if (run.status === "BLOCKED" && run.blocked_reason === "HISTORICAL_LAW_VERSION_NOT_AVAILABLE") {
        return "The connected legislation corpus is a single snapshot and has no amendment or commencement timeline. Placedon cannot confirm what law was in force on that date. No retrieval or model call was made.";
    }
    if (run.status === "BLOCKED" && run.blocked_reason === "MODEL_ROUTE_NOT_APPROVED") {
        const evidence = placedonEvidence(run.result) ?? [];
        const count = evidence.length;
        if (count && evidence.some((passage) => passage.sourceId === "in.public_web")) {
            return `Found ${count} public web research lead${count === 1 ? "" : "s"}. No legal answer was generated because an approved Hyderabad model route is not configured. Verify each lead against an official source before relying on it.`;
        }
        if (count) {
            const sourceLabels = [...new Set(evidence.map((passage) => legalResearchSourceLabel(passage.sourceId)))];
            return `Found ${count} evidence item${count === 1 ? "" : "s"} from ${sourceLabels.join(", ")}. No answer was generated because an approved Hyderabad model route is not configured.`;
        }
    }
    if (run.status === "BLOCKED" && run.blocked_reason === "NO_MATCHING_EVIDENCE") {
        return "The selected sources returned no matching evidence. Try an Act title, section number, case identifier, or narrower search terms. No model call was made.";
    }
    if (run.status === "BLOCKED" && run.blocked_reason === "SOURCE_SEARCH_INCOMPLETE") {
        return "At least one selected source could not be searched. Available evidence is shown below, but the research is incomplete; no answer was generated. Resolve the source error and retry.";
    }
    if (run.status === "BLOCKED" && run.blocked_reason === "DOCUMENT_CONTEXT_REQUIRED") {
        return "Document review is not connected to authorized file contents yet. No files were read and no model call was made.";
    }
    if (run.status === "BLOCKED" && run.blocked_reason === "NO_ELIGIBLE_SOURCE") {
        return "No approved Indian legal source was connected for this request. No model call was made; this is not a finding about the law.";
    }
    if (run.status === "NEEDS_CLARIFICATION") return "Choose the kind of legal work you want, then ask again.";
    return undefined;
}

function legalResearchRunMessages(runs: LegalResearchRun[]): Message[] {
    return runs.flatMap<Message>((run) => {
        const detail = legalRunDetail(run);
        return [
            { id: `legal-run-user-${run.id}`, role: "user", content: run.question, created_at: run.created_at,
                ...(run.requested_source_ids?.length
                    ? { researchSourceLabels: run.requested_source_ids.map(legalResearchSourceLabel) }
                    : {}),
            },
            { id: `legal-run-result-${run.id}`, role: "assistant", content: "", created_at: run.created_at, placedonResearch: {
                status: run.status,
                run_id: run.id,
                trace: placedonTrace(run.trace),
                researchIssues: placedonResearchIssues(run.result),
                claims: placedonClaims(run.result),
                evidence: placedonEvidence(run.result),
                detail,
            } },
        ];
    });
}

interface Props {
    /** The chat to show, or `""` for a new one. */
    chatId: string;
    /** Shows another chat in this pane without remounting it. */
    openChat: (chatId: string) => void;
    /** Opens the chat the first answer created, keeping it on screen. */
    adoptChat: (chatId: string) => void;
    claimCreated: (chatId: string) => boolean;
    documentPanel: AssistantDocumentPanel;
    /** Offers opening a second chat beside this one. */
    onOpenSideChat?: () => void;
    /** Offers closing the second chat from the primary chat. */
    onCloseSideChat?: () => void;
    /**
     * Makes this the chat beside the primary one. It is not the chat the
     * sidebar highlights, takes no workflow hand-off, and falls back to a new
     * chat in place rather than leaving the page.
     */
    sideChat?: { onClose: () => void };
    /** The chat in the other pane, which this one cannot also open. */
    otherChatId?: string | null;
    /** This pane's share of the width when two chats split the page. */
    widthShare?: number;
    /** Quotes a passage of this chat in the chat beside it. */
    onAskInSideChat?: (excerpt: MessageExcerpt) => void;
    /** A passage quoted from the chat beside this one, for the composer. */
    incomingExcerpt?: { id: number; excerpt: MessageExcerpt } | null;
    onIncomingExcerptAdded?: () => void;
}

/** One of the assistant page's chats: its thread, loading and standing. */
export function AssistantChatPane({
    chatId: id,
    openChat,
    adoptChat,
    claimCreated,
    documentPanel,
    onOpenSideChat,
    onCloseSideChat,
    sideChat,
    otherChatId,
    widthShare,
    onAskInSideChat,
    incomingExcerpt,
    onIncomingExcerptAdded,
}: Props) {
    const router = useRouter();
    const isSideChat = !!sideChat;

    const { setCurrentChatId, newChatMessages, setNewChatMessages, loadChats, saveChat } =
        useChatHistoryContext();

    const [assistantMode, setAssistantMode] = useState<"mike" | "placedon">("mike");
    const [placedonSources, setPlacedonSources] = useState<PlacedonSource[]>([]);
    const [selectedPlacedonSources, setSelectedPlacedonSources] = useState<string[]>([]);
    const [selectedLegalTask, setSelectedLegalTask] = useState<PlacedonLegalTask | null>(null);
    const [allowPublicWeb, setAllowPublicWeb] = useState(false);
    const [placedonReady, setPlacedonReady] = useState(false);
    const [placedonAnswerReady, setPlacedonAnswerReady] = useState(false);
    const [placedonSourcesState, setPlacedonSourcesState] = useState<"loading" | "loaded" | "error">("loading");
    const [placedonBusy, setPlacedonBusy] = useState(false);
    const [olderRunCursor, setOlderRunCursor] = useState<LegalResearchRunCursor | null>(null);
    const [olderRunsLoading, setOlderRunsLoading] = useState(false);
    const [olderRunsError, setOlderRunsError] = useState(false);
    const olderRunsLoadingRef = useRef(false);
    const placedonBusyRef = useRef(false);
    const placedonRequestVersion = useRef(0);
    const activeChatIdRef = useRef(id || null);

    // A workflow creates the chat itself and hands its first message over.
    const handedOverMessages = isSideChat ? null : newChatMessages;
    const initialMessages = handedOverMessages ?? [];
    const {
        messages,
        isResponseLoading,
        handleChat,
        setMessages,
        cancel,
        detach,
        rejectedApiKey,
        dismissInvalidApiKey,
        resetChat,
    } = useAssistantChat({
        initialMessages,
        chatId: id || undefined,
        tracksCurrentChat: !isSideChat,
        onChatCreated: (createdId) => {
            adoptChat(createdId);
            // The server has stored the chat by now; list it right away
            // rather than when the first answer finishes.
            void loadChats();
        },
    });

    const hasAutoSent = useRef(false);
    const loadedChatId = useRef<string | null>(null);
    // Whether the caller may write here, from the standing GET /chat/:id
    // serves. Grant-reachable chats appear in the global sidebar since the
    // parity change, so a project VIEWER can land on this page — dropping
    // the served role handed them a live composer whose sends 403. A new
    // chat, or arriving from a workflow, means the caller creates the
    // thread: creator.
    //
    // Fail-closed until the served standing lands: `false` on every cold
    // load, which used to read "Viewing only — sending needs edit access" at
    // a chat's own owner. `accessResolved` below is what keeps that false
    // from being shown as an accusation — the composer is not rendered at
    // all until the answer arrives. A failed getChat leaves it false and
    // redirects.
    const startsFresh = !id || initialMessages.length > 0;
    const [canSend, setCanSend] = useState<boolean>(startsFresh);
    // Until the served role lands for the FIRST time, the standing is unknown
    // rather than denied. Keep the composer off the page for that window so a
    // caller who does have edit access never reads the read-only placeholder;
    // a new chat already knows the answer.
    const [accessResolved, setAccessResolved] = useState<boolean>(startsFresh);
    // Separate from canSend: while this is true the composer is closed because
    // the thread's messages have not arrived, not because the caller lacks a
    // grant, and the composer must say that rather than blame permissions.
    // This is the switch-to-another-thread case, where the standing is already
    // resolved and the composer stays on the page while the history lands. An
    // answer still streaming into the thread does not hold the load open: the
    // history is fetched at once and the live answer is laid over it.
    const [chatLoading, setChatLoading] = useState<boolean>(!startsFresh);
    const [chat, setChat] = useState<Chat | null>(null);
    const [chatModel, setChatModel] = useState<string | null | undefined>(
        initialMessages.length > 0
            ? (initialMessages[0]?.model ?? null)
            : undefined,
    );
    const [chatReasoningLevel, setChatReasoningLevel] = useState<
        NonNullable<(typeof initialMessages)[number]["reasoning"]> | null | undefined
    >(
        initialMessages.length > 0
            ? (initialMessages[0]?.reasoning ?? null)
            : undefined,
    );

    useEffect(() => {
        activeChatIdRef.current = id || null;
        placedonRequestVersion.current += 1;
        placedonBusyRef.current = false;
        setPlacedonBusy(false);
        let cancelled = false;
        setPlacedonReady(false);
        setPlacedonAnswerReady(false);
        setSelectedLegalTask(null);
        const cleanSelection = resetResearchSelection("chat");
        setAllowPublicWeb(cleanSelection.allowPublicWeb);
        setSelectedPlacedonSources(cleanSelection.selectedSourceIds);
        setPlacedonSources([]);
        setPlacedonSourcesState("loading");
        void getLegalResearchSources(id || undefined)
            .then((sourceResult) => {
                if (cancelled) return;
                setPlacedonReady(sourceResult.canSubmit);
                setPlacedonAnswerReady(sourceResult.researchReady);
                setPlacedonSources(sourceResult.sources);
                setPlacedonSourcesState("loaded");
                setSelectedPlacedonSources(sourceResult.sources
                    .filter((source) => source.switchable && source.defaultFor?.includes("held_law"))
                    .map((source) => source.id));
            })
            .catch((error: unknown) => {
                if (!cancelled) {
                    setPlacedonReady(false);
                    setPlacedonAnswerReady(false);
                    setPlacedonSourcesState("error");
                    notifyError(error, { action: "load legal research sources" });
                }
            });
        return () => { cancelled = true; };
    }, [id]);

    function retryLegalResearchSources() {
        setPlacedonReady(false);
        setPlacedonAnswerReady(false);
        setPlacedonSources([]);
        setPlacedonSourcesState("loading");
        void getLegalResearchSources(id || undefined)
            .then((sourceResult) => {
                setPlacedonReady(sourceResult.canSubmit);
                setPlacedonAnswerReady(sourceResult.researchReady);
                setPlacedonSources(sourceResult.sources);
                setSelectedPlacedonSources(sourceResult.sources
                    .filter((source) => source.switchable && source.defaultFor?.includes("held_law"))
                    .map((source) => source.id));
                setPlacedonSourcesState("loaded");
            })
            .catch((error: unknown) => {
                setPlacedonReady(false);
                setPlacedonAnswerReady(false);
                setPlacedonSourcesState("error");
                notifyError(error, { action: "load legal research sources" });
            });
    }

    useEffect(() => {
        if (!isSideChat) setCurrentChatId(id || null);
    }, [id, isSideChat, setCurrentChatId]);

    // A chat that cannot be shown gives way to a new one. The side chat does
    // that in place, so the primary chat beside it is left alone.
    function leaveMissingChat() {
        if (isSideChat) openChat("");
        else router.replace("/assistant");
    }

    useEffect(() => {
        // The chat the first answer just created: its messages are on screen.
        if (claimCreated(id)) {
            const firstUserMessage = messages.find(
                (message) => message.role === "user",
            );
            setChatModel(firstUserMessage?.model ?? null);
            setChatReasoningLevel(firstUserMessage?.reasoning ?? null);
            return;
        }
        if (!id) {
            setChat(null);
            setChatModel(undefined);
            setChatReasoningLevel(undefined);
            setMessages([]);
            setCanSend(true);
            setAccessResolved(true);
            setChatLoading(false);
            setAssistantMode("mike");
            setOlderRunCursor(null);
            setOlderRunsError(false);
            return;
        }
        if (initialMessages.length > 0) {
            if (handedOverMessages) setNewChatMessages(null);
            return;
        }
        if (loadedChatId.current === id) return;
        loadedChatId.current = id;
        setOlderRunCursor(null);
        setOlderRunsError(false);
        setOlderRunsLoading(false);
        olderRunsLoadingRef.current = false;
        let cancelled = false;
        // The composer stays closed until the load resolves, but through
        // chatLoading rather than canSend: retiring the grant here made the
        // read-only copy ("needs edit access") the message a reader saw while
        // simply waiting for a thread.
        setChatLoading(true);
        setMessages([]);

        loadAssistantChat(id)
            .then(({ chat, messages: loaded }) => {
                if (cancelled) return;
                setChat(chat);
                setChatModel(chat.model ?? null);
                setChatReasoningLevel(chat.reasoning_level ?? null);
                setCanSend(can(roleFrom(chat), "content.edit"));
                setAccessResolved(true);
                setMessages(loaded);
                setAssistantMode("mike");
                void getLegalResearchRuns(id).then(({ runs, next_cursor }) => {
                    if (cancelled) return;
                    const nativeMessages = legalResearchRunMessages(runs);
                    setMessages([...loaded, ...nativeMessages].sort(compareLegalConversationMessages));
                    setOlderRunCursor(next_cursor);
                    setOlderRunsError(false);
                    setAssistantMode("placedon");
                    // Keep the composer disabled until native Placedon turns
                    // are restored. Otherwise a reopened conversation can
                    // briefly send its next legal question through the legacy
                    // assistant path while this history request is pending.
                    setChatLoading(false);
                }).catch(() => {
                    if (cancelled) return;
                    const historyWarning: Message = {
                        id: `placedon-history-unavailable-${id}`,
                        role: "assistant",
                        content: "",
                        placedonResearch: {
                            status: "OUTCOME_UNKNOWN",
                            detail: "Some Placedon research history could not be loaded. Check the connection and reload this chat.",
                        },
                    };
                    setMessages([...loaded, historyWarning]);
                    setAssistantMode("placedon");
                    // Fail closed into Placedon even if history is unavailable;
                    // never fall back to the legacy path for a reopened chat.
                    setChatLoading(false);
                });
            })
            .catch(() => {
                if (!cancelled) leaveMissingChat();
            });
        return () => {
            cancelled = true;
            // StrictMode replays the effect, and the replacement load must
            // be allowed after retiring the first one's callback.
            loadedChatId.current = null;
        };
    }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (
            handedOverMessages &&
            handedOverMessages.length === 1 &&
            handedOverMessages[0].role === "user" &&
            !hasAutoSent.current &&
            !isResponseLoading &&
            messages.length === 1
        ) {
            hasAutoSent.current = true;
            void handleChat(handedOverMessages[0]);
        }
    }, [handedOverMessages, messages.length, isResponseLoading]); // eslint-disable-line react-hooks/exhaustive-deps

    // Leaving is not Stop: resetChat detaches, so the answer still streaming
    // here finishes and is stored server-side.
    function handleNewChat() {
        resetChat();
        if (!isSideChat) setNewChatMessages(null);
        openChat("");
    }

    async function handleLoadEarlierLegalResearch(): Promise<boolean> {
        const requestedChatId = id;
        const cursor = olderRunCursor;
        if (!requestedChatId || !cursor || olderRunsLoadingRef.current) return false;
        olderRunsLoadingRef.current = true;
        setOlderRunsLoading(true);
        setOlderRunsError(false);
        try {
            const page = await getLegalResearchRuns(requestedChatId, cursor);
            if (activeChatIdRef.current !== requestedChatId) return false;
            const olderMessages = legalResearchRunMessages(page.runs);
            setOlderRunCursor(page.next_cursor);
            setMessages((current) => {
                const knownIds = new Set(current.map((message) => message.id).filter(Boolean));
                return [...olderMessages.filter((message) => !knownIds.has(message.id)), ...current]
                    .sort(compareLegalConversationMessages);
            });
            return olderMessages.length > 0;
        } catch {
            if (activeChatIdRef.current === requestedChatId) setOlderRunsError(true);
            return false;
        } finally {
            olderRunsLoadingRef.current = false;
            setOlderRunsLoading(false);
        }
    }

    async function handlePlacedonSubmit(
        message: Message,
        options: { mode: "ask" | "deep_research" } = { mode: "deep_research" },
    ) {
        if (placedonBusyRef.current || !placedonReady) {
            if (!placedonReady) notifyError(new Error("Legal research is not available in this workspace yet. Your question was not sent."), { action: "start legal research" });
            return;
        }
        placedonBusyRef.current = true;
        setPlacedonBusy(true);
        const requestVersion = ++placedonRequestVersion.current;
        const requestOriginChatId = activeChatIdRef.current;
        const selectedSourcesForQuestion = selectedPlacedonSources;
        const publicWebConsentForQuestion = allowPublicWeb;
        const stillCurrent = () =>
            placedonRequestVersion.current === requestVersion &&
            activeChatIdRef.current === requestOriginChatId;
        let targetChatId = id;
        let submittedMessage: Message | null = null;
        let retryRequest: NonNullable<Message["placedonResearch"]>["retry"];
        try {
            if (!targetChatId) {
                targetChatId = await saveChat() ?? "";
                if (!targetChatId) throw new Error("The chat could not be saved. Try again.");
            }
            const requestId = crypto.randomUUID();
            submittedMessage = { ...message, id: `legal-run-user-pending-${requestId}` };
            setMessages((current) => [...current, submittedMessage!, {
                id: `placedon-pending-${requestId}`,
                role: "assistant",
                content: "",
                placedonResearch: { status: "SENDING" },
            }]);
            const allowedSources = placedonSources.filter((source) =>
                selectedSourcesForQuestion.includes(source.id) &&
                source.switchable && (source.tier !== "PUBLIC" || publicWebConsentForQuestion),
            ).map((source) => source.id);
            const includesPublicSource = placedonSources.some((source) =>
                source.tier === "PUBLIC" && allowedSources.includes(source.id),
            );
            const taskForRequest = resolveLegalTaskForSubmission({
                selectedTask: selectedLegalTask,
                publicWebSelected: includesPublicSource,
                mode: options.mode,
            });
            retryRequest = {
                request_id: requestId,
                chat_id: targetChatId,
                question: message.content,
                task: taskForRequest,
                mode: options.mode,
                source_ids: allowedSources,
                public_web_consent: publicWebConsentForQuestion && includesPublicSource,
            };
            // Consent is for the question just submitted. Clear the public
            // source and its authorization now, before another turn can be
            // composed; the request and retry record retain this question's
            // explicit consent.
            const cleanSelection = resetResearchSelection("question", selectedSourcesForQuestion, placedonSources);
            setAllowPublicWeb(cleanSelection.allowPublicWeb);
            setSelectedPlacedonSources(cleanSelection.selectedSourceIds);
            const response = await createLegalResearchRun({
                chatId: targetChatId,
                requestId,
                question: message.content,
                task: taskForRequest,
                mode: options.mode,
                sources: allowedSources,
                publicWebConsent: publicWebConsentForQuestion && includesPublicSource,
            });
            if (!stillCurrent()) return;
            const run = response.run;
            const assistantMessage: Message = {
                id: `legal-run-result-${run.id}`,
                role: "assistant",
                content: "",
                placedonResearch: {
                    status: run.status,
                    run_id: run.id,
                    trace: placedonTrace(run.trace),
                    researchIssues: placedonResearchIssues(run.result),
                    claims: placedonClaims(run.result),
                    evidence: placedonEvidence(run.result),
                    detail: response.detail,
                },
            };
            setMessages((current) => [
                ...current
                    .filter((item) => item.id !== `placedon-pending-${requestId}`)
                    .map((item) => item.id === submittedMessage?.id
                        ? { ...item, id: `legal-run-user-${run.id}` }
                        : item),
                assistantMessage,
            ]);
            if (!id && targetChatId) adoptChat(targetChatId);
            void loadChats();
        } catch {
            if (!stillCurrent()) return;
            if (submittedMessage && retryRequest) {
                const recovery = retryRequest;
                setMessages((current) => [
                    ...current
                        .filter((item) => item.id !== `placedon-pending-${recovery.request_id}`)
                        .map((item) => item.id === submittedMessage?.id
                            ? { ...item, id: `legal-run-user-unknown-${recovery.request_id}` }
                            : item),
                    {
                        id: `placedon-error-${recovery.request_id}`,
                        role: "assistant",
                        content: "",
                        placedonResearch: {
                            status: "OUTCOME_UNKNOWN",
                            detail: "Placedon could not confirm whether this request was saved. Check the same request before starting another attempt.",
                            retry: recovery,
                        },
                    },
                ]);
                if (!id && targetChatId) adoptChat(targetChatId);
            } else {
                notifyError(new Error("The Placedon chat could not be saved."), { action: "save the Placedon chat" });
            }
        } finally {
            if (placedonRequestVersion.current === requestVersion) {
                placedonBusyRef.current = false;
                setPlacedonBusy(false);
            }
        }
    }

    async function handlePlacedonRetryUnknownRequest(messageId: string) {
        const current = messages.find((message) => message.id === messageId);
        const retry = current?.placedonResearch?.retry;
        // Recovery replays an already-saved request and does not depend on
        // refreshing the source catalog, which may itself be unavailable.
        if (!retry || placedonBusyRef.current) return;
        if (activeChatIdRef.current !== retry.chat_id) return;

        placedonBusyRef.current = true;
        setPlacedonBusy(true);
        const requestVersion = ++placedonRequestVersion.current;
        const stillCurrent = () =>
            placedonRequestVersion.current === requestVersion &&
            activeChatIdRef.current === retry.chat_id;
        try {
            const response = await createLegalResearchRun({
                chatId: retry.chat_id,
                requestId: retry.request_id,
                question: retry.question,
                ...(retry.task ? { task: retry.task } : {}),
                mode: retry.mode ?? "ask",
                sources: retry.source_ids,
                publicWebConsent: retry.public_web_consent,
            });
            if (!stillCurrent()) return;
            const run = response.run;
            const resultMessage: Message = {
                id: `legal-run-result-${run.id}`,
                role: "assistant",
                content: "",
                placedonResearch: {
                    status: run.status,
                    run_id: run.id,
                    trace: placedonTrace(run.trace),
                    researchIssues: placedonResearchIssues(run.result),
                    claims: placedonClaims(run.result),
                    evidence: placedonEvidence(run.result),
                    detail: response.detail,
                },
            };
            setMessages((items) => items
                .filter((item) => item.id !== messageId)
                .map((item) => item.id === `legal-run-user-unknown-${retry.request_id}`
                    ? { ...item, id: `legal-run-user-${run.id}` }
                    : item)
                .concat(resultMessage));
            void loadChats();
        } catch {
            if (stillCurrent()) {
                setMessages((items) => items.map((item) => item.id === messageId && item.placedonResearch
                    ? { ...item, placedonResearch: {
                        ...item.placedonResearch,
                        detail: "Placedon still could not confirm this request. You can check again using the same request ID.",
                    } }
                    : item));
            }
        } finally {
            if (placedonRequestVersion.current === requestVersion) {
                placedonBusyRef.current = false;
                setPlacedonBusy(false);
            }
        }
    }

    async function handlePlacedonRefreshRun(messageId: string, runId: string) {
        const requestVersion = placedonRequestVersion.current;
        const originChatId = activeChatIdRef.current;
        try {
            const run = await getLegalResearchRun(runId);
            if (placedonRequestVersion.current !== requestVersion || activeChatIdRef.current !== originChatId) return;
            const envelope = placedonEnvelope(record(run.result)) ?? placedonEnvelope(run);
            const status = envelope?.status ?? (typeof run.status === "string" ? run.status.toUpperCase() : "RUNNING");
            setMessages((current) => current.map((message) => message.id === messageId && message.placedonResearch
                ? { ...message, placedonResearch: { ...message.placedonResearch, status, trace: placedonTrace(run.trace), claims: placedonClaims(run.result), evidence: placedonEvidence(run.result), researchIssues: placedonResearchIssues(run.result), envelope: envelope ?? message.placedonResearch.envelope, detail: envelope ? undefined : legalRunDetail(run) ?? message.placedonResearch.detail } }
                : message));
        } catch {
            if (placedonRequestVersion.current !== requestVersion || activeChatIdRef.current !== originChatId) return;
            setMessages((current) => current.map((message) => message.id === messageId && message.placedonResearch
                ? { ...message, placedonResearch: { ...message.placedonResearch, detail: "Could not refresh this research status. Try again in a moment." } }
                : message));
        }
    }

    const isNewChat = !id;

    return (
        <AssistantChatColumn
            chatId={id || null}
            chat={chat}
            onInitialSubmit={
                isNewChat && messages.length === 0
                    ? (message) => void handlePlacedonSubmit(message, { mode: "ask" })
                    : undefined
            }
            onInitialPlacedonSubmit={isNewChat && messages.length === 0 ? handlePlacedonSubmit : undefined}
            onPlacedonSubmit={handlePlacedonSubmit}
            onPlacedonRefreshRun={handlePlacedonRefreshRun}
            onRetryUnknownPlacedonRequest={handlePlacedonRetryUnknownRequest}
            hasEarlierLegalResearch={!!olderRunCursor}
            isLoadingEarlierLegalResearch={olderRunsLoading}
            earlierLegalResearchError={olderRunsError}
            onLoadEarlierLegalResearch={handleLoadEarlierLegalResearch}
            assistantMode={assistantMode}
            assistantModeReady={placedonReady}
            assistantResearchAnswerReady={placedonAnswerReady}
            onAssistantModeChange={setAssistantMode}
            placedonSources={placedonSources}
            placedonSourcesState={placedonSourcesState}
            onRetryPlacedonSources={retryLegalResearchSources}
            selectedPlacedonSources={selectedPlacedonSources}
            onSelectedPlacedonSourcesChange={setSelectedPlacedonSources}
            selectedLegalTask={selectedLegalTask}
            onSelectedLegalTaskChange={setSelectedLegalTask}
            allowPublicWeb={allowPublicWeb}
            onAllowPublicWebChange={setAllowPublicWeb}
            placedonBusy={placedonBusy}
            researchModeLocked={messages.some((message) => !!message.placedonResearch)}
            chatModel={isNewChat ? (messages[0]?.model ?? null) : chatModel}
            chatReasoningLevel={
                isNewChat ? (messages[0]?.reasoning ?? null) : chatReasoningLevel
            }
            messages={messages}
            rejectedApiKey={rejectedApiKey}
            onDismissInvalidApiKey={dismissInvalidApiKey}
            isResponseLoading={isResponseLoading}
            handleChat={handleChat}
            cancel={cancel}
            onNewChat={handleNewChat}
            canSend={canSend}
            accessResolved={accessResolved}
            chatLoading={chatLoading}
            documentPanel={documentPanel}
            paneId={isSideChat ? "side" : "primary"}
            onOpenSideChat={onOpenSideChat}
            onChatDeleted={isSideChat ? handleNewChat : undefined}
            onCloseSideChat={sideChat?.onClose ?? onCloseSideChat}
            hiddenChatId={otherChatId}
            widthShare={widthShare}
            onAskInSideChat={onAskInSideChat}
            incomingExcerpt={incomingExcerpt}
            onIncomingExcerptAdded={onIncomingExcerptAdded}
            // Leaving a thread is not Stop: detach so its answer still
            // finishes and is stored.
            onLoadChat={(chatId) => {
                detach();
                openChat(chatId);
            }}
        />
    );
}
