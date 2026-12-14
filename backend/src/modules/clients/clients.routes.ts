import { Router } from "express";
import { requireAuth } from "../../middleware/auth";
import { asyncRoute, routerErrorHandler } from "../../middleware/asyncRoute";
import { createServerSupabase } from "../../lib/supabase";
import { sendServiceFailure } from "../../lib/serviceResult";
import {
  listClients,
  getClient,
  createClient,
  updateClient,
  deleteClient,
} from "./clients.service";

export const clientsRouter = Router();

clientsRouter.use(requireAuth);

clientsRouter.get(
  "/org/:orgId",
  asyncRoute(async (req, res) => {
    const db = createServerSupabase();
    const result = await listClients(db, req.params.orgId, res.locals.userId);
    if (!result.ok) return sendServiceFailure(res, result);
    res.json(result.data);
  }),
);

clientsRouter.get(
  "/:id",
  asyncRoute(async (req, res) => {
    const db = createServerSupabase();
    const result = await getClient(db, req.params.id, res.locals.userId);
    if (!result.ok) return sendServiceFailure(res, result);
    res.json(result.data);
  }),
);

clientsRouter.post(
  "/org/:orgId",
  asyncRoute(async (req, res) => {
    const db = createServerSupabase();
    const result = await createClient(db, req.params.orgId, res.locals.userId, req.body);
    if (!result.ok) return sendServiceFailure(res, result);
    res.status(201).json(result.data);
  }),
);

clientsRouter.patch(
  "/:id",
  asyncRoute(async (req, res) => {
    const db = createServerSupabase();
    const result = await updateClient(db, req.params.id, res.locals.userId, req.body);
    if (!result.ok) return sendServiceFailure(res, result);
    res.json(result.data);
  }),
);

clientsRouter.delete(
  "/:id",
  asyncRoute(async (req, res) => {
    const db = createServerSupabase();
    const result = await deleteClient(db, req.params.id, res.locals.userId);
    if (!result.ok) return sendServiceFailure(res, result);
    res.status(204).end();
  }),
);

clientsRouter.use(routerErrorHandler);
