import { createRef } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useUserProfile } from "@/app/contexts/UserProfileContext";
import {
    uploadProjectDocuments,
    uploadStandaloneDocuments,
} from "@/app/lib/mikeApi";
import type { Document } from "@/app/components/shared/types";
import { ChatInput, type ChatInputHandle } from "./ChatInput";
import { AssistantWorkflowModal } from "./AssistantWorkflowModal";
import { AddDocumentsModal } from "../modals/AddDocumentsModal";
import { PlaybookPickerModal } from "../playbooks/PlaybookPickerModal";

vi.mock("@/app/lib/mikeApi", () => ({
    listWorkflows: vi.fn(async () => []),
    uploadStandaloneDocument: vi.fn(),
    uploadProjectDocuments: vi.fn(),
    uploadStandaloneDocuments: vi.fn(),
}));

vi.mock("@/app/contexts/UserProfileContext", () => ({
    useUserProfile: vi.fn(),
}));
vi.mock("@/app/hooks/useConfiguredModels", () => ({
    useConfiguredModels: () => [],
}));

vi.mock("@/app/lib/modelAvailability", () => ({
    getModelProvider: vi.fn(),
    isModelAvailable: vi.fn(() => true),
}));

vi.mock("./ModelToggle", async (importOriginal) => ({
    ...(await importOriginal<typeof import("./ModelToggle")>()),
    ModelToggle: () => null,
}));

vi.mock("./UploadOverlay", () => ({ UploadOverlay: () => null }));
vi.mock("../shared/FileTypeIcon", () => ({ FileTypeIcon: () => null }));
vi.mock("../modals/AddDocumentsModal", () => ({
    AddDocumentsModal: vi.fn(() => null),
}));
vi.mock("./AssistantWorkflowModal", () => ({
    AssistantWorkflowModal: vi.fn(() => null),
}));
vi.mock("../playbooks/PlaybookPickerModal", () => ({
    PlaybookPickerModal: vi.fn(() => null),
}));
vi.mock("../popups/ApiKeyMissingPopup", () => ({
    ApiKeyMissingPopup: () => null,
}));

class ResizeObserverMock {
    observe() {}
    disconnect() {}
    unobserve() {}
}

function mockProfile() {
    vi.mocked(useUserProfile).mockReturnValue({
        profile: {
            openRouterModels: [],
            vercelModels: [],
            openCodeGoModels: [],
            apiKeys: {},
        },
        loading: false,
        apiKeysDegraded: false,
    } as unknown as ReturnType<typeof useUserProfile>);
}

function renderInput(canSend: boolean | null, onSubmit = vi.fn()) {
    render(
        <ChatInput
            onSubmit={onSubmit}
            onCancel={vi.fn()}
            isLoading={false}
            canSend={canSend}
            projectId="p1"
        />,
    );
    return onSubmit;
}

