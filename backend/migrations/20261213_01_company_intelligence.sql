-- Migration date: 2026-12-13

-- Placedon Company Intelligence (M2): CIN-first company workspaces, append-only
-- provenance snapshots (W3C PROV-O lineage), and human-lawyer confirmation
-- audit records. Access is gated server-side via user/organization scope before
-- service-role reads/writes; browser roles never access these tables directly.

CREATE TABLE IF NOT EXISTS public.companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  cin text CHECK (cin IS NULL OR cin ~ '^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$'),
  canonical_name text NOT NULL CHECK (length(canonical_name) BETWEEN 1 AND 300),
  normalized_name text NOT NULL CHECK (length(normalized_name) BETWEEN 1 AND 300),
  company_class text CHECK (company_class IS NULL OR company_class IN ('private', 'public', 'opc')),
  listing_status text CHECK (listing_status IS NULL OR listing_status IN ('listed', 'unlisted')),
  incorporation_date date,
  roc text,
  state text,
  company_status text,
  registered_address text,
  nic_code char(5) CHECK (nic_code IS NULL OR nic_code ~ '^[0-9]{5}$'),
  identity_status text NOT NULL DEFAULT 'UNCONFIRMED' CHECK (
    identity_status IN ('UNCONFIRMED', 'CANDIDATE_MATCH', 'CONFIRMED_BY_USER')
  ),
  source_id text NOT NULL,
  source_version text NOT NULL,
  source_updated_at text,
  source_url text,
  content_hash char(64) NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  retrieved_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.companies IS
  'Company Intelligence workspace entities resolved via CIN-first deterministic rules, data.gov.in leads, or user-uploaded MCA Master Data. Scoped by user_id or organization_id.';

ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.companies FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.companies TO service_role;

CREATE UNIQUE INDEX IF NOT EXISTS companies_org_cin_unique_idx
  ON public.companies(organization_id, cin)
  WHERE organization_id IS NOT NULL AND cin IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS companies_personal_cin_unique_idx
  ON public.companies(user_id, cin)
  WHERE organization_id IS NULL AND cin IS NOT NULL;
CREATE INDEX IF NOT EXISTS companies_user_updated_idx
  ON public.companies(user_id, updated_at DESC, id DESC)
  WHERE organization_id IS NULL;
CREATE INDEX IF NOT EXISTS companies_org_updated_idx
  ON public.companies(organization_id, updated_at DESC, id DESC)
  WHERE organization_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS companies_normalized_name_idx
  ON public.companies(normalized_name);

CREATE TABLE IF NOT EXISTS public.company_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  source_id text NOT NULL,
  source_version text NOT NULL,
  source_url text,
  source_updated_at text,
  content_hash char(64) NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  retrieved_at timestamptz NOT NULL DEFAULT now(),
  verification_status text NOT NULL CHECK (
    verification_status IN (
      'DETERMINISTIC',
      'OFFICIAL_LEAD_UNCONFIRMED',
      'USER_UPLOAD_UNCONFIRMED',
      'USER_CONFIRMED'
    )
  ),
  facts jsonb NOT NULL DEFAULT '[]'::jsonb,
  unmatched_fields jsonb NOT NULL DEFAULT '[]'::jsonb,
  raw_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.company_snapshots IS
  'Append-only provenance snapshots for company identity sources (data.gov.in, deterministic CIN decode, or user-uploaded MCA PDFs stripped of director PII).';

ALTER TABLE public.company_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_snapshots FROM anon, authenticated;
GRANT SELECT, INSERT ON public.company_snapshots TO service_role;

CREATE INDEX IF NOT EXISTS company_snapshots_company_created_idx
  ON public.company_snapshots(company_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS company_snapshots_hash_idx
  ON public.company_snapshots(company_id, content_hash);

CREATE TABLE IF NOT EXISTS public.company_identity_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  snapshot_id uuid REFERENCES public.company_snapshots(id) ON DELETE SET NULL,
  confirmed_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  confirmed_cin text CHECK (confirmed_cin IS NULL OR confirmed_cin ~ '^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$'),
  confirmed_name text NOT NULL CHECK (length(confirmed_name) BETWEEN 1 AND 300),
  decision text NOT NULL CHECK (
    decision IN ('CONFIRMED', 'REJECTED', 'AMBIGUOUS_NEEDS_REVIEW')
  ),
  confirmed_fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.company_identity_confirmations IS
  'Immutable human-lawyer confirmation audit trail for resolved company identity and extracted facts.';

ALTER TABLE public.company_identity_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_identity_confirmations FROM anon, authenticated;
GRANT SELECT, INSERT ON public.company_identity_confirmations TO service_role;

CREATE INDEX IF NOT EXISTS company_confirmations_company_created_idx
  ON public.company_identity_confirmations(company_id, created_at DESC, id DESC);

INSERT INTO public.schema_migrations (filename)
VALUES ('20261213_01_company_intelligence.sql')
ON CONFLICT (filename) DO NOTHING;
