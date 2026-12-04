-- Migration date: 2026-12-04

-- Persist the authenticated actor who accepts or rejects each tracked edit.
-- Historical rows remain NULL because their reviewer cannot be reconstructed
-- reliably from the old status/timestamp fields.
ALTER TABLE public.document_edits
  ADD COLUMN IF NOT EXISTS resolved_by uuid
  REFERENCES auth.users(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.document_edits.resolved_by IS
  'Authenticated user who resolved the tracked edit; NULL for pending or historical rows without actor evidence.';

-- Swap the active DOCX bytes and resolve the tracked-change row atomically.
-- The HTTP service performs authorization and uploads the immutable object;
-- this function only commits database state for that authorized operation.
CREATE OR REPLACE FUNCTION public.resolve_document_edit(
  p_document_id uuid,
  p_edit_id uuid,
  p_version_id uuid,
  p_expected_storage_path text,
  p_new_storage_path text,
  p_content_sha256 text,
  p_size_bytes integer,
  p_resolved_by uuid,
  p_status text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_edit public.document_edits%ROWTYPE;
  v_old_version public.document_versions%ROWTYPE;
  v_new_version public.document_versions%ROWTYPE;
  v_current_version_id uuid;
  v_next_version_number integer;
  v_source text;
BEGIN
  IF p_status NOT IN ('accepted', 'rejected') THEN
    RAISE EXCEPTION 'invalid_document_edit_resolution'
      USING ERRCODE = '22023';
  END IF;

  -- Match the parent-first lock order used by document version activation and
  -- deletion. This serializes active-pointer changes with edit publication.
  SELECT current_version_id INTO v_current_version_id
  FROM public.documents
  WHERE id = p_document_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'document_not_found');
  END IF;
  IF v_current_version_id IS DISTINCT FROM p_version_id THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'version_conflict');
  END IF;

  SELECT * INTO v_edit
  FROM public.document_edits
  WHERE id = p_edit_id AND document_id = p_document_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'edit_not_found');
  END IF;
  IF v_edit.status <> 'pending' THEN
    RETURN pg_catalog.jsonb_build_object(
      'outcome', 'already_resolved',
      'status', v_edit.status,
      'resolved_by', v_edit.resolved_by
    );
  END IF;

  SELECT * INTO v_old_version
  FROM public.document_versions
  WHERE id = p_version_id
    AND document_id = p_document_id
    AND deleted_at IS NULL
    AND storage_path = p_expected_storage_path
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'version_conflict');
  END IF;

  SELECT COALESCE(pg_catalog.max(version_number), 0) + 1
  INTO v_next_version_number
  FROM public.document_versions
  WHERE document_id = p_document_id;
  v_source := CASE p_status WHEN 'accepted' THEN 'user_accept' ELSE 'user_reject' END;

  INSERT INTO public.document_versions (
    document_id, storage_path, pdf_storage_path, source, version_number,
    filename, file_type, size_bytes, page_count, textless_page_count,
    content_sha256
  ) VALUES (
    p_document_id, p_new_storage_path, NULL, v_source, v_next_version_number,
    v_old_version.filename, v_old_version.file_type, p_size_bytes,
    v_old_version.page_count, v_old_version.textless_page_count,
    p_content_sha256
  ) RETURNING * INTO v_new_version;

  UPDATE public.documents
  SET current_version_id = v_new_version.id,
      updated_at = pg_catalog.now()
  WHERE id = p_document_id
    AND current_version_id = p_version_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'document_version_activation_race'
      USING ERRCODE = '40001';
  END IF;

  UPDATE public.document_edits
  SET status = p_status,
      resolved_at = pg_catalog.now(),
      resolved_by = p_resolved_by
  WHERE id = p_edit_id
    AND document_id = p_document_id
    AND status = 'pending'
  RETURNING * INTO v_edit;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'document_edit_resolution_race'
      USING ERRCODE = '40001';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'outcome', 'resolved',
    'status', v_edit.status,
    'resolved_by', v_edit.resolved_by,
    'version_id', v_new_version.id,
    'version_number', v_new_version.version_number,
    'filename', v_new_version.filename,
    'source', v_new_version.source
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_document_edit(
  uuid, uuid, uuid, text, text, text, integer, uuid, text
) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_document_edit(
  uuid, uuid, uuid, text, text, text, integer, uuid, text
) TO service_role;

-- Version numbers are unique for a document regardless of provenance. Include
-- the lawyer-resolution snapshots added above when later uploads/edits allocate
-- the next number, and retain numbers belonging to soft-deleted history.
CREATE OR REPLACE FUNCTION public.create_document_version(
  p_document_id uuid, p_version jsonb, p_activate boolean DEFAULT true
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid := COALESCE((p_version->>'id')::uuid, gen_random_uuid());
  v_row public.document_versions%ROWTYPE;
  v_number integer;
BEGIN
  PERFORM 1 FROM public.documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'document_not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_row FROM public.document_versions WHERE id = v_id;
  IF FOUND THEN
    IF v_row.document_id <> p_document_id OR v_row.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'version_identity_conflict' USING ERRCODE = '23505';
    END IF;
    RETURN TO_JSONB(v_row);
  END IF;
  v_number := (p_version->>'version_number')::integer;
  IF v_number IS NULL THEN
    SELECT COALESCE(MAX(version_number), 0) + 1 INTO v_number
    FROM public.document_versions
    WHERE document_id = p_document_id;
  END IF;
  INSERT INTO public.document_versions(
    id, document_id, storage_path, pdf_storage_path, source, version_number,
    filename, file_type, size_bytes, page_count, textless_page_count,
    content_sha256
  ) VALUES (
    v_id, p_document_id, p_version->>'storage_path', p_version->>'pdf_storage_path',
    COALESCE(p_version->>'source', 'upload'), v_number,
    p_version->>'filename', p_version->>'file_type',
    (p_version->>'size_bytes')::integer, (p_version->>'page_count')::integer,
    (p_version->>'textless_page_count')::integer, p_version->>'content_sha256'
  ) RETURNING * INTO v_row;
  IF p_activate THEN
    UPDATE public.documents SET current_version_id = v_id, updated_at = pg_catalog.now()
    WHERE id = p_document_id;
  END IF;
  RETURN TO_JSONB(v_row);
END;
$$;
REVOKE ALL ON FUNCTION public.create_document_version(uuid, jsonb, boolean)
  FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_document_version(uuid, jsonb, boolean)
  TO service_role;
