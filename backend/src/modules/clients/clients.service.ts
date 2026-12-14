import type { Db } from "../../lib/supabase";
import type { ServiceResult } from "../../lib/serviceResult";
import { getOrgRole } from "../../lib/access";
import { isPersonalOrg } from "../../lib/personalOrgs";
import { recordAudit } from "../../lib/audit";

export interface Client {
  id: string;
  org_id: string;
  name: string;
  client_number: string | null;
  industry: string | null;
  jurisdiction: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export async function listClients(
  db: Db,
  orgId: string,
  userId: string,
): Promise<ServiceResult<Client[]>> {
  const role = await getOrgRole(userId, orgId, db);
  if (!role || (await isPersonalOrg(db, orgId)))
    return { ok: false, kind: "forbidden", detail: "Not a member of this organization." };

  const { data, error } = await db
    .from("clients")
    .select("*")
    .eq("org_id", orgId)
    .order("name");
  if (error) return { ok: false, kind: "error", error };
  return { ok: true, data: data as Client[] };
}

export async function getClient(
  db: Db,
  clientId: string,
  userId: string,
): Promise<ServiceResult<Client>> {
  const { data, error } = await db
    .from("clients")
    .select("*")
    .eq("id", clientId)
    .single();
  if (error || !data) return { ok: false, kind: "not_found", detail: "Client not found." };
  const client = data as Client;

  const role = await getOrgRole(userId, client.org_id, db);
  if (!role) return { ok: false, kind: "forbidden", detail: "Not a member of this organization." };
  return { ok: true, data: client };
}

export async function createClient(
  db: Db,
  orgId: string,
  userId: string,
  body: { name: string; client_number?: string; industry?: string; jurisdiction?: string; notes?: string },
): Promise<ServiceResult<Client>> {
  const role = await getOrgRole(userId, orgId, db);
  if (!role || (await isPersonalOrg(db, orgId)))
    return { ok: false, kind: "forbidden", detail: "Not a member of this organization." };
  if (!["owner", "admin"].includes(role))
    return { ok: false, kind: "forbidden", detail: "Only owners and admins can manage clients." };

  if (!body.name?.trim())
    return { ok: false, kind: "validation", detail: "name is required" };

  const { data, error } = await db
    .from("clients")
    .insert({
      org_id: orgId,
      name: body.name.trim(),
      client_number: body.client_number?.trim() || null,
      industry: body.industry?.trim() || null,
      jurisdiction: body.jurisdiction?.trim() || null,
      notes: body.notes?.trim() || null,
      created_by: userId,
    })
    .select("*")
    .single();
  if (error) return { ok: false, kind: "error", error };
  const client = data as Client;

  await recordAudit(db, {
    userId,
    orgId,
    action: "client.created",
    title: client.name,
    detail: { client_id: client.id },
  });

  return { ok: true, data: client };
}

export async function updateClient(
  db: Db,
  clientId: string,
  userId: string,
  body: Partial<{ name: string; client_number: string; industry: string; jurisdiction: string; notes: string }>,
): Promise<ServiceResult<Client>> {
  const existing = await getClient(db, clientId, userId);
  if (!existing.ok) return existing;

  const role = await getOrgRole(userId, existing.data.org_id, db);
  if (!role || !["owner", "admin"].includes(role))
    return { ok: false, kind: "forbidden", detail: "Only owners and admins can manage clients." };

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if ("name" in body) {
    if (!body.name?.trim()) return { ok: false, kind: "validation", detail: "name cannot be empty" };
    updates.name = body.name.trim();
  }
  if ("client_number" in body) updates.client_number = body.client_number?.trim() || null;
  if ("industry" in body) updates.industry = body.industry?.trim() || null;
  if ("jurisdiction" in body) updates.jurisdiction = body.jurisdiction?.trim() || null;
  if ("notes" in body) updates.notes = body.notes?.trim() || null;

  const { data, error } = await db
    .from("clients")
    .update(updates)
    .eq("id", clientId)
    .select("*")
    .single();
  if (error || !data) return { ok: false, kind: "error", error };
  const client = data as Client;

  await recordAudit(db, {
    userId,
    orgId: client.org_id,
    action: "client.updated",
    title: client.name,
    detail: { client_id: client.id, fields: Object.keys(updates).filter(k => k !== "updated_at") },
  });

  return { ok: true, data: client };
}

export async function deleteClient(
  db: Db,
  clientId: string,
  userId: string,
): Promise<ServiceResult<void>> {
  const existing = await getClient(db, clientId, userId);
  if (!existing.ok) return existing;

  const role = await getOrgRole(userId, existing.data.org_id, db);
  if (!role || role !== "owner")
    return { ok: false, kind: "forbidden", detail: "Only organization owners can delete clients." };

  const { count } = await db
    .from("projects")
    .select("id", { count: "exact", head: true })
    .eq("client_id", clientId);
  if (count && count > 0)
    return {
      ok: false,
      kind: "conflict",
      detail: `Cannot delete client: ${count} matter(s) still reference it.`,
    };

  const { error } = await db.from("clients").delete().eq("id", clientId);
  if (error) return { ok: false, kind: "error", error };

  await recordAudit(db, {
    userId,
    orgId: existing.data.org_id,
    action: "client.deleted",
    title: existing.data.name,
    detail: { client_id: clientId },
  });

  return { ok: true, data: undefined };
}
