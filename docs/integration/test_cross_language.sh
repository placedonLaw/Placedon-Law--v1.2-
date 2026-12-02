#!/usr/bin/env bash
# Cross-language test: Node.js generates an HMAC service token, Python verifies it.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
BACKEND="$DIR/../../backend"
SECRET="test-secret-32-chars-minimum-pad!"
TENANT="default-tenant"

echo "=== Cross-language HMAC service token test ==="

# Generate token with TypeScript serviceAuth.ts via tsx
TOKEN=$(cd "$BACKEND" && npx tsx -e "
  process.env.PLACEDON_SERVICE_SECRET = '$SECRET';
  process.env.PLACEDON_DEFAULT_TENANT_ID = '$TENANT';
  const { configureServiceAuth, createServiceToken } = require('./src/lib/serviceAuth');
  configureServiceAuth(process.env);
  console.log(createServiceToken('cross-lang-user', '$TENANT'));
" 2>&1)

if [ -z "$TOKEN" ]; then
  echo "FAIL: Node could not generate token"
  exit 1
fi
echo "Node token: $TOKEN"

# Verify with Python gateway patch
RESULT=$(python3 -I -c "
import sys, os
sys.path.insert(0, '$DIR')
from gateway_service_token_patch import verify_service_token
claims = verify_service_token('$TOKEN', '$SECRET')
if claims is None:
    print('FAIL')
else:
    print(f'actor={claims.actor_id} tenant={claims.tenant_id}')
" 2>&1)

echo "Python result: $RESULT"

if echo "$RESULT" | grep -q "actor=cross-lang-user tenant=$TENANT"; then
  echo ""
  echo "PASS: TypeScript token verified by Python"
  exit 0
else
  echo ""
  echo "FAIL: Python could not verify TypeScript token"
  exit 1
fi
