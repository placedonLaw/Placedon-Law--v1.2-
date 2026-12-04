# Phase 3 — Identity Contract

Date: 2026-12-02

## Overview

Mike is the sole identity provider. Users authenticate once via Supabase (JWT).
On first legal action, `connectPlacedonUser` exchanges the user's Placedon
credentials for a session token stored AES-GCM encrypted in Mike's database.
All subsequent LegalEnginePort calls pass this session; the adapter attaches it
as a Bearer header. Mike code never inspects the token contents.

## Session Lifecycle

| Step | Function | Location |
|------|----------|----------|
| Connect | `connectPlacedonUser(userId, email, password)` | `placedon.service.ts` |
| Load | `loadPlacedonSession(userId)` | `placedon.store.ts` via facade |
| Disconnect | `disconnectPlacedonUser(userId)` | `placedon.service.ts` |
| Auto-expire | `loadPlacedonSession` checks `expires_at`, deletes if past | `placedon.store.ts` |

## Security Properties

1. **AES-GCM encryption** — session token encrypted with separate IV and auth tag
2. **Expiry enforcement** — load checks `expires_at`; expired sessions auto-deleted
3. **Revocation on failure** — if connect flow fails after obtaining token, best-effort revoke
4. **User-bound sessions** — keyed on Mike `userId`, one session per user (upsert)
5. **Password never persisted** — used only during connect, never stored
6. **Identity verification** — connect calls both `/v2/auth/login` AND `/v2/auth/me` to cross-check actor/tenant

## EngineSession Bridge

`PlacedonSession` (from `placedon.store`) structurally satisfies `EngineSession`
(from `lib/legalEnginePort`). The engine adapter accepts `EngineSession` which
requires only `{ token, actorId, tenantId }`. Callers load a `PlacedonSession`
via `loadPlacedonSession` and pass it directly to `engine.ask(session, ...)`.

## Facade Exports

The `placedon.service.ts` facade now exports:
- `loadPlacedonSession` — for engine port callers
- `createLegalEngine` — the HTTP adapter
- `PlacedonSession` (type) — for type annotations
- `connectPlacedonUser`, `disconnectPlacedonUser` — lifecycle
- `reservePlacedonTurn`, `updatePlacedonTurn` — turn tracking

## Status

IMPLEMENTED — all identity flow code exists and is tested. Phase 3 formalizes
the contract and exports `loadPlacedonSession` for engine port consumers.
