import type { Db, DbJob } from "../../lib/dbq/types";

export async function handlePlacedonSessionCleanup(db: Db, _job: DbJob): Promise<Record<string, unknown>> {
  const { data, error } = await db.rpc("cleanup_expired_placedon_sessions", { batch_size: 1000 });
  if (error) throw new Error(`[placedon.cleanup_sessions] ${error.message}`, { cause: error });
  return { deleted: data ?? 0 };
}
