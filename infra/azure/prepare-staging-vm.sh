#!/usr/bin/env bash
set -euo pipefail

# Run only on the private Hyderabad staging VM, with its user-assigned managed
# identity attached. Never run this against a production resource group.
RESOURCE_GROUP="${RESOURCE_GROUP:-placedon-hyd-staging-20261204}"
VAULT_NAME="${VAULT_NAME:-placedon-hydstg-kv1204}"
STORAGE_ACCOUNT="${STORAGE_ACCOUNT:-placedonhydstg1204}"
STORAGE_CONTAINER="${STORAGE_CONTAINER:-staging-documents}"
PG_HOST="${PG_HOST:-placedon-hyd-stg-pg-1204.postgres.database.azure.com}"
FRONTEND_URL="${FRONTEND_URL:?set FRONTEND_URL to the Hyderabad staging web app URL}"
AZURE_CLIENT_ID="${AZURE_CLIENT_ID:?set AZURE_CLIENT_ID to the staging managed identity client ID}"
STAGING_BRANCH="${STAGING_BRANCH:-codex/native-placedon-review-20261203}"
REPO_URL="${REPO_URL:-https://github.com/placedonLaw/Placedon-Law--v1.2-.git}"
REPO_DIR="${REPO_DIR:-/opt/placedon-staging}"
COMPOSE="docker compose -f infra/azure/staging.compose.yml --env-file /etc/placedon-staging.env"

if [[ "$RESOURCE_GROUP" != "placedon-hyd-staging-20261204" || "$PG_HOST" != placedon-hyd-stg-pg-*.postgres.database.azure.com ]]; then
  echo "Refusing to bootstrap outside the isolated Hyderabad staging database and resource group" >&2
  exit 1
fi

umask 077
exec 9>/run/lock/placedon-staging-bootstrap.lock
flock -n 9 || { echo "Staging bootstrap already running" >&2; exit 1; }

if ! command -v docker >/dev/null || ! command -v psql >/dev/null || ! command -v jq >/dev/null || ! command -v curl >/dev/null; then
  echo "Docker, psql, jq, and curl must be installed by cloud-init first" >&2
  exit 1
fi

docker info >/dev/null
docker compose version >/dev/null

if [[ ! -d "$REPO_DIR/.git" ]]; then
  git clone --depth 1 --branch "$STAGING_BRANCH" "$REPO_URL" "$REPO_DIR"
fi
cd "$REPO_DIR"

token_json="$(curl --fail --silent --show-error -H Metadata:true \
  "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fvault.azure.net&client_id=${AZURE_CLIENT_ID}")"
access_token="$(jq -er '.access_token' <<<"$token_json")"
unset token_json

get_secret() {
  local name="$1"
  curl --fail --silent --show-error \
    -H "Authorization: Bearer ${access_token}" \
    "https://${VAULT_NAME}.vault.azure.net/secrets/${name}?api-version=7.4" | jq -er '.value'
}

PG_ADMIN_PASSWORD="$(get_secret staging-postgres-admin-password)"
PG_ADMIN_PASSWORD_URLENCODED="$(VALUE="$PG_ADMIN_PASSWORD" python3 -c 'import os, urllib.parse; print(urllib.parse.quote(os.environ["VALUE"], safe=""))')"
AUTH_DB_PASSWORD="$(get_secret staging-auth-db-password)"
REST_DB_PASSWORD="$(get_secret staging-postgrest-db-password)"
AUTH_DB_PASSWORD_URLENCODED="$(VALUE="$AUTH_DB_PASSWORD" python3 -c 'import os, urllib.parse; print(urllib.parse.quote(os.environ["VALUE"], safe=""))')"
REST_DB_PASSWORD_URLENCODED="$(VALUE="$REST_DB_PASSWORD" python3 -c 'import os, urllib.parse; print(urllib.parse.quote(os.environ["VALUE"], safe=""))')"
JWT_SECRET="$(get_secret staging-jwt-secret)"
ANON_KEY="$(get_secret staging-anon-key)"
SERVICE_ROLE_KEY="$(get_secret staging-service-role-key)"
DOWNLOAD_SIGNING_SECRET="$(get_secret staging-download-signing-secret)"
USER_API_KEYS_ENCRYPTION_SECRET="$(get_secret staging-user-api-keys-encryption-secret)"
AUTH_HANDOFF_SECRET="$(get_secret staging-auth-handoff-encryption-secret)"
unset access_token

