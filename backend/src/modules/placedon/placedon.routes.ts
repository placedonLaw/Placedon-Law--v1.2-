import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { asyncRoute, routerErrorHandler } from "../../middleware/asyncRoute";
import { requireAuth } from "../../middleware/auth";
import { createServerSupabase } from "../../lib/supabase";
import { can } from "../../lib/permissions";
import { getAccessibleChat } from "../chat/chat.service";
import { getPlacedonTurnByConversationId, getPlacedonTurnByRunId, listPlacedonTurns, reservePlacedonTurn, updatePlacedonTurn } from "./placedon.store";
import {
  connectPlacedonUser,
  disconnectPlacedonUser,
  getPlacedonConversation,
  getPlacedonRun,
  listPlacedonSources,
  placedonConnectionStatus,
  placedonIntegrationStatus,
  sendPlacedonConversation,
} from "./placedon.service";

export const placedonRouter = Router();

// Placedon's credential endpoint is account-sensitive. Bound failed attempts
// per authenticated Mike user in addition to Placedon's own login lockout.
const placedonConnectLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (_req, res) => `user:${String(res.locals.userId ?? "unknown")}`,
  message: {
    code: "rate_limited",
    detail: "Too many Placedon connection attempts. Wait a while, then try again.",
  },
});
const placedonSendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (_req, res) => `user:${String(res.locals.userId ?? "unknown")}`,
  message: {
    code: "rate_limited",
    detail: "Too many research requests. Wait a while, then try again.",
  },
});

function legalTurnStatus(result: Record<string, unknown>) {
  if (typeof result.run_id === "string" && result.run_id.length > 0) return "QUEUED" as const;
  const envelope = result.envelope;
  if (envelope && typeof envelope === "object" && !Array.isArray(envelope)) {
    const status = (envelope as Record<string, unknown>).status;
    if (typeof status === "string" && status.toUpperCase() === "VERIFIED") return "ANSWERED" as const;
    if (typeof status === "string" && ["ANSWERED", "PARTIAL", "NEEDS_LAWYER", "ABSTAINED", "UNANSWERED"].includes(status.toUpperCase())) {
      return status.toUpperCase() as "ANSWERED" | "PARTIAL" | "NEEDS_LAWYER" | "ABSTAINED" | "UNANSWERED";
    }
  }
  return "UNANSWERED" as const;
}

type TerminalTurnStatus = "ANSWERED" | "PARTIAL" | "NEEDS_LAWYER" | "ABSTAINED" | "UNANSWERED" | "FAILED" | "CANCELLED" | "COMPLETED";

function explicitLegalOutcomeStatus(value: unknown): TerminalTurnStatus | null {
  if (typeof value !== "string") return null;
  const status = value.toUpperCase();
  if (status === "VERIFIED") return "ANSWERED";
  if (["ANSWERED", "PARTIAL", "NEEDS_LAWYER", "ABSTAINED", "UNANSWERED"].includes(status)) {
    return status as Exclude<TerminalTurnStatus, "FAILED" | "COMPLETED">;
  }
  return null;
}

function terminalRunTurnStatus(run: Record<string, unknown>): TerminalTurnStatus | null {
  if (typeof run.status !== "string") return null;
  const runStatus = run.status.toUpperCase();
  if (["FAILED", "ERROR"].includes(runStatus)) return "FAILED";
  if (["CANCELLED", "CANCELED"].includes(runStatus)) return "CANCELLED";

  const result = run.result;
  if (result && typeof result === "object" && !Array.isArray(result)) {
    const resultRecord = result as Record<string, unknown>;
    const executionStatus = typeof resultRecord.status === "string" ? resultRecord.status.toUpperCase() : "";
    if (["FAILED", "ERROR"].includes(executionStatus)) return "FAILED";
    if (["CANCELLED", "CANCELED"].includes(executionStatus)) return "CANCELLED";
    const envelope = resultRecord.envelope;
    const envelopeStatus = envelope && typeof envelope === "object" && !Array.isArray(envelope)
      ? explicitLegalOutcomeStatus((envelope as Record<string, unknown>).status)
      : null;
    const resultStatus = explicitLegalOutcomeStatus(resultRecord.status);
    if (envelopeStatus ?? resultStatus) return envelopeStatus ?? resultStatus;
  }

  const runOutcome = explicitLegalOutcomeStatus(runStatus);
  if (runOutcome) return runOutcome;
  if (["COMPLETED", "COMPLETE", "SUCCEEDED", "SUCCESS", "DONE"].includes(runStatus)) return "COMPLETED";
  return null;
}

function boundedUpstreamId(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= 128 ? value : null;
}

async function accessibleChatForPlacedon(
  chatId: string,
  userId: string,
  userEmail: string | undefined,
) {
  const access = await getAccessibleChat(createServerSupabase(), { chatId, userId, userEmail });
  if (!access.ok) return { ok: false as const, status: 404 };
  return { ok: true as const, access };
}

