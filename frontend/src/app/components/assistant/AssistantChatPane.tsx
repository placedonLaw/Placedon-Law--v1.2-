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
    getPlacedonChatTurns,
    getPlacedonConversation,
    getLegalResearchSources,
    getPlacedonRun,
    sendPlacedonQuestion,
    type PlacedonSource,
} from "@/app/lib/placedonConnection";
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

function placedonMessages(value: unknown, fallbackTime?: string): Message[] {
    const response = record(value);
    const rows = Array.isArray(response?.messages) ? response.messages : [];
    return rows.reduce<Message[]>((messages, item, index) => {
        const row = record(item);
        if (!row || (row.role !== "user" && row.role !== "assistant")) return messages;
        const text = typeof row.text === "string" ? row.text : "";
        const createdAt = typeof row.created_at === "string" ? row.created_at : fallbackTime;
        if (row.role === "user") {
            messages.push({ id: `placedon-user-${String(row.message_id ?? index)}`, role: "user", content: text, ...(createdAt ? { created_at: createdAt } : {}) });
            return messages;
        }
        const envelope = placedonEnvelope({ envelope: row.envelope });
        messages.push({
            id: `placedon-assistant-${String(row.message_id ?? index)}`,
            role: "assistant",
            content: "",
            ...(createdAt ? { created_at: createdAt } : {}),
            placedonResearch: {
                status: envelope?.status ?? "UNANSWERED",
                envelope,
            },
        });
        return messages;
    }, []);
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

    const [assistantMode, setAssistantMode] = useState<"mike" | "placedon">(id ? "mike" : "placedon");
    const [placedonSources, setPlacedonSources] = useState<PlacedonSource[]>([]);
    const [selectedPlacedonSources, setSelectedPlacedonSources] = useState<string[]>([]);
    const [allowPublicWeb, setAllowPublicWeb] = useState(false);
    const [placedonReady, setPlacedonReady] = useState(false);
    const [placedonSourcesState, setPlacedonSourcesState] = useState<"loading" | "loaded" | "error">("loading");
    const [placedonBusy, setPlacedonBusy] = useState(false);
    const [placedonConversationId, setPlacedonConversationId] = useState<string | null>(null);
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
        setPlacedonSources([]);
        setPlacedonSourcesState("loading");
        void getLegalResearchSources()
            .then((sourceResult) => {
                if (cancelled) return;
                setPlacedonReady(sourceResult.researchReady);
                setPlacedonSources(sourceResult.sources);
                setPlacedonSourcesState("loaded");
                setSelectedPlacedonSources(sourceResult.sources
                    .filter((source) => source.switchable && source.tier === "HELD")
                    .map((source) => source.id));
            })
            .catch((error: unknown) => {
                if (!cancelled) {
                    setPlacedonReady(false);
                    setPlacedonSourcesState("error");
                    notifyError(error, { action: "load legal research sources" });
                }
            });
        return () => { cancelled = true; };
    }, [id]);

    function retryLegalResearchSources() {
        setPlacedonReady(false);
        setPlacedonSources([]);
        setPlacedonSourcesState("loading");
        void getLegalResearchSources()
            .then((sourceResult) => {
                setPlacedonReady(sourceResult.researchReady);
                setPlacedonSources(sourceResult.sources);
                setSelectedPlacedonSources(sourceResult.sources
                    .filter((source) => source.switchable && source.tier === "HELD")
                    .map((source) => source.id));
                setPlacedonSourcesState("loaded");
            })
            .catch((error: unknown) => {
                setPlacedonReady(false);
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
            setPlacedonConversationId(null);
            setAssistantMode("placedon");
            return;
        }
        if (initialMessages.length > 0) {
            if (handedOverMessages) setNewChatMessages(null);
            return;
        }
        if (loadedChatId.current === id) return;
        loadedChatId.current = id;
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
                setChatLoading(false);
                setMessages(loaded);
                setAssistantMode("mike");
                void getPlacedonChatTurns(id).then(async ({ turns }) => {
                    if (cancelled || turns.length === 0) {
                        if (!cancelled && loaded.length === 0) setMessages([]);
                        return;
                    }
                    const conversationTimes = new Map<string, string>();
                    for (const turn of turns) {
                        if (!turn.placedon_conversation_id) continue;
                        const known = conversationTimes.get(turn.placedon_conversation_id);
                        if (!known || turn.created_at < known) conversationTimes.set(turn.placedon_conversation_id, turn.created_at);
                    }
                    const conversations = await Promise.all([...conversationTimes].map(async ([conversationId, createdAt]) => ({
                        conversationId,
                        createdAt,
                        conversation: await getPlacedonConversation(conversationId).catch(() => null),
                    })));
                    if (cancelled) return;
                    const restored = conversations.flatMap(({ conversation, createdAt }) => placedonMessages(conversation, createdAt));
                    const fetchedConversationIds = new Set(conversations
                        .filter(({ conversation }) => !!conversation)
                        .map(({ conversationId }) => conversationId));
                    const statusCards = turns.filter((turn) =>
                        !turn.placedon_conversation_id || !fetchedConversationIds.has(turn.placedon_conversation_id) || ["QUEUED", "RUNNING", "SENDING"].includes(turn.status),
                    ).map((turn) => ({
                        // Keep live runs visible even when the linked conversation
                        // has loaded; failed conversation reads get a distinct note.
                        id: `placedon-turn-${turn.id}`,
                        role: "assistant" as const,
                        content: "",
                        created_at: turn.created_at,
                        placedonResearch: {
                            status: turn.status,
                            ...(turn.placedon_run_id ? { run_id: turn.placedon_run_id } : {}),
                            detail: turn.placedon_conversation_id && !fetchedConversationIds.has(turn.placedon_conversation_id)
                                ? "This research result is saved, but Placedon could not load its passages. Try reloading this chat."
                                : ["QUEUED", "RUNNING", "SENDING"].includes(turn.status)
                                    ? "Placedon is still processing this question. Refresh its status to check for a result."
                                    : undefined,
                        },
                    }));
                    setMessages([...loaded, ...restored, ...statusCards].sort((a, b) =>
                        (a.created_at ?? "").localeCompare(b.created_at ?? ""),
                    ));
                    for (const turn of turns) {
                        if (!turn.placedon_run_id || !["QUEUED", "RUNNING", "SENDING"].includes(turn.status)) continue;
                        void getPlacedonRun(turn.placedon_run_id).then((run) => {
                            if (cancelled || activeChatIdRef.current !== id) return;
                            const envelope = placedonEnvelope(record(run.result)) ?? placedonEnvelope(run);
                            const status = envelope?.status ?? (typeof run.status === "string" ? run.status.toUpperCase() : turn.status);
                            setMessages((current) => current.map((message) => message.id === `placedon-turn-${turn.id}` && message.placedonResearch
                                ? { ...message, placedonResearch: { ...message.placedonResearch, status, envelope } }
                                : message));
                        }).catch(() => undefined);
                    }
                    setAssistantMode("placedon");
                    const lastConversation = [...turns].reverse().find((turn) => turn.placedon_conversation_id);
                    setPlacedonConversationId(lastConversation?.placedon_conversation_id ?? null);
                }).catch(() => {
                    if (!cancelled && loaded.length === 0) {
                        setAssistantMode("placedon");
                        setMessages([{
                            id: `placedon-history-unavailable-${id}`,
                            role: "assistant",
                            content: "",
                            placedonResearch: {
                                status: "OUTCOME_UNKNOWN",
                                detail: "Placedon research history could not be loaded. Check the connection and reload this chat.",
                            },
                        }]);
                    }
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

    async function handlePlacedonSubmit(message: Message) {
        if (placedonBusyRef.current || !placedonReady) {
            if (!placedonReady) notifyError(new Error("Legal research is not available in this workspace yet. Your question was not sent."), { action: "start legal research" });
            return;
        }
        placedonBusyRef.current = true;
        setPlacedonBusy(true);
        const requestVersion = ++placedonRequestVersion.current;
        const requestOriginChatId = activeChatIdRef.current;
        const stillCurrent = () =>
            placedonRequestVersion.current === requestVersion &&
            activeChatIdRef.current === requestOriginChatId;
        let targetChatId = id;
        let submittedMessage: Message | null = null;
        try {
            if (!targetChatId) {
                targetChatId = await saveChat() ?? "";
                if (!targetChatId) throw new Error("The chat could not be saved. Try again.");
            }
            const requestId = crypto.randomUUID();
            submittedMessage = { ...message, id: `placedon-user-${requestId}` };
            setMessages((current) => [...current, submittedMessage!, {
                id: `placedon-pending-${requestId}`,
                role: "assistant",
                content: "",
                placedonResearch: { status: "SENDING" },
            }]);
            const allowedSources = placedonSources.filter((source) =>
                selectedPlacedonSources.includes(source.id) &&
                source.switchable && (source.tier !== "PUBLIC" || allowPublicWeb),
            ).map((source) => source.id);
            const includesPublicSource = placedonSources.some((source) =>
                source.tier === "PUBLIC" && allowedSources.includes(source.id),
            );
            const response = await sendPlacedonQuestion({
                chatId: targetChatId,
                text: message.content,
                requestId,
                ...(placedonConversationId && !includesPublicSource ? { conversationId: placedonConversationId } : {}),
                asOf: new Date().toISOString().slice(0, 10),
                ...(allowedSources.length ? { sources: allowedSources } : {}),
            });
            if (!stillCurrent()) return;
            const result = response.result;
            const resultRecord = record(result);
            let envelope = placedonEnvelope(result);
            let resultStatus = response.turn.status;
            if (response.turn.placedon_run_id && !envelope) {
                for (let attempt = 0; attempt < 10; attempt += 1) {
                    await new Promise((resolve) => setTimeout(resolve, 1_200));
                    try {
                        const run = await getPlacedonRun(response.turn.placedon_run_id);
                        const runResult = record(run.result);
                        envelope = placedonEnvelope(runResult) ?? placedonEnvelope(run);
                        if (envelope?.status) {
                            resultStatus = envelope.status;
                            break;
                        }
                        if (typeof run.status === "string" && ["FAILED", "ERROR", "CANCELLED", "CANCELED"].includes(run.status.toUpperCase())) {
                            resultStatus = run.status.toUpperCase();
                            break;
                        }
                    } catch {
                        // Keep the queued state visible; a reload can resume from the stored run ID.
                        break;
                    }
                }
            }
            const conversationId = typeof resultRecord?.conversation_id === "string" ? resultRecord.conversation_id : response.turn.placedon_conversation_id;
            if (conversationId) setPlacedonConversationId(conversationId);
            const assistantMessage: Message = {
                id: `placedon-result-${requestId}`,
                role: "assistant",
                content: "",
                placedonResearch: {
                    status: resultStatus,
                    ...(response.turn.placedon_run_id ? { run_id: response.turn.placedon_run_id } : {}),
                    envelope,
                    detail: response.detail,
                },
            };
            setMessages((current) => [...current.slice(0, -1), assistantMessage]);
            if (conversationId) {
                const conversation = await getPlacedonConversation(conversationId).catch(() => null);
                if (!stillCurrent()) return;
                const authoritative = placedonMessages(conversation);
                if (authoritative.length) {
                    setMessages((current) => [...current.filter((item) => item.id !== submittedMessage?.id && !item.id?.startsWith("placedon-pending-") && !item.id?.startsWith("placedon-result-")), ...authoritative]);
                }
            }
            if (!id && targetChatId) adoptChat(targetChatId);
            void loadChats();
        } catch (error) {
            if (!stillCurrent()) return;
            if (submittedMessage) {
                setMessages((current) => [...current.filter((item) => item.id !== submittedMessage?.id && !item.id?.startsWith("placedon-pending-")), {
                    id: `placedon-error-${Date.now()}`,
                    role: "assistant",
                    content: "",
                    placedonResearch: { status: "OUTCOME_UNKNOWN", detail: error instanceof Error ? error.message : "Placedon could not confirm this request. Start a new attempt; it was not retried automatically." },
                }]);
                if (!id && targetChatId) adoptChat(targetChatId);
            } else {
                notifyError(error, { action: "save the Placedon chat" });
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
            const run = await getPlacedonRun(runId);
            if (placedonRequestVersion.current !== requestVersion || activeChatIdRef.current !== originChatId) return;
            const envelope = placedonEnvelope(record(run.result)) ?? placedonEnvelope(run);
            const status = envelope?.status ?? (typeof run.status === "string" ? run.status.toUpperCase() : "RUNNING");
            setMessages((current) => current.map((message) => message.id === messageId && message.placedonResearch
                ? { ...message, placedonResearch: { ...message.placedonResearch, status, envelope: envelope ?? message.placedonResearch.envelope, detail: envelope ? undefined : message.placedonResearch.detail } }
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
                    ? (message) => void handleChat(message)
                    : undefined
            }
            onInitialPlacedonSubmit={isNewChat && messages.length === 0 ? handlePlacedonSubmit : undefined}
            onPlacedonSubmit={handlePlacedonSubmit}
            onPlacedonRefreshRun={handlePlacedonRefreshRun}
            assistantMode={assistantMode}
            assistantModeReady={placedonReady}
            onAssistantModeChange={setAssistantMode}
            placedonSources={placedonSources}
            placedonSourcesState={placedonSourcesState}
            onRetryPlacedonSources={retryLegalResearchSources}
            selectedPlacedonSources={selectedPlacedonSources}
            onSelectedPlacedonSourcesChange={setSelectedPlacedonSources}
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
