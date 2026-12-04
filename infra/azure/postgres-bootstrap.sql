-- Staging-only Supabase Auth/PostgREST roles for Azure PostgreSQL 17.
-- Passwords are injected by the staging bootstrap script via process environment;
-- this file contains no credentials and is safe to keep in source control.
\getenv auth_db_password AUTH_DB_PASSWORD
\getenv rest_db_password REST_DB_PASSWORD
SELECT 'CREATE ROLE anon NOLOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') \gexec
SELECT 'CREATE ROLE authenticated NOLOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') \gexec
SELECT 'CREATE ROLE service_role NOLOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'service_role') \gexec
SELECT 'CREATE ROLE authenticator LOGIN NOINHERIT' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticator') \gexec
SELECT 'CREATE ROLE supabase_auth_admin LOGIN NOINHERIT CREATEROLE' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'supabase_auth_admin') \gexec
-- GoTrue migrations grant Auth-table reads to the standard Supabase postgres
-- role. Azure Flexible Server does not create it; provide a non-login grant
-- target without granting it server privileges.
SELECT 'CREATE ROLE postgres NOLOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'postgres') \gexec

ALTER ROLE anon NOLOGIN NOBYPASSRLS;
ALTER ROLE authenticated NOLOGIN NOBYPASSRLS;
ALTER ROLE service_role NOLOGIN BYPASSRLS;
ALTER ROLE postgres NOLOGIN NOBYPASSRLS;
ALTER ROLE authenticator LOGIN NOINHERIT PASSWORD :'rest_db_password';
ALTER ROLE supabase_auth_admin LOGIN NOINHERIT CREATEROLE PASSWORD :'auth_db_password';

GRANT anon, authenticated, service_role TO authenticator;
GRANT CONNECT, CREATE ON DATABASE postgres TO supabase_auth_admin;
GRANT USAGE, CREATE ON SCHEMA public TO supabase_auth_admin, placedonstgadmin;
CREATE SCHEMA IF NOT EXISTS auth AUTHORIZATION supabase_auth_admin;
ALTER SCHEMA auth OWNER TO supabase_auth_admin;
GRANT USAGE, CREATE ON SCHEMA auth TO supabase_auth_admin;
-- GoTrue creates its migration ledger with an unqualified table name. Keep
-- that ledger in Auth's schema even though the app also has public.schema_migrations.
ALTER ROLE supabase_auth_admin SET search_path = auth;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