placedonRouter.get("/status", requireAuth, (_req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.json(placedonIntegrationStatus());
});

placedonRouter.get(
  "/connection",
  requireAuth,
  asyncRoute(async (_req, res) => {
    const userId = res.locals.userId as string;
    const connection = await placedonConnectionStatus(userId);
    res.setHeader("Cache-Control", "private, no-store");
    res.json(connection);
  }),
);

placedonRouter.post(
  "/connect",
  requireAuth,
  placedonConnectLimiter,
  asyncRoute(async (req, res) => {
    const parsed = z.object({
      email: z.string().trim().email().max(320),
      password: z.string().min(1).max(1_024),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: "invalid_request", detail: "Enter a valid Placedon email and password." });
      return;
    }
    try {
      const result = await connectPlacedonUser(
        res.locals.userId as string,
        parsed.data.email,
        parsed.data.password,
      );
      res.setHeader("Cache-Control", "private, no-store");
      res.json(result);
    } catch {
      res.status(503).json({
        code: "placedon_connection_failed",
        detail: "Placedon could not verify this connection. Check the credentials and service availability, then try again.",
        ...(typeof res.locals.requestId === "string" ? { request_id: res.locals.requestId } : {}),
      });
    }
  }),
);

placedonRouter.delete(
  "/connection",
  requireAuth,
  asyncRoute(async (_req, res) => {
    try {
      const result = await disconnectPlacedonUser(res.locals.userId as string);
      res.setHeader("Cache-Control", "private, no-store");
      res.json({
        ...result,
        ...(result.upstreamRevoked ? {} : { detail: "Disconnected in Mike. Placedon could not confirm revocation; its session will expire automatically." }),
      });
    } catch {
      res.status(503).json({ code: "placedon_disconnect_failed", detail: "The Placedon connection could not be removed. Try again." });
    }
  }),
);

placedonRouter.post(
  "/conversation/send",
  requireAuth,
  placedonSendLimiter,
  asyncRoute(async (req, res) => {
    const parsed = z.object({
      text: z.string().trim().min(1).max(8_000),
      request_id: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/),
      chat_id: z.string().uuid(),
      conversation_id: z.string().min(1).max(128).optional(),
      as_of: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      sources: z.array(z.string().min(1).max(128)).max(30).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: "invalid_request", detail: "Check the question and research settings, then try again." });
      return;
    }
    try {
      const userId = res.locals.userId as string;
      const chatId = parsed.data.chat_id;
      const chat = await accessibleChatForPlacedon(
        chatId,
        userId,
        res.locals.userEmail as string | undefined,
      );
      if (!chat.ok) {
        res.status(chat.status).json({ code: "chat_not_found", detail: "Chat not found." });
        return;
      }
      if (!can(chat.access.projectRole, "content.edit")) {
        res.status(403).json({ code: "chat_read_only", detail: "You do not have permission to ask in this chat." });
        return;
      }

      const reservation = await reservePlacedonTurn(userId, chatId, parsed.data.request_id);
      if (!reservation.created) {
        res.setHeader("Cache-Control", "private, no-store");
        res.status(["SENDING", "OUTCOME_UNKNOWN"].includes(reservation.turn.status) ? 202 : 200).json({
          turn: reservation.turn,
          replay: true,
          ...(reservation.turn.status === "SENDING" || reservation.turn.status === "OUTCOME_UNKNOWN"
            ? { detail: "This request may already have reached Placedon. It was not sent again; check the turn status or start a new attempt." }
            : {}),
        });
        return;
      }

      const upstreamResult = await sendPlacedonConversation(
        userId,
        {
          text: parsed.data.text,
          requestId: parsed.data.request_id,
          ...(parsed.data.conversation_id ? { conversationId: parsed.data.conversation_id } : {}),
          ...(parsed.data.as_of ? { asOf: parsed.data.as_of } : {}),
          ...(parsed.data.sources ? { sources: parsed.data.sources } : {}),
        },
        process.env,
        fetch,
        typeof res.locals.requestId === "string" ? res.locals.requestId : undefined,
      );
      const status = legalTurnStatus(upstreamResult);
      await updatePlacedonTurn(userId, chatId, parsed.data.request_id, {
        status,
        placedon_conversation_id: boundedUpstreamId(upstreamResult.conversation_id),
        placedon_message_id: boundedUpstreamId(upstreamResult.message_id),
        placedon_run_id: boundedUpstreamId(upstreamResult.run_id),
      });
      res.setHeader("Cache-Control", "private, no-store");
      res.json({
        turn: { ...reservation.turn, status, placedon_conversation_id: boundedUpstreamId(upstreamResult.conversation_id), placedon_message_id: boundedUpstreamId(upstreamResult.message_id), placedon_run_id: boundedUpstreamId(upstreamResult.run_id) },
        result: upstreamResult,
      });
    } catch {
      // Once a request is reserved, a transport error is ambiguous: Placedon
      // may have accepted it even if Mike did not receive the response. Lock
      // this request ID to prevent accidental duplicate legal work.
      try {
        const userId = res.locals.userId as string;
        const chatId = typeof req.body?.chat_id === "string" ? req.body.chat_id : "";
        const requestId = typeof req.body?.request_id === "string" ? req.body.request_id : "";
        if (chatId && requestId) await updatePlacedonTurn(userId, chatId, requestId, { status: "OUTCOME_UNKNOWN" });
      } catch {
        // The primary response remains a generic transport failure.
      }
      res.status(503).json({
        code: "placedon_unavailable",
        detail: "Placedon could not complete this research request. No legal answer was returned. Try again later.",
        ...(typeof res.locals.requestId === "string" ? { request_id: res.locals.requestId } : {}),
      });
    }
  }),
);

