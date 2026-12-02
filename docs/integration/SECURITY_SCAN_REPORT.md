# Placedon Integration — Security Scan Report

**Date:** 2026-12-03  
**Branch:** `feat/unified-service-auth`  
**Scope:** All Placedon integration code (`src/modules/placedon/`, `src/modules/legal-research/`, `src/lib/serviceAuth.ts`, migrations)

## Summary

**0 CRITICAL | 0 HIGH | 2 MEDIUM | 3 LOW**

No blocking security issues found. The integration follows defense-in-depth: HMAC-SHA256 with timing-safe compare, server-owned auth headers, fail-closed error handling, bounded response bodies, and RLS policies.

---

## Findings

### MEDIUM-1: Same-file re-export used as local binding (FIXED)

**File:** `src/modules/placedon/placedon.service.ts`  
**Status:** Fixed in commit `471ecdb3`

`isServiceAuthConfigured` and `createServiceSession` were only re-exported, not imported — ESM re-exports don't create local bindings. `resolveAuthHeaders` called undefined functions. In production this would skip service auth and fall through to legacy session lookup, which may or may not resolve.

**Risk:** Auth bypass if legacy session also fails (returns `configured: false` instead of enforcing auth).  
**Fix:** Added explicit import alongside the re-export.

### MEDIUM-2: Cleanup function uses SECURITY DEFINER without REVOKE EXECUTE

**File:** `backend/migrations/20261203_02_placedon_session_cleanup.sql`

`cleanup_expired_placedon_sessions` is `SECURITY DEFINER` (runs as owner, bypasses RLS). The function is only callable by service_role (via worker), but there's no explicit `REVOKE EXECUTE ON FUNCTION ... FROM PUBLIC` to prevent other roles from invoking it if granted broader privileges later.

**Risk:** LOW in practice (function only deletes expired sessions, and authenticated/anon are already revoked from the tables). But defense-in-depth says lock it down.  
**Recommendation:** Add `REVOKE EXECUTE ON FUNCTION cleanup_expired_placedon_sessions FROM PUBLIC;` after the function definition.

### LOW-1: Error responses are safe but uniform

All Placedon routes return generic error messages (`"placedon_unavailable"`, `"Request could not be completed. Try again later."`) — no internal details leak. The catch blocks in `placedon.service.ts` explicitly discard error context. This is correct.

### LOW-2: PLACEDON_API_URL validated but not pinned

`integrationConfig` validates protocol (HTTPS required in production, HTTP only for localhost/Docker in dev/test) and rejects credentials in URLs. However, it does not pin to a specific set of allowed hostnames. Any HTTPS URL is accepted.

**Risk:** Minimal — the URL comes from server env vars (not user input), and the env var surface is documented. An attacker would need env var write access, at which point they already have the system.

### LOW-3: No rate limiting on Placedon-specific routes

The main app applies rate limiting to auth endpoints, but Placedon routes (`/placedon/*`, `/legal-research/*`) inherit only the global rate limiter. High-volume abuse could amplify load on the Python gateway.

**Recommendation:** Add route-level rate limiting when moving to production.

---

## Positive Findings

| Area | Status |
|------|--------|
| No hardcoded secrets | PASS — all keys from env vars |
| HMAC uses `timingSafeEqual` | PASS — no timing attacks |
| Token field validation | PASS — rejects `.` and >128 chars |
| Token expiry + clock skew | PASS — 5-min TTL, 30s skew tolerance |
| Response body size bounded | PASS — 256KB source picker, 2MB research |
| Error messages generic | PASS — no stack traces or internal details |
| No `eval`/`innerHTML` in Placedon code | PASS |
| No user-controlled URLs in fetch | PASS — all from env `PLACEDON_API_URL` |
| SQL via Supabase client (parameterized) | PASS — no raw SQL |
| RLS policies scope to `auth.uid()` | PASS — 8 policies on 2 tables |
| `redirect: "error"` on all gateway fetches | PASS — no open redirect |
| Input validation via Zod schemas | PASS — all route inputs validated |
