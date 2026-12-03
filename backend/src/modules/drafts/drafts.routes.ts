import { Router } from "express";
import { requireAuth } from "../../middleware/auth";
import { asyncRoute, routerErrorHandler } from "../../middleware/asyncRoute";
import { createServerSupabase } from "../../lib/supabase";
import { parsePaginationQuery } from "../../lib/pagination";
import { sendInternalError } from "../../lib/httpError";
import { listDrafts } from "./drafts.service";

export const draftsRouter = Router();

draftsRouter.get("/", requireAuth, asyncRoute(async (req, res) => {
  const result = await listDrafts(
    createServerSupabase(),
    res.locals.userId as string,
    parsePaginationQuery(req.query as Record<string, unknown>),
  );
  if (!result.ok) return void sendInternalError(res, result.error);
  res.json(result.data);
}));

draftsRouter.use(routerErrorHandler("[drafts]"));