placedonRouter.get(
  "/chats/:chatId/turns",
  requireAuth,
  asyncRoute(async (req, res) => {
    const parsed = z.string().uuid().safeParse(req.params.chatId);
    if (!parsed.success) {
      res.status(400).json({ code: "invalid_request", detail: "The chat ID is invalid." });
      return;
    }
    const userId = res.locals.userId as string;
    const chat = await accessibleChatForPlacedon(
      parsed.data,
      userId,
      res.locals.userEmail as string | undefined,
    );
    if (!chat.ok) {
      res.status(chat.status).json({ code: "chat_not_found", detail: "Chat not found." });
      return;
    }
    const turns = await listPlacedonTurns(userId, parsed.data);
    res.setHeader("Cache-Control", "private, no-store");
    res.json({ turns });
  }),
);

placedonRouter.get(
  "/conversation/:conversationId",
  requireAuth,
  asyncRoute(async (req, res) => {
    const parsed = z.string().min(8).max(128).regex(/^[A-Za-z0-9_-]+$/).safeParse(req.params.conversationId);
    if (!parsed.success) {
      res.status(400).json({ code: "invalid_request", detail: "The conversation ID is invalid." });
      return;
    }
    try {
      const userId = res.locals.userId as string;
      const turn = await getPlacedonTurnByConversationId(userId, parsed.data);
      if (!turn) {
        res.status(404).json({ code: "placedon_conversation_not_found", detail: "Placedon conversation not found." });
        return;
      }
      const result = await getPlacedonConversation(
        userId,
        parsed.data,
        process.env,
        fetch,
        typeof res.locals.requestId === "string" ? res.locals.requestId : undefined,
      );
      res.setHeader("Cache-Control", "private, no-store");
      res.json(result);
    } catch {
      res.status(503).json({ code: "placedon_unavailable", detail: "This Placedon conversation could not be loaded." });
    }
  }),
);

placedonRouter.get(
  "/runs/:runId",
  requireAuth,
  asyncRoute(async (req, res) => {
    const parsed = z.string().min(8).max(128).regex(/^[A-Za-z0-9_-]+$/).safeParse(req.params.runId);
    if (!parsed.success) {
      res.status(400).json({ code: "invalid_request", detail: "The run ID is invalid." });
      return;
    }
    try {
      const userId = res.locals.userId as string;
      const turn = await getPlacedonTurnByRunId(userId, parsed.data);
      if (!turn) {
        res.status(404).json({ code: "placedon_run_not_found", detail: "Placedon run not found." });
        return;
      }
      const result = await getPlacedonRun(
        userId,
        parsed.data,
        process.env,
        fetch,
        typeof res.locals.requestId === "string" ? res.locals.requestId : undefined,
      );
      const terminalStatus = terminalRunTurnStatus(result);
      if (terminalStatus) {
        await updatePlacedonTurn(userId, turn.chat_id, turn.request_id, { status: terminalStatus });
      }
      res.setHeader("Cache-Control", "private, no-store");
      res.json(result);
    } catch {
      res.status(503).json({ code: "placedon_unavailable", detail: "This Placedon research run could not be loaded." });
    }
  }),
);

placedonRouter.get(
  "/sources",
  requireAuth,
    asyncRoute(async (_req, res) => {
    try {
        const userId = res.locals.userId as string;
      const requestId =
        typeof res.locals.requestId === "string" ? res.locals.requestId : undefined;
        const result = await listPlacedonSources(userId, process.env, fetch, requestId);
      res.setHeader("Cache-Control", "private, no-store");
      res.json(result);
    } catch {
      res.status(503).json({
        code: "placedon_unavailable",
        detail: "Placedon sources could not be loaded. Try again later.",
        ...(typeof res.locals.requestId === "string"
          ? { request_id: res.locals.requestId }
          : {}),
      });
    }
  }),
);

placedonRouter.use(routerErrorHandler("[placedon]"));