cat >/etc/placedon-staging.env <<EOF
PG_HOST=${PG_HOST}
AUTH_DB_PASSWORD=${AUTH_DB_PASSWORD}
REST_DB_PASSWORD=${REST_DB_PASSWORD}
AUTH_DB_PASSWORD_URLENCODED=${AUTH_DB_PASSWORD_URLENCODED}
REST_DB_PASSWORD_URLENCODED=${REST_DB_PASSWORD_URLENCODED}
JWT_SECRET=${JWT_SECRET}
ANON_KEY=${ANON_KEY}
SERVICE_ROLE_KEY=${SERVICE_ROLE_KEY}
FRONTEND_URL=${FRONTEND_URL}
AUTH_HANDOFF_SECRET=${AUTH_HANDOFF_SECRET}
DOWNLOAD_SIGNING_SECRET=${DOWNLOAD_SIGNING_SECRET}
USER_API_KEYS_ENCRYPTION_SECRET=${USER_API_KEYS_ENCRYPTION_SECRET}
AZURE_STORAGE_ACCOUNT=${STORAGE_ACCOUNT}
AZURE_STORAGE_CONTAINER=${STORAGE_CONTAINER}
AZURE_CLIENT_ID=${AZURE_CLIENT_ID}
EOF
chmod 600 /etc/placedon-staging.env

export PGPASSWORD="$PG_ADMIN_PASSWORD"
export AUTH_DB_PASSWORD REST_DB_PASSWORD
psql "host=${PG_HOST} port=5432 dbname=postgres user=placedonstgadmin sslmode=require" \
  -v ON_ERROR_STOP=1 \
  -f infra/azure/postgres-bootstrap.sql >/dev/null
unset AUTH_DB_PASSWORD REST_DB_PASSWORD

# A previous interrupted GoTrue bootstrap can leave a partially migrated Auth
# schema. Recover an existing but unhealthy Auth schema only while Auth has no
# users and the app schema has no rows. Rebuilding both schemas together
# preserves their cross-schema foreign keys.
AUTH_SCHEMA_PRESENT="$(psql "host=${PG_HOST} port=5432 dbname=postgres user=placedonstgadmin sslmode=require" \
  -v ON_ERROR_STOP=1 -Atc "SELECT to_regclass('auth.schema_migrations') IS NOT NULL OR to_regclass('auth.users') IS NOT NULL OR to_regclass('auth.oauth_clients') IS NOT NULL")"
AUTH_SERVICE_HEALTHY=false
if curl --fail --silent --max-time 3 http://127.0.0.1:8000/auth/v1/health >/dev/null 2>&1; then
  AUTH_SERVICE_HEALTHY=true
fi
AUTH_SCHEMA_INCOMPLETE=false
if [[ "$AUTH_SCHEMA_PRESENT" == "t" && "$AUTH_SERVICE_HEALTHY" != "true" ]]; then
  AUTH_SCHEMA_INCOMPLETE=true
fi
if [[ "$AUTH_SCHEMA_INCOMPLETE" == "true" ]]; then
  AUTH_USERS_TABLE="$(psql "host=${PG_HOST} port=5432 dbname=postgres user=placedonstgadmin sslmode=require" \
    -v ON_ERROR_STOP=1 -Atc "SELECT to_regclass('auth.users') IS NOT NULL")"
  AUTH_USER_COUNT=0
  if [[ "$AUTH_USERS_TABLE" == "t" ]]; then
    AUTH_USER_COUNT="$(psql "host=${PG_HOST} port=5432 dbname=postgres user=placedonstgadmin sslmode=require" \
      -v ON_ERROR_STOP=1 -Atc "SELECT count(*) FROM auth.users")"
  fi
  if [[ "$AUTH_USER_COUNT" == "0" ]]; then
    psql "host=${PG_HOST} port=5432 dbname=postgres user=placedonstgadmin sslmode=require" \
      -v ON_ERROR_STOP=1 \
      -c "DO \$guard\$ DECLARE item record; has_rows boolean; BEGIN FOR item IN SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> 'schema_migrations' LOOP EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I LIMIT 1)', item.tablename) INTO has_rows; IF has_rows THEN RAISE EXCEPTION 'public schema contains data; refusing staging recovery'; END IF; END LOOP; END \$guard\$;" >/dev/null
    ${COMPOSE} stop auth >/dev/null 2>&1 || true
    psql "host=${PG_HOST} port=5432 dbname=postgres user=placedonstgadmin sslmode=require" \
      -v ON_ERROR_STOP=1 \
      -c "DROP SCHEMA auth CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA auth AUTHORIZATION supabase_auth_admin; CREATE SCHEMA public AUTHORIZATION placedonstgadmin; GRANT USAGE, CREATE ON SCHEMA auth TO supabase_auth_admin; GRANT USAGE, CREATE ON SCHEMA public TO placedonstgadmin, supabase_auth_admin; GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role; CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE EXTENSION IF NOT EXISTS pg_trgm;" >/dev/null
  else
    echo "Auth schema is incomplete but contains users; refusing to reset staging Auth data" >&2
    exit 1
  fi
