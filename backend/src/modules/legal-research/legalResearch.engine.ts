import { createLegalEngine, isServiceAuthConfigured, createServiceSession, loadPlacedonSession } from "../placedon/placedon.service";
import type { EngineSession } from "../../lib/legalEnginePort";

export async function requireEngine(userId: string) {
  let session: EngineSession | null = null;
  if (isServiceAuthConfigured()) {
    session = createServiceSession(userId);
  } else {
    const legacy = await loadPlacedonSession(userId);
    if (legacy) session = legacy;
  }
  if (!session) return { ok: false as const, code: "placedon_not_connected" as const };
  return { ok: true as const, session, engine: createLegalEngine(process.env) };
}

export function handleEngineError(err: unknown, res: { status: (s: number) => { json: (b: unknown) => void } }, fallbackCode: string) {
  if (err && typeof err === "object" && "engineResult" in err) {
    const engineErr = (err as { engineResult: { code: string; message: string } }).engineResult;
    res.status(501).json({ code: engineErr.code, detail: engineErr.message });
    return;
  }
  res.status(503).json({ code: fallbackCode, detail: "Request could not be completed. Try again later." });
}
