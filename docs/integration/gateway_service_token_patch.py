"""
Service-token verification overlay for the Python gateway.

Drop-in module: import and call `verify_service_token(bearer, secret)` from
gateway/app.py's `_principal()` BEFORE the existing KeyStore.resolve path.
If verification succeeds the returned Principal carries the per-request
actor_id and tenant_id from the Express service token — no fixed service key.

This file lives in docs/integration/ as a reference patch. Apply it to the
gateway repo when deploying unified auth.
"""

import hashlib
import hmac
import time
from dataclasses import dataclass
from typing import Optional

TOKEN_VERSION = "s1"
MAX_CLOCK_SKEW_S = 30


@dataclass(frozen=True)
class ServiceTokenClaims:
    actor_id: str
    tenant_id: str
    iat: int
    exp: int


def verify_service_token(
    bearer: str,
    secret: str,
    now: Optional[float] = None,
) -> Optional[ServiceTokenClaims]:
    """Verify an s1 HMAC-SHA256 service token.

    Returns claims on success, None on any failure.
    """
    parts = bearer.split(".")
    if len(parts) != 6 or parts[0] != TOKEN_VERSION:
        return None

    _, actor_id, tenant_id, iat_s, exp_s, sig = parts

    try:
        iat = int(iat_s)
        exp = int(exp_s)
    except ValueError:
        return None

    now_s = int(now or time.time())
    if now_s > exp + MAX_CLOCK_SKEW_S:
        return None
    if now_s < iat - MAX_CLOCK_SKEW_S:
        return None

    payload = f"{TOKEN_VERSION}.{actor_id}.{tenant_id}.{iat}.{exp}"
    expected = hmac.new(
        secret.encode(), payload.encode(), hashlib.sha256
    ).digest()

    # base64url decode the signature from the token
    import base64

    sig_padded = sig + "=" * (-len(sig) % 4)
    try:
        sig_bytes = base64.urlsafe_b64decode(sig_padded)
    except Exception:
        return None

    if not hmac.compare_digest(sig_bytes, expected):
        return None

    return ServiceTokenClaims(
        actor_id=actor_id,
        tenant_id=tenant_id,
        iat=iat,
        exp=exp,
    )