fi

${COMPOSE} up -d auth rest gateway

for attempt in $(seq 1 90); do
  if curl --fail --silent --show-error --max-time 3 \
    http://127.0.0.1:8000/auth/v1/health >/dev/null 2>&1; then
    break
  fi
  [[ "$attempt" -lt 90 ]] || { echo "Auth health endpoint did not become ready" >&2; exit 1; }
  sleep 2
done

# Older GoTrue defaults created its version ledger in public, which collides
# with this app's filename/checksum ledger. Remove only that recognizable
# GoTrue shape from the isolated staging database; never drop the app ledger.
if psql "host=${PG_HOST} port=5432 dbname=postgres user=placedonstgadmin sslmode=require" \
  -v ON_ERROR_STOP=1 -Atc "SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='schema_migrations' AND column_name='version') AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='schema_migrations' AND column_name='filename')" | grep -qx t; then
  psql "host=${PG_HOST} port=5432 dbname=postgres user=placedonstgadmin sslmode=require" \
    -v ON_ERROR_STOP=1 -c "DROP TABLE public.schema_migrations" >/dev/null
fi

export PGPASSWORD="$PG_ADMIN_PASSWORD"
# The first schema import on an empty staging database can stop after creating
# some tables (for example, if Auth's public migration ledger collided with
# the app ledger). In this isolated staging database only, recognize that
# partial state by the presence of user_profiles and absence of the app's
# filename ledger, then rebuild public cleanly. Never reset a database whose
# app migration ledger exists.
PUBLIC_SCHEMA_STATE="$(psql "host=${PG_HOST} port=5432 dbname=postgres user=placedonstgadmin sslmode=require" \
  -v ON_ERROR_STOP=1 -Atc "SELECT (to_regclass('public.user_profiles') IS NOT NULL)::text || ':' || (to_regclass('public.schema_migrations') IS NOT NULL)::text")"
if [[ "$PUBLIC_SCHEMA_STATE" == "true:false" || "$PUBLIC_SCHEMA_STATE" == "t:f" ]]; then
  psql "host=${PG_HOST} port=5432 dbname=postgres user=placedonstgadmin sslmode=require" \
    -v ON_ERROR_STOP=1 \
    -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION placedonstgadmin; GRANT USAGE, CREATE ON SCHEMA public TO placedonstgadmin, supabase_auth_admin; GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role; CREATE EXTENSION IF NOT EXISTS pgcrypto; CREATE EXTENSION IF NOT EXISTS pg_trgm;" >/dev/null
fi
if [[ "$PUBLIC_SCHEMA_STATE" != "true:true" && "$PUBLIC_SCHEMA_STATE" != "t:t" ]]; then
  psql "host=${PG_HOST} port=5432 dbname=postgres user=placedonstgadmin sslmode=require" \
    -v ON_ERROR_STOP=1 -f backend/schema.sql >/dev/null
fi
DATABASE_URL="postgres://placedonstgadmin:${PG_ADMIN_PASSWORD_URLENCODED}@${PG_HOST}:5432/postgres?sslmode=require" \
  MIGRATIONS_DIR="$REPO_DIR/backend/migrations" \
  bash backend/scripts/migrate.sh up >/dev/null
psql "host=${PG_HOST} port=5432 dbname=postgres user=placedonstgadmin sslmode=require" \
  -v ON_ERROR_STOP=1 \
  -c "GRANT USAGE ON SCHEMA public TO service_role; GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role; GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role; NOTIFY pgrst, 'reload schema';" >/dev/null
unset PG_ADMIN_PASSWORD PG_ADMIN_PASSWORD_URLENCODED PGPASSWORD

# Both services use the same image tag. Build it once before starting both to
# avoid parallel Compose builds racing to export the same local image.
${COMPOSE} build backend
${COMPOSE} up -d backend worker
echo "Staging database roles, Auth, PostgREST, migrations, API and worker are ready. Bundled statute evidence retrieval is enabled; no generative model route is configured."
