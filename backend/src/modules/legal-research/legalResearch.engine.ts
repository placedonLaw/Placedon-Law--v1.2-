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
  return { ok: true as const, session, engine: createLegalEngine({ PLACEDON_API_URL: process.env.PLACEDON_API_URL } as NodeJS.ProcessEnv) };
}

export function engineErrorResponse(err: unknown, fallbackCode: string): { status: number; body: { code: string; detail: string } } {
  if (err && typeof err === "object" && "engineResult" in err) {
    const engineErr = (err as { engineResult: { code: string; message: string } }).engineResult;
    return { status: 501, body: { code: engineErr.code, detail: engineErr.message } };
  }
  return { status: 503, body: { code: fallbackCode, detail: "Request could not be completed. Try again later." } };
}
