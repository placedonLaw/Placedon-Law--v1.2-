-- Migration date: 2026-12-13

-- Placedon M3: IBBI Public Announcements, CIRP & Liquidation Intelligence.
-- Reproduces public IBBI announcement rows strictly under IBBI Copyright Policy
-- (ATTRIBUTION + accuracy + non-misleading context) with FLOOR blindness
-- guarantees and human-confirmed company-link records.

CREATE TABLE IF NOT EXISTS public.insolvency_announcement_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  source_id text NOT NULL DEFAULT 'in.ibbi.public_announcement',
  entry_url text NOT NULL,
  page_number integer NOT NULL CHECK (page_number >= 1),
  content_sha256 char(64) NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  retrieved_at timestamptz NOT NULL DEFAULT now(),
  header_matched boolean NOT NULL,
  parsed_count integer NOT NULL CHECK (parsed_count >= 0),
  total_records_stated integer CHECK (total_records_stated IS NULL OR total_records_stated >= 0),
  blindness text NOT NULL DEFAULT 'FLOOR' CHECK (blindness = 'FLOOR'),
  attribution_text text NOT NULL,
  absence_means text NOT NULL,
  empty_means text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.insolvency_announcement_batches IS
  'Immutable fetch/parse provenance log for IBBI public announcement pages with SHA-256 HTML checksums and FLOOR blindness metadata.';

ALTER TABLE public.insolvency_announcement_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.insolvency_announcement_batches FROM anon, authenticated;
GRANT SELECT, INSERT ON public.insolvency_announcement_batches TO service_role;

CREATE INDEX IF NOT EXISTS insolvency_batches_user_created_idx
  ON public.insolvency_announcement_batches(user_id, created_at DESC, id DESC)
  WHERE organization_id IS NULL;
CREATE INDEX IF NOT EXISTS insolvency_batches_org_created_idx
  ON public.insolvency_announcement_batches(organization_id, created_at DESC, id DESC)
  WHERE organization_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.insolvency_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  batch_id uuid REFERENCES public.insolvency_announcement_batches(id) ON DELETE SET NULL,
  source_id text NOT NULL DEFAULT 'in.ibbi.public_announcement',
  dedup_key text NOT NULL CHECK (length(dedup_key) BETWEEN 1 AND 600),
  pa_type text NOT NULL,
  proceeding_category text NOT NULL CHECK (
    proceeding_category IN (
      'CIRP',
      'LIQUIDATION',
      'VOLUNTARY_LIQUIDATION',
      'PRE_PACK_CIRP',
      'OTHER'
    )
  ),
  announced_raw text NOT NULL,
  announced_date date,
  last_submission_raw text NOT NULL DEFAULT '',
  last_submission_date date,
  corporate_debtor text NOT NULL CHECK (length(corporate_debtor) BETWEEN 1 AND 500),
  corporate_debtor_normalized text NOT NULL CHECK (length(corporate_debtor_normalized) BETWEEN 1 AND 500),
  applicant text NOT NULL DEFAULT '',
  insolvency_professional text NOT NULL DEFAULT '',
  document_url text NOT NULL DEFAULT '',
  remarks text NOT NULL DEFAULT '',
  attribution_text text NOT NULL,
  blindness text NOT NULL DEFAULT 'FLOOR' CHECK (blindness = 'FLOOR'),
  content_sha256 char(64) NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  source_url text NOT NULL,
  retrieved_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.insolvency_announcements IS
  'Deduplicated IBBI public announcements for CIRP/liquidation notices with mandatory attribution and FLOOR coverage tracking.';

ALTER TABLE public.insolvency_announcements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.insolvency_announcements FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.insolvency_announcements TO service_role;

CREATE UNIQUE INDEX IF NOT EXISTS insolvency_announcements_org_dedup_idx
  ON public.insolvency_announcements(organization_id, dedup_key)
  WHERE organization_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS insolvency_announcements_personal_dedup_idx
  ON public.insolvency_announcements(user_id, dedup_key)
  WHERE organization_id IS NULL;
CREATE INDEX IF NOT EXISTS insolvency_announcements_debtor_norm_idx
  ON public.insolvency_announcements(corporate_debtor_normalized);
CREATE INDEX IF NOT EXISTS insolvency_announcements_announced_date_idx
  ON public.insolvency_announcements(announced_date DESC NULLS LAST, created_at DESC);

CREATE TABLE IF NOT EXISTS public.company_insolvency_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  announcement_id uuid NOT NULL REFERENCES public.insolvency_announcements(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  match_method text NOT NULL CHECK (match_method IN ('CIN_EXACT', 'NAME_SIMILARITY', 'MANUAL')),
  match_confidence numeric(5, 4) NOT NULL CHECK (match_confidence >= 0 AND match_confidence <= 1),
  link_status text NOT NULL DEFAULT 'CANDIDATE_UNCONFIRMED' CHECK (
    link_status IN ('CANDIDATE_UNCONFIRMED', 'CONFIRMED_BY_USER', 'REJECTED_BY_USER')
  ),
  confirmed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  confirmed_at timestamptz,
  notes text CHECK (notes IS NULL OR length(notes) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, announcement_id)
);

COMMENT ON TABLE public.company_insolvency_links IS
  'Human-gated linkage between a Company Intelligence workspace and IBBI insolvency public announcements.';

ALTER TABLE public.company_insolvency_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_insolvency_links FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.company_insolvency_links TO service_role;

CREATE INDEX IF NOT EXISTS company_insolvency_links_company_idx
  ON public.company_insolvency_links(company_id, link_status, created_at DESC);

INSERT INTO public.schema_migrations (filename)
VALUES ('20261213_02_insolvency_announcements.sql')
ON CONFLICT (filename) DO NOTHING;
