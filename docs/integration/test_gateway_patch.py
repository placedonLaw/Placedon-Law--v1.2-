"""Tests for gateway_service_token_patch.py — proves Python verifier matches TypeScript signer."""

import base64
import hashlib
import hmac as hmac_mod
import time
import sys
import os

sys.path.insert(0, os.path.dirname(__file__))
from gateway_service_token_patch import verify_service_token

SECRET = "test-secret-32-chars-minimum-pad!"


def _make_token(actor_id, tenant_id, secret=SECRET, iat=None, exp=None):
    """Generate a token using the same algorithm as TypeScript serviceAuth.ts."""
    iat = iat or int(time.time())
    exp = exp or (iat + 300)
    payload = f"s1.{actor_id}.{tenant_id}.{iat}.{exp}"
    sig = hmac_mod.new(secret.encode(), payload.encode(), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).rstrip(b"=").decode()
    return f"{payload}.{sig_b64}"


def test_valid_token():
    token = _make_token("user-alpha", "tenant-one")
    result = verify_service_token(token, SECRET)
    assert result is not None, "valid token should verify"
    assert result.actor_id == "user-alpha"
    assert result.tenant_id == "tenant-one"


def test_expired_token():
    old = int(time.time()) - 600
    token = _make_token("user-alpha", "tenant-one", iat=old, exp=old + 300)
    result = verify_service_token(token, SECRET)
    assert result is None, "expired token should be rejected"


def test_tampered_actor():
    token = _make_token("user-alpha", "tenant-one")
    parts = token.split(".")
    parts[1] = "user-EVIL"
    tampered = ".".join(parts)
    result = verify_service_token(tampered, SECRET)
    assert result is None, "tampered actor should be rejected"


def test_wrong_secret():
    token = _make_token("user-alpha", "tenant-one")
    result = verify_service_token(token, "wrong-secret-but-at-least-32-chars!")
    assert result is None, "wrong secret should be rejected"


def test_malformed_token():
    assert verify_service_token("garbage", SECRET) is None
    assert verify_service_token("s1.a.b.c", SECRET) is None
    assert verify_service_token("s2.a.b.1.2.sig", SECRET) is None


if __name__ == "__main__":
    tests = [test_valid_token, test_expired_token, test_tampered_actor, test_wrong_secret, test_malformed_token]
    for t in tests:
        t()
        print(f"  PASS  {t.__name__}")
    print(f"\n{len(tests)}/{len(tests)} passed")