describe("ChatInput canSend gating", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        window.localStorage.clear();
        vi.stubGlobal("ResizeObserver", ResizeObserverMock);
        mockProfile();
    });

    it("opens documents, workflows, and playbooks from the add menu", async () => {
        const user = userEvent.setup();
        renderInput(true);
        await user.click(screen.getByRole("button", { name: /Files & sources/ }));
        expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Upload Documents", "Saved Documents", "Workflows", "Playbooks"]);
        expect(vi.mocked(AddDocumentsModal).mock.calls.at(-1)?.[0].open).toBe(false);
        await user.click(screen.getByRole("menuitem", { name: "Saved Documents" }));
        expect(vi.mocked(AddDocumentsModal).mock.calls.at(-1)?.[0]).toMatchObject({ open: true, initialTab: "files" });
        expect(screen.queryByRole("menu")).toBeNull();
        await user.click(screen.getByRole("button", { name: "Files & sources" }));
        await user.click(screen.getByRole("menuitem", { name: "Workflows" }));
        expect(vi.mocked(AssistantWorkflowModal).mock.calls.at(-1)?.[0].open).toBe(true);
        await user.click(screen.getByRole("button", { name: "Files & sources" }));
        await user.click(screen.getByRole("menuitem", { name: "Playbooks" }));
        expect(vi.mocked(PlaybookPickerModal).mock.calls.at(-1)?.[0].open).toBe(true);
    });

    it("keeps the plus visible but unavailable while chat access is unresolved", () => {
        renderInput(null);
        expect(screen.getByRole("button", { name: "Files are unavailable while this chat is loading or read-only" })).toBeDisabled();
    });

    it("shows the plus in legal mode and switches to document chat before adding a saved file", async () => {
        const user = userEvent.setup();
        const onAssistantModeChange = vi.fn();
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onPlacedonSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                assistantMode="placedon"
                assistantModeReady={false}
                onAssistantModeChange={onAssistantModeChange}
                canSend
            />,
        );

        await user.click(screen.getByRole("button", { name: "Files & sources" }));
        await user.click(screen.getByRole("menuitem", { name: "Saved Documents" }));

        expect(onAssistantModeChange).toHaveBeenCalledWith("mike");
        expect(vi.mocked(AddDocumentsModal).mock.calls.at(-1)?.[0]).toMatchObject({ open: true, initialTab: "files" });
    });

    it("keeps plus visible in a locked legal thread and starts a new chat before adding files", async () => {
        const user = userEvent.setup();
        const onAssistantModeChange = vi.fn();
        const onStartNewChat = vi.fn();
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onPlacedonSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                assistantMode="placedon"
                researchModeLocked
                onAssistantModeChange={onAssistantModeChange}
                onStartNewChat={onStartNewChat}
                canSend
            />,
        );

        await user.click(screen.getByRole("button", { name: "Start a new chat to add files" }));
        expect(screen.getAllByRole("menuitem")).toHaveLength(1);
        await user.click(screen.getByRole("menuitem", { name: "Start a new chat to add files" }));

        expect(onStartNewChat).toHaveBeenCalledOnce();
        expect(onAssistantModeChange).not.toHaveBeenCalled();
    });

    it("shows source availability and blocks deep research when no source is connected", async () => {
        const user = userEvent.setup();
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onPlacedonSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                assistantMode="placedon"
                assistantModeReady={false}
                onAssistantModeChange={vi.fn()}
                placedonSources={[
                    { id: "in.companies_act_2013", label: "Companies Act, 2013", tier: "HELD", status: "Rights unconfirmed", reason: "Rights unconfirmed", switchable: false, icon: "legislation" },
                    { id: "in.high_courts", label: "High Court judgments", tier: "OFFICIAL_LIVE", status: "Permission required", reason: "Permission required", switchable: false, icon: "case" },
                    { id: "in.public_web", label: "Public web", tier: "PUBLIC", status: "Not connected · rights unconfirmed", reason: "Not connected · rights unconfirmed", switchable: false, icon: "web" },
                    { id: "in.supreme_court", label: "Supreme Court judgments", tier: "OFFICIAL_LIVE", status: "Not permitted", reason: "Not permitted", switchable: false, icon: "case" },
                ]}
            />,
        );

        expect(screen.getByRole("button", { name: "Deep research" })).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByRole("button", { name: "Deep research" })).toHaveAttribute(
            "title",
            "Return to Ask",
        );
        expect(screen.getByText("Research is unavailable. Check the source connection and model setup before trying again.")).toBeVisible();
        expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();

        await user.click(screen.getByRole("button", { name: "Files & sources" }));
        expect(screen.getByText("Sources for research")).toBeVisible();
        expect(screen.getByText(/No legal source is connected yet/)).toBeVisible();
        expect(screen.getByText("Companies Act, 2013")).toBeVisible();
        expect(screen.getByText("High Court judgments")).toBeVisible();
        expect(screen.getByText("Rights unconfirmed")).toBeVisible();
        expect(screen.getByText("Permission required")).toBeVisible();
        const publicWebRow = screen.getByRole("menuitem", { name: /Public web/ });
        expect(publicWebRow).toHaveTextContent("Not connected · rights unconfirmed");
        expect(screen.getByText("Not permitted")).toBeVisible();
        expect(screen.queryByText("OFFICIAL_LIVE")).not.toBeInTheDocument();
        expect(screen.queryByText("NOT_CONNECTED")).not.toBeInTheDocument();
        // Unavailable sources can be opened for details but cannot be selected.
        expect(screen.getAllByRole("menuitem", { name: /View details for/ })).toHaveLength(4);
        expect(screen.getAllByRole("menuitem").filter((item) => item.hasAttribute("data-disabled"))).toHaveLength(0);
        expect(screen.queryAllByRole("menuitemcheckbox")).toHaveLength(0);
    });

    it("uses Ask as the implicit default and toggles Deep Research without an Ask mode button", async () => {
        const user = userEvent.setup();
        const onAssistantModeChange = vi.fn();
        const onSelectedPlacedonSourcesChange = vi.fn();
        const onAllowPublicWebChange = vi.fn();
        const props = {
            onSubmit: vi.fn(),
            onCancel: vi.fn(),
            isLoading: false,
            assistantModeReady: true,
            onAssistantModeChange,
            placedonSources: [
                { id: "in.indiacode", label: "Indian corporate & commercial legislation", summary: "5 Acts · 2,240 sections · Open India Law", tier: "HELD" as const, status: "Available", reason: "Available", switchable: true, icon: "legislation" as const },
                { id: "in.supreme_court", label: "Supreme Court judgments", tier: "OFFICIAL_LIVE" as const, status: "Not connected", reason: "Not connected", switchable: false, icon: "case" as const },
                { id: "in.public_web", label: "Public web", tier: "PUBLIC" as const, status: "Available", reason: "Available", switchable: true, icon: "web" as const },
            ],
            onSelectedPlacedonSourcesChange,
            allowPublicWeb: true,
            onAllowPublicWebChange,
            canSend: true,
            onPlacedonSubmit: vi.fn(),
        };
        const { rerender } = render(
            <ChatInput
                {...props}
                assistantMode="mike"
                selectedPlacedonSources={[]}
            />,
        );

        expect(screen.queryByRole("button", { name: "Ask" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Deep research" })).toHaveAttribute("aria-pressed", "false");
        await user.click(screen.getByRole("button", { name: "Files & sources" }));
        expect(screen.getByText("Available sources")).toBeVisible();
        expect(screen.getByText("5 Acts · 2,240 sections · Open India Law")).toBeVisible();
        expect(screen.getByText("Not connected", { selector: "[data-slot='dropdown-label']" })).toBeVisible();
        expect(screen.getByRole("menuitemcheckbox", { name: "Use Indian corporate & commercial legislation in deep research" })).toBeVisible();
        expect(screen.getByRole("menuitemcheckbox", { name: "Allow public web search for this question" })).toBeVisible();
        await user.click(screen.getByRole("menuitemcheckbox", { name: "Use Indian corporate & commercial legislation in deep research" }));

        expect(onSelectedPlacedonSourcesChange).toHaveBeenCalledWith(["in.indiacode"]);
        expect(onAssistantModeChange).toHaveBeenCalledWith("placedon");

        rerender(
            <ChatInput
                {...props}
                assistantMode="placedon"
                selectedPlacedonSources={["in.indiacode"]}
            />,
        );
        await user.click(screen.getByRole("button", { name: "Deep research" }));
        expect(onAssistantModeChange).toHaveBeenLastCalledWith("mike");
        expect(onSelectedPlacedonSourcesChange).toHaveBeenLastCalledWith([]);
        expect(onAllowPublicWebChange).toHaveBeenLastCalledWith(false);
    });

    it("shows the selected source in the composer and lets the user remove it", async () => {
        const user = userEvent.setup();
        const onSelectedPlacedonSourcesChange = vi.fn();
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                assistantMode="placedon"
                assistantModeReady
                onAssistantModeChange={vi.fn()}
                placedonSources={[
                    { id: "in.central_corporate_law", label: "Indian corporate & commercial legislation", summary: "5 Acts · 2,240 sections · Open India Law", tier: "HELD", status: "Available", reason: "Available", switchable: true, icon: "legislation" },
                ]}
                selectedPlacedonSources={["in.central_corporate_law"]}
                onSelectedPlacedonSourcesChange={onSelectedPlacedonSourcesChange}
                canSend
            />,
        );

        expect(screen.getByText("Indian corporate & commercial legislation")).toBeVisible();
        await user.click(screen.getByRole("button", { name: "Remove Indian corporate & commercial legislation source" }));
        expect(onSelectedPlacedonSourcesChange).toHaveBeenCalledWith([]);
    });

    it("keeps Deep Research active while selecting multiple sources", async () => {
        const user = userEvent.setup();
        const onAssistantModeChange = vi.fn();
        const onSelectedPlacedonSourcesChange = vi.fn();
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                assistantMode="placedon"
                assistantModeReady
                onAssistantModeChange={onAssistantModeChange}
                placedonSources={[
                    { id: "in.central_corporate_law", label: "Indian legislation", tier: "HELD", status: "Available", reason: "Available", switchable: true, icon: "legislation" },
                    { id: "in.public_web", label: "Public web", tier: "PUBLIC", status: "Available", reason: "Available", switchable: true, icon: "web" },
                ]}
                selectedPlacedonSources={["in.central_corporate_law"]}
                onSelectedPlacedonSourcesChange={onSelectedPlacedonSourcesChange}
                allowPublicWeb
                canSend
            />,
        );

        await user.click(screen.getByRole("button", { name: /Files & sources/ }));
        await user.click(screen.getByRole("menuitemcheckbox", { name: "Use Public web in deep research" }));

        expect(onSelectedPlacedonSourcesChange).toHaveBeenCalledWith(["in.central_corporate_law", "in.public_web"]);
        expect(onAssistantModeChange).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: /Deep research/ })).toHaveAttribute("aria-pressed", "true");
    });


    it("opens details for a disconnected source without pretending it can be selected", async () => {
        const user = userEvent.setup();
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                placedonSources={[
                    { id: "in.supreme_court", label: "Supreme Court judgments", summary: "Supreme Court decisions · live connector not configured", officialPortalUrl: "https://scr.sci.gov.in/scrsearch/", tier: "OFFICIAL_LIVE", status: "Not connected", reason: "Not connected", switchable: false, icon: "case" },
                ]}
                selectedPlacedonSources={[]}
                canSend
            />,
        );

        await user.click(screen.getByRole("button", { name: "Files & sources" }));
        await user.click(screen.getByRole("menuitem", { name: "View details for Supreme Court judgments, Not connected" }));
        expect(screen.getByText("This source is not queried and cannot be selected until an authorized connector and its permitted uses are configured.")).toBeVisible();
        expect(screen.getByRole("link", { name: "Open official search portal" })).toHaveAttribute("href", "https://scr.sci.gov.in/scrsearch/");
        expect(screen.getByText("This opens the court portal separately. Results are not added to this Placedon conversation.")).toBeVisible();
        expect(screen.queryByRole("menuitemcheckbox", { name: "Use Supreme Court judgments in deep research" })).not.toBeInTheDocument();
    });

    it("lets evidence-only Deep Research run without an answer model", async () => {
        const user = userEvent.setup();
        const onPlacedonSubmit = vi.fn();
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onPlacedonSubmit={onPlacedonSubmit}
                onCancel={vi.fn()}
                isLoading={false}
                assistantMode="placedon"
                assistantModeReady
                assistantResearchAnswerReady={false}
                onAssistantModeChange={vi.fn()}
                placedonSources={[
                    { id: "in.central_corporate_law", label: "Indian corporate & commercial legislation", summary: "5 Acts · 2,240 sections · Open India Law", tier: "HELD", status: "Available", reason: "Available", switchable: true, icon: "legislation" },
                ]}
                selectedPlacedonSources={[]}
                canSend
            />,
        );

        expect(screen.getByRole("button", { name: /Deep research/ })).toHaveAttribute("aria-pressed", "true");
        const input = screen.getByRole("combobox");
        await user.type(input, "What does section 135 of the Companies Act cover?");
        expect(screen.getByRole("button", { name: "Send message" })).toBeEnabled();
        await user.click(screen.getByRole("button", { name: "Send message" }));
        expect(onPlacedonSubmit).toHaveBeenCalledWith(
            expect.objectContaining({ content: "What does section 135 of the Companies Act cover?" }),
            { mode: "deep_research" },
        );
    });

    it("routes the default Ask composer through Placedon's Harness instead of model selection", async () => {
        const user = userEvent.setup();
        const onSubmit = vi.fn();
        const onPlacedonSubmit = vi.fn();
        render(
            <ChatInput
                onSubmit={onSubmit}
                onPlacedonSubmit={onPlacedonSubmit}
                onCancel={vi.fn()}
                isLoading={false}
                canSend
            />,
        );

        await user.type(screen.getByRole("combobox"), "What does Companies Act 2013 section 135 say?");
        await user.click(screen.getByRole("button", { name: "Send message" }));

        expect(onPlacedonSubmit).toHaveBeenCalledWith(
            expect.objectContaining({ content: "What does Companies Act 2013 section 135 say?" }),
            { mode: "ask" },
        );
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("distinguishes a failed source-status request and offers a retry", async () => {
        const user = userEvent.setup();
        const retry = vi.fn();
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                assistantMode="placedon"
                assistantModeReady={false}
                placedonSourcesState="error"
                onRetryPlacedonSources={retry}
            />,
        );
        expect(screen.getByText("Couldn’t check research access. Open Files & sources to retry the source check.")).toBeVisible();
        await user.click(screen.getByRole("button", { name: "Files & sources" }));
        expect(screen.getByText("Couldn’t load source status.")).toHaveAttribute("role", "status");
        await user.click(screen.getByRole("menuitem", { name: "Try again" }));
        expect(retry).toHaveBeenCalledOnce();
    });

    it.each([false, true])("uploads files using the existing project setting (%s)", async (dropUploadsToProject) => {
        const user = userEvent.setup();
        const upload = dropUploadsToProject ? uploadProjectDocuments : uploadStandaloneDocuments;
        vi.mocked(upload).mockResolvedValue([]);
        render(<ChatInput onSubmit={vi.fn()} onCancel={vi.fn()} isLoading={false} projectId="p1" dropUploadsToProject={dropUploadsToProject} />);
        const input = screen.getByLabelText("Upload Documents");
        const click = vi.spyOn(input, "click");
        await user.click(screen.getByRole("button", { name: "Files & sources" }));
        await user.click(screen.getByRole("menuitem", { name: "Upload Documents" }));
        expect(click).toHaveBeenCalledOnce();
        expect(vi.mocked(AddDocumentsModal).mock.calls.at(-1)?.[0].open).toBe(false);
        const file = new File(["example"], "example.pdf", { type: "application/pdf" });
        await user.upload(input, file);
        await waitFor(() => expect(upload).toHaveBeenCalledOnce());
        const inputs = vi.mocked(upload).mock.calls[0][dropUploadsToProject ? 1 : 0];
        expect(inputs).toEqual([expect.objectContaining({ file })]);
        expect(input).toHaveValue("");
    });

    it("omits workflows and playbooks when workflow selection is hidden", async () => {
        const user = userEvent.setup();
        render(<ChatInput onSubmit={vi.fn()} onCancel={vi.fn()} isLoading={false} hideWorkflowButton />);
        await user.click(screen.getByRole("button", { name: "Files & sources" }));
        expect(screen.queryByRole("menuitem", { name: "Workflows" })).toBeNull();
        expect(screen.queryByRole("menuitem", { name: "Playbooks" })).toBeNull();
    });

    it.each(["", "  \n\t", "Replace this draft"])(
        "trims pasted message edges while preserving internal formatting (draft: %j)",
        async (draft) => {
            const user = userEvent.setup();
            renderInput(true);
            const input = screen.getByRole("combobox") as HTMLTextAreaElement;
            fireEvent.change(input, { target: { value: draft } });
            await user.click(input);
            input.setSelectionRange(0, draft.length);
            await user.paste(" \n\tFirst paragraph\n\n    Indented line\nLast paragraph\n  ");
            expect(input).toHaveValue("First paragraph\n\n    Indented line\nLast paragraph");
            expect(input.selectionStart).toBe(input.value.length);
            expect(input.selectionEnd).toBe(input.value.length);
        },
    );

    it("preserves pasted spacing when inserting into an existing message", async () => {
        const user = userEvent.setup();
        renderInput(true);
        const input = screen.getByRole("combobox") as HTMLTextAreaElement;
        fireEvent.change(input, { target: { value: "Reviewclause" } });
        await user.click(input);
        input.setSelectionRange(6, 6);
        await user.paste(" this ");
        expect(input).toHaveValue("Review this clause");
    });

    it("ignores whitespace-only pasted messages and leaves Send disabled", async () => {
        const user = userEvent.setup();
        renderInput(true);
        const input = screen.getByRole("combobox");
        await user.click(input);
        await user.paste(" \n\t ");
        expect(input).toHaveValue("");
        expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
    });

    it("renders a read-only composer when canSend is false", () => {
        renderInput(false);

        const textarea = screen.getByPlaceholderText(
            "Viewing only — sending needs edit access",
        );
        expect(textarea).toBeDisabled();
        expect(
            screen.getByRole("button", { name: "Send message" }),
        ).toBeDisabled();
        expect(
            screen.queryByRole("button", { name: "Files & sources" }),
        ).toBeNull();
        expect(
            screen.queryByRole("menu"),
        ).toBeNull();
    });

    it("can stop a pending response while history is still loading", () => {
        const onCancel = vi.fn();
        render(<ChatInput onSubmit={vi.fn()} onCancel={onCancel} isLoading canSend={false} />);
        const stop = screen.getByRole("button", { name: "Stop response" });
        expect(stop).toBeEnabled();
        fireEvent.click(stop);
        expect(onCancel).toHaveBeenCalledOnce();
    });

    it("says a response is still arriving rather than blaming permissions", () => {
        // Returning to a thread whose answer is still streaming, while its
        // history is on its way, closes the composer, but the reader may
        // write here — only the history is missing. Blaming edit access would
        // be a lie (see #486).
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading
                canSend
                chatLoading
            />,
        );

        expect(
            screen.getByPlaceholderText("A response is still arriving\u2026"),
        ).toBeDisabled();
        expect(
            screen.queryByPlaceholderText(
                "Viewing only \u2014 sending needs edit access",
            ),
        ).toBeNull();
        // The turn is stoppable from here even though sending is closed.
        expect(
            screen.getByRole("button", { name: "Stop response" }),
        ).toBeEnabled();
    });

    it("says the chat is loading when no response is running", () => {
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                canSend
                chatLoading
            />,
        );

        expect(
            screen.getByPlaceholderText("Loading this chat\u2026"),
        ).toBeDisabled();
    });

    it("keeps the permission copy when the reader may not write", () => {
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading
                canSend={false}
                chatLoading
            />,
        );

        expect(
            screen.getByPlaceholderText(
                "Viewing only \u2014 sending needs edit access",
            ),
        ).toBeDisabled();
    });

    it("does not submit on Enter while the chat is still loading", () => {
        const onSubmit = vi.fn();
        render(
            <ChatInput
                onSubmit={onSubmit}
                onCancel={vi.fn()}
                isLoading={false}
                canSend
                chatLoading
            />,
        );

        const textarea = screen.getByRole("combobox");
        expect(textarea).toBeDisabled();
        fireEvent.change(textarea, { target: { value: "second question" } });
        fireEvent.keyDown(textarea, { key: "Enter" });
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("does not submit on Enter when canSend is false", () => {
        const onSubmit = renderInput(false);
        const textarea = screen.getByRole("combobox");

        fireEvent.keyDown(textarea, { key: "Enter" });
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("ignores window file drops when canSend is false", () => {
        renderInput(false);

        const file = new File(["x"], "dropped.pdf", {
            type: "application/pdf",
        });
        const dataTransfer = {
            types: ["Files"],
            files: [file],
        } as unknown as DataTransfer;
        fireEvent.drop(window, { dataTransfer });

        expect(uploadProjectDocuments).not.toHaveBeenCalled();
    });

    it("ignores file drops while chat history is loading", () => {
        const ref = createRef<ChatInputHandle>();
        render(
            <ChatInput
                ref={ref}
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                canSend
                chatLoading
                projectId="p1"
            />,
        );

        const file = new File(["x"], "dropped.pdf", {
            type: "application/pdf",
        });
        const dataTransfer = {
            types: ["Files"],
            files: [file],
        } as unknown as DataTransfer;
        fireEvent.drop(window, { dataTransfer });
        ref.current?.addFiles([file]);

        expect(uploadProjectDocuments).not.toHaveBeenCalled();
    });

    it("stays neutral while the caller's standing is unknown", () => {
        // null is "not known yet", not "not allowed". The composer is closed
        // the same way, but accusing an owner of viewer status for the length
        // of a fetch — which is what every cold load did — is a wrong
        // statement, not a loading state.
        renderInput(null);

        const textarea = screen.getByPlaceholderText("Loading…");
        expect(textarea).toBeDisabled();
        expect(
            screen.queryByPlaceholderText(
                "Viewing only — sending needs edit access",
            ),
        ).toBeNull();
        expect(
            screen.getByRole("button", { name: "Send message" }),
        ).toBeDisabled();
    });

    it("does not submit on Enter while the standing is unknown", () => {
        const onSubmit = renderInput(null);
        const textarea = screen.getByRole("combobox");

        fireEvent.keyDown(textarea, { key: "Enter" });
        expect(onSubmit).not.toHaveBeenCalled();
    });

    it("keeps the default composer when canSend is omitted", () => {
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                projectId="p1"
            />,
        );

        expect(
            screen.getByPlaceholderText("How can I help?"),
        ).not.toBeDisabled();
        expect(
            screen.getByRole("button", { name: "Files & sources" }),
        ).toBeInTheDocument();
    });

    it("can attach a local drop without adding it to the project", async () => {
        vi.mocked(uploadStandaloneDocuments).mockResolvedValue([]);
        const ref = createRef<ChatInputHandle>();
        render(
            <ChatInput
                ref={ref}
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                projectId="p1"
                enableGlobalFileDrop={false}
                dropUploadsToProject={false}
            />,
        );
        const file = new File(["x"], "attachment.pdf", {
            type: "application/pdf",
        });

        fireEvent.drop(window, {
            dataTransfer: { types: ["Files"], files: [file] },
        });
        expect(uploadStandaloneDocuments).not.toHaveBeenCalled();

        ref.current?.addFiles([file]);

        await waitFor(() =>
            expect(uploadStandaloneDocuments).toHaveBeenCalledOnce(),
        );
        expect(uploadProjectDocuments).not.toHaveBeenCalled();
    });

    it("shows uploads as loading document pills side by side, and keeps the + menu ready", async () => {
        const finish: Array<() => void> = [];
        vi.mocked(uploadStandaloneDocuments).mockImplementation(
            () => new Promise((resolve) => finish.push(() => resolve([]))),
        );
        const ref = createRef<ChatInputHandle>();
        render(
            <ChatInput
                ref={ref}
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                enableGlobalFileDrop={false}
            />,
        );
        const pdf = (name: string) => new File(["x"], name, { type: "application/pdf" });

        act(() => ref.current?.addFiles([pdf("first.pdf")]));
        act(() => ref.current?.addFiles([pdf("second.pdf")]));

        const first = await screen.findByTitle("first.pdf · Uploading");
        const second = screen.getByTitle("second.pdf · Uploading");
        // One row with the attachments, not a stack of rows.
        expect(first.parentElement).toBe(second.parentElement);
        expect(first.parentElement).toHaveClass("flex-wrap");
        // The + keeps its icon and stays usable, and the picker stays enabled.
        const add = screen.getByRole("button", { name: "Files & sources" });
        expect(add).toBeEnabled();
        expect(add.querySelector(".animate-spin")).toBeNull();
        expect(screen.getByLabelText("Upload Documents")).toBeEnabled();

        // The first batch finishing clears only its own pill.
        await act(async () => finish[0]());
        expect(screen.queryByTitle("first.pdf · Uploading")).toBeNull();
        expect(screen.getByTitle("second.pdf · Uploading")).toBeInTheDocument();
        await act(async () => finish[1]());
        expect(screen.queryByTitle("second.pdf · Uploading")).toBeNull();
    });

    it("discards an upload that finishes after switching chats", async () => {
        let finishUpload!: (
            outcomes: Awaited<ReturnType<typeof uploadStandaloneDocuments>>,
        ) => void;
        vi.mocked(uploadStandaloneDocuments).mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finishUpload = resolve;
                }),
        );
        const ref = createRef<ChatInputHandle>();
        const view = (chatKey: string) => (
            <ChatInput
                ref={ref}
                chatKey={chatKey}
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                enableGlobalFileDrop={false}
                dropUploadsToProject={false}
            />
        );
        const { rerender } = render(view("chat-a"));
        const file = new File(["x"], "old-chat.pdf", {
            type: "application/pdf",
        });

        ref.current?.addFiles([file]);
        await waitFor(() =>
            expect(uploadStandaloneDocuments).toHaveBeenCalledOnce(),
        );
        rerender(view("chat-b"));
        await act(async () => {
            finishUpload([
                {
                    clientId: "upload-1",
                    filename: "old-chat.pdf",
                    status: "completed",
                    result: {
                        id: "old-document",
                        filename: "old-chat.pdf",
                    } as Document,
                    errorCode: null,
                },
            ]);
        });

        expect(screen.queryByText("old-chat.pdf")).toBeNull();
        expect(
            vi.mocked(AddDocumentsModal).mock.calls.at(-1)?.[0]
                .externalUploadedDocuments,
        ).toEqual([]);
    });

    it("discards an upload failure after switching chats", async () => {
        let failUpload!: (error: Error) => void;
        vi.mocked(uploadStandaloneDocuments).mockImplementationOnce(
            () =>
                new Promise((_resolve, reject) => {
                    failUpload = reject;
                }),
        );
        const ref = createRef<ChatInputHandle>();
        const view = (chatKey: string) => (
            <ChatInput
                ref={ref}
                chatKey={chatKey}
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                enableGlobalFileDrop={false}
                dropUploadsToProject={false}
            />
        );
        const { rerender } = render(view("chat-a"));

        ref.current?.addFiles(
            [new File(["x"], "old-chat.pdf", { type: "application/pdf" })],
        );
        await waitFor(() =>
            expect(uploadStandaloneDocuments).toHaveBeenCalledOnce(),
        );
        rerender(view("chat-b"));
        await act(async () => {
            failUpload(new Error("old chat upload failed"));
        });

        expect(screen.queryByText(/could not be uploaded/i)).toBeNull();
    });

    it("keeps picker attachments separate from the project just like dropped files", () => {
        render(
            <ChatInput
                onSubmit={vi.fn()}
                onCancel={vi.fn()}
                isLoading={false}
                projectId="p1"
                dropUploadsToProject={false}
            />,
        );

        const pickerProps = vi.mocked(AddDocumentsModal).mock.calls.at(-1)?.[0];
        expect(pickerProps?.projectId).toBeUndefined();
    });
});
