import { Router } from "express";
import { z } from "zod";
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

const uuidParam = z.string().uuid();

const createClientSchema = z.object({
  name: z.string().min(1).max(300),
  client_number: z.string().max(100).optional(),
  industry: z.string().max(200).optional(),
  jurisdiction: z.string().max(200).optional(),
  notes: z.string().max(5000).optional(),
}).strict();

const updateClientSchema = z.object({
  name: z.string().min(1).max(300).optional(),
  client_number: z.string().max(100).optional(),
  industry: z.string().max(200).optional(),
  jurisdiction: z.string().max(200).optional(),
  notes: z.string().max(5000).optional(),
}).strict();

export const clientsRouter = Router();

clientsRouter.use(requireAuth);

clientsRouter.get(
  "/org/:orgId",
  asyncRoute(async (req, res) => {
    const orgId = uuidParam.safeParse(req.params.orgId);
    if (!orgId.success) return res.status(400).json({ detail: "Invalid orgId." });
    const db = createServerSupabase();
    const result = await listClients(db, orgId.data, res.locals.userId);
    if (!result.ok) return sendServiceFailure(res, result);
    res.json(result.data);
  }),
);

clientsRouter.get(
  "/:id",
  asyncRoute(async (req, res) => {
    const id = uuidParam.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ detail: "Invalid client ID." });
    const db = createServerSupabase();
    const result = await getClient(db, id.data, res.locals.userId);
    if (!result.ok) return sendServiceFailure(res, result);
    res.json(result.data);
  }),
);

clientsRouter.post(
  "/org/:orgId",
  asyncRoute(async (req, res) => {
    const orgId = uuidParam.safeParse(req.params.orgId);
    if (!orgId.success) return res.status(400).json({ detail: "Invalid orgId." });
    const body = createClientSchema.safeParse(req.body);
    if (!body.success)
      return res.status(400).json({ detail: body.error.issues[0]?.message ?? "Invalid input." });
    const db = createServerSupabase();
    const result = await createClient(db, orgId.data, res.locals.userId, body.data);
    if (!result.ok) return sendServiceFailure(res, result);
    res.status(201).json(result.data);
  }),
);

clientsRouter.patch(
  "/:id",
  asyncRoute(async (req, res) => {
    const id = uuidParam.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ detail: "Invalid client ID." });
    const body = updateClientSchema.safeParse(req.body);
    if (!body.success)
      return res.status(400).json({ detail: body.error.issues[0]?.message ?? "Invalid input." });
    const db = createServerSupabase();
    const result = await updateClient(db, id.data, res.locals.userId, body.data);
    if (!result.ok) return sendServiceFailure(res, result);
    res.json(result.data);
  }),
);

clientsRouter.delete(
  "/:id",
  asyncRoute(async (req, res) => {
    const id = uuidParam.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ detail: "Invalid client ID." });
    const db = createServerSupabase();
    const result = await deleteClient(db, id.data, res.locals.userId);
    if (!result.ok) return sendServiceFailure(res, result);
    res.status(204).end();
  }),
);

clientsRouter.use(routerErrorHandler);
