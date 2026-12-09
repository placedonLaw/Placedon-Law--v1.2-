"""Tests for ingest_pilot.py — schema, normalization, dedup, error handling."""

import json
import hashlib
import tempfile
from pathlib import Path
from unittest.mock import patch

import pyarrow as pa
import pyarrow.parquet as pq

import os

from ingest_pilot import (
    normalize_row,
    normalize_cnr,
    parse_normalized_record,
    check_schema,
    sha256_hex,
    sha256_file,
    download_shard,
    recover_jsonl,
    atomic_write_json,
    _fsync_directory,
    EXPECTED_COLUMNS,
    run_pilot,
)


def _make_row(**overrides):
    base = {
        "case_metadata_id": "test_id_001",
        "indexable_text": "Case title: X v Y. Court: Test HC.",
        "normalized_record_json": '{"case": {"title": "X v Y"}}',
        "court_name": "Test High Court",
        "decision_date": "2024-01-15",
        "docket_number": "WP/123/2024",
        "case_title": "X v Y",
        "cnr_number": "TSHC010001002024",
        "source_json_s3_url": "https://example.com/test.json",
        "source_pdf_s3_url": "https://example.com/test.pdf",
        "coram_members": ["JUSTICE A", "JUSTICE B"],
        "presiding_judge": "JUSTICE A",
    }
    base.update(overrides)
    return base


def test_normalize_row_produces_index_summary():
    doc = normalize_row(_make_row())
    assert doc is not None
    assert doc["text_kind"] == "index_summary"
    assert doc["index_text"].startswith("Case title:")
    assert doc["full_text"] is None
    assert doc["normalized_record"] == {"case": {"title": "X v Y"}}
    assert doc["source_pdf_url"] == "https://example.com/test.pdf"
    assert doc["source_url"] == "https://example.com/test.json"
    assert len(doc["text_hash"]) == 64


def test_normalize_row_rejects_empty_text():
    assert normalize_row(_make_row(indexable_text="")) is None
    assert normalize_row(_make_row(indexable_text=None)) is None
    assert normalize_row(_make_row(indexable_text="   ")) is None


def test_normalize_row_rejects_missing_id():
    assert normalize_row(_make_row(case_metadata_id=None, parser_record_id=None)) is None
    assert normalize_row(_make_row(case_metadata_id="")) is None


def test_normalize_row_handles_null_optionals():
    doc = normalize_row(_make_row(
        court_name=None,
        cnr_number=None,
        source_pdf_s3_url=None,
        coram_members=None,
        normalized_record_json=None,
    ))
    assert doc is not None
    assert doc["court"] is None
    assert doc["cnr_number"] is None
    assert doc["source_pdf_url"] is None
    assert doc["judges"] is None
    assert doc["normalized_record"] is None


def test_parse_normalized_record_valid_json():
    assert parse_normalized_record('{"a": 1}') == {"a": 1}


def test_parse_normalized_record_invalid_json():
    assert parse_normalized_record("not json at all") is None


def test_parse_normalized_record_none():
    assert parse_normalized_record(None) is None


def test_parse_normalized_record_dict_passthrough():
    d = {"already": "parsed"}
    assert parse_normalized_record(d) is d


def test_sha256_hex_deterministic():
    assert sha256_hex("hello") == hashlib.sha256(b"hello").hexdigest()
    assert sha256_hex(b"hello") == sha256_hex("hello")


def test_sha256_file():
    with tempfile.NamedTemporaryFile(delete=False) as f:
        f.write(b"test content")
        f.flush()
        result = sha256_file(Path(f.name))
    assert result == hashlib.sha256(b"test content").hexdigest()
    Path(f.name).unlink()


def test_check_schema_all_present():
    schema = pa.schema([(col, pa.string()) for col in EXPECTED_COLUMNS])
    table = pa.table({col: ["x"] for col in EXPECTED_COLUMNS}, schema=schema)
    found, missing = check_schema(table)
    assert len(missing) == 0
    assert set(found) == EXPECTED_COLUMNS


def test_check_schema_detects_missing():
    cols = list(EXPECTED_COLUMNS)[:3]
    schema = pa.schema([(col, pa.string()) for col in cols])
    table = pa.table({col: ["x"] for col in cols}, schema=schema)
    found, missing = check_schema(table)
    assert len(missing) > 0
    assert set(found) == set(cols)


def _make_parquet_shard(path: Path, rows: list[dict]):
    """Write a minimal Parquet file from row dicts."""
    if not rows:
        schema = pa.schema([(col, pa.string()) for col in EXPECTED_COLUMNS])
        table = pa.table({col: [] for col in EXPECTED_COLUMNS}, schema=schema)
    else:
        keys = rows[0].keys()
        arrays = {}
        for k in keys:
            vals = [r.get(k) for r in rows]
            if any(isinstance(v, list) for v in vals):
                arrays[k] = pa.array(vals, type=pa.list_(pa.string()))
            else:
                arrays[k] = pa.array([str(v) if v is not None else None for v in vals], type=pa.string())
        table = pa.table(arrays)
    pq.write_table(table, path)


def _mock_discover(shards_dir: Path):
    """Return a discover function that lists local parquet files as shards."""
    files = sorted(shards_dir.glob("*.parquet"))
    result = []
    for f in files:
        result.append({
            "filename": f.name,
            "url": f"file://{f}",
            "size": f.stat().st_size,
            "num_rows": pq.read_metadata(f).num_rows,
        })
    return result


def test_download_rejects_non_parquet():
    """download_shard validates Parquet metadata via PyArrow and cleans up .part on failure."""
    with tempfile.TemporaryDirectory() as tmpdir:
        dest = Path(tmpdir) / "bad.parquet"
        fake_url = "file:///dev/null"
        try:
            download_shard(fake_url, dest, expected_size=None)
            assert False, "should have raised"
        except RuntimeError as e:
            assert "invalid Parquet" in str(e) or "download failed" in str(e)
        assert not dest.exists()
        assert not dest.with_suffix(".parquet.part").exists()


def test_download_rejects_truncated_file():
    """download_shard rejects when actual size != expected_size."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        src = tmpdir / "real.parquet"
        _make_parquet_shard(src, [_make_row()])
        real_size = src.stat().st_size

        dest = tmpdir / "out.parquet"
        try:
            download_shard(f"file://{src}", dest, expected_size=real_size + 100)
            assert False, "should have raised for size mismatch"
        except RuntimeError as e:
            assert "size mismatch" in str(e)
        assert not dest.exists()


def test_download_rejects_corrupt_footer():
    """A file with PAR1 header but corrupt footer fails PyArrow validation."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        dest = tmpdir / "corrupt.parquet"
        corrupt = tmpdir / "corrupt_src"
        corrupt.write_bytes(b"PAR1" + b"\x00" * 200 + b"PAR1")
        try:
            download_shard(f"file://{corrupt}", dest, expected_size=None)
            assert False, "should have raised for corrupt footer"
        except RuntimeError as e:
            assert "invalid Parquet" in str(e) or "download failed" in str(e)


def test_download_accepts_valid_parquet():
    """A well-formed Parquet file passes validation and is promoted."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        src = tmpdir / "valid.parquet"
        _make_parquet_shard(src, [_make_row()])
        dest = tmpdir / "out.parquet"
        download_shard(f"file://{src}", dest, expected_size=src.stat().st_size)
        assert dest.exists()
        meta = pq.read_metadata(dest)
        assert meta.num_rows == 1


def test_normalize_cnr():
    assert normalize_cnr("HCBM020215431999_1_2021-09-01") == "HCBM020215431999"
    assert normalize_cnr("  brhc010001002024  ") == "BRHC010001002024"
    assert normalize_cnr(None) is None
    assert normalize_cnr("") is None
    assert normalize_cnr("TSHC010001002024") == "TSHC010001002024"


def test_malformed_parquet_skipped():
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        bronze = tmpdir / "bronze" / "sumitedu"
        bronze.mkdir(parents=True)

        bad_file = bronze / "0000.parquet"
        bad_file.write_text("this is not parquet")
        checksum = sha256_file(bad_file)
        (bronze / "0000.parquet.sha256").write_text(f"{checksum}  0000.parquet\n")

        shards = [{
            "filename": "0000.parquet",
            "url": "unused",
            "size": bad_file.stat().st_size,
            "num_rows": 0,
        }]

        with patch("ingest_pilot.discover_parquet_files", return_value=shards):
            manifest = run_pilot(tmpdir, max_rows=10, resume=False)

        assert manifest.rows_accepted == 0
        assert any("shard_0_read" in e for e in manifest.errors)


def test_source_id_duplicates_discarded():
    """Exact source_record_id duplicates are always discarded."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        row = _make_row()
        _make_parquet_shard(shards_dir / "0000.parquet", [row, row, row])

        shards = _mock_discover(shards_dir)
        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            manifest = run_pilot(tmpdir, max_rows=10, resume=False)

        assert manifest.rows_accepted == 1
        assert manifest.rows_duplicate_source_id == 2
        assert manifest.rows_duplicate == 2
        assert manifest.rows_processed == 3


def test_text_hash_dup_index_summary_not_discarded():
    """Two records with same index_text but different source_record_ids are both kept."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        same_text = "Case title: Identical summary text."
        row_a = _make_row(case_metadata_id="id_a", indexable_text=same_text, cnr_number="CNR_A")
        row_b = _make_row(case_metadata_id="id_b", indexable_text=same_text, cnr_number="CNR_B")
        _make_parquet_shard(shards_dir / "0000.parquet", [row_a, row_b])

        shards = _mock_discover(shards_dir)
        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            manifest = run_pilot(tmpdir, max_rows=10, resume=False)

        assert manifest.rows_accepted == 2
        assert manifest.rows_duplicate_text_hash == 1
        assert manifest.rows_duplicate == 0


def test_resume_continues_from_prior():
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        row1 = _make_row(case_metadata_id="id_1", indexable_text="Text one")
        row2 = _make_row(case_metadata_id="id_2", indexable_text="Text two")
        _make_parquet_shard(shards_dir / "0000.parquet", [row1])
        _make_parquet_shard(shards_dir / "0001.parquet", [row2])

        shards = _mock_discover(shards_dir)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m1 = run_pilot(tmpdir, max_rows=1, resume=False)
        assert m1.rows_accepted == 1

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m2 = run_pilot(tmpdir, max_rows=2, resume=True)
        assert m2.rows_accepted == 2
        assert m2.resume_prior_accepted == 1
        assert len(m2.completed_shards) == 2

        silver = tmpdir / "silver" / "sumitedu" / "documents.jsonl"
        lines = silver.read_text().strip().split("\n")
        assert len(lines) == 2


def _copy_shard(url: str, dest: Path, expected_size=None):
    """Copy a local file:// shard to dest for test mocking."""
    import shutil
    src = url.replace("file://", "")
    shutil.copy2(src, dest)


def test_resume_manifest_missing():
    """Resume works when manifest.json is missing — rebuilds from Silver."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        row1 = _make_row(case_metadata_id="id_1", indexable_text="Text one")
        row2 = _make_row(case_metadata_id="id_2", indexable_text="Text two")
        _make_parquet_shard(shards_dir / "0000.parquet", [row1])
        _make_parquet_shard(shards_dir / "0001.parquet", [row2])
        shards = _mock_discover(shards_dir)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m1 = run_pilot(tmpdir, max_rows=1, resume=False)
        assert m1.rows_accepted == 1

        manifest_path = tmpdir / "silver" / "sumitedu" / "manifest.json"
        manifest_path.unlink()

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m2 = run_pilot(tmpdir, max_rows=2, resume=True)
        assert m2.resume_prior_accepted == 1
        assert m2.rows_accepted == 2


def test_resume_manifest_stale_checkpoint_newer():
    """Checkpoint has more shards than stale manifest — union is used."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        row1 = _make_row(case_metadata_id="id_1", indexable_text="Text one")
        row2 = _make_row(case_metadata_id="id_2", indexable_text="Text two")
        row3 = _make_row(case_metadata_id="id_3", indexable_text="Text three")
        _make_parquet_shard(shards_dir / "0000.parquet", [row1])
        _make_parquet_shard(shards_dir / "0001.parquet", [row2])
        _make_parquet_shard(shards_dir / "0002.parquet", [row3])
        shards = _mock_discover(shards_dir)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m1 = run_pilot(tmpdir, max_rows=2, resume=False)
        assert m1.rows_accepted == 2

        manifest_path = tmpdir / "silver" / "sumitedu" / "manifest.json"
        stale = json.loads(manifest_path.read_text())
        stale["completed_shards"] = stale["completed_shards"][:1]
        manifest_path.write_text(json.dumps(stale))

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m2 = run_pilot(tmpdir, max_rows=3, resume=True)
        assert m2.resume_prior_accepted == 2
        assert m2.rows_accepted >= 2


def test_resume_after_silver_rows_written():
    """Rows in Silver but crash before manifest update — no duplicates on resume."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        row1 = _make_row(case_metadata_id="id_1", indexable_text="Text one")
        row2 = _make_row(case_metadata_id="id_2", indexable_text="Text two")
        _make_parquet_shard(shards_dir / "0000.parquet", [row1])
        _make_parquet_shard(shards_dir / "0001.parquet", [row2])
        shards = _mock_discover(shards_dir)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            run_pilot(tmpdir, max_rows=2, resume=False)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m2 = run_pilot(tmpdir, max_rows=2, resume=True)

        silver = tmpdir / "silver" / "sumitedu" / "documents.jsonl"
        lines = [l for l in silver.read_text().strip().split("\n") if l.strip()]
        ids = [json.loads(l)["source_record_id"] for l in lines]
        assert len(ids) == len(set(ids)), "duplicate accepted records found"


def test_resume_truncated_jsonl():
    """Truncated final line is removed and file is repaired on resume."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        row1 = _make_row(case_metadata_id="id_1", indexable_text="Text one")
        row2 = _make_row(case_metadata_id="id_2", indexable_text="Text two")
        _make_parquet_shard(shards_dir / "0000.parquet", [row1])
        _make_parquet_shard(shards_dir / "0001.parquet", [row2])
        shards = _mock_discover(shards_dir)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            run_pilot(tmpdir, max_rows=1, resume=False)

        silver = tmpdir / "silver" / "sumitedu" / "documents.jsonl"
        content = silver.read_text()
        silver.write_text(content + '{"source_record_id": "id_trunc", "text_hash": "abc')

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m2 = run_pilot(tmpdir, max_rows=2, resume=True)
        assert m2.resume_prior_accepted == 1
        assert any("jsonl_quarantined" in e for e in m2.errors)

        repaired = silver.read_text()
        for line in repaired.strip().split("\n"):
            json.loads(line)


def test_per_shard_checkpoint_written():
    """After each shard, a checkpoint manifest is written."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        _make_parquet_shard(shards_dir / "0000.parquet", [_make_row()])
        shards = _mock_discover(shards_dir)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            run_pilot(tmpdir, max_rows=10, resume=False)

        checkpoint = tmpdir / "silver" / "sumitedu" / "manifest.checkpoint.json"
        assert checkpoint.exists()
        data = json.loads(checkpoint.read_text())
        assert len(data["completed_shards"]) >= 1


def test_cnr_duplicate_candidate_flagged():
    """Same CNR (after normalization) is flagged but NOT discarded."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        row_a = _make_row(case_metadata_id="id_a", indexable_text="Text A", cnr_number="TSHC010001002024")
        row_b = _make_row(case_metadata_id="id_b", indexable_text="Text B", cnr_number="tshc010001002024")
        _make_parquet_shard(shards_dir / "0000.parquet", [row_a, row_b])

        shards = _mock_discover(shards_dir)
        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            manifest = run_pilot(tmpdir, max_rows=10, resume=False)

        assert manifest.rows_accepted == 2
        assert manifest.rows_duplicate_cnr_candidate == 1
        assert manifest.rows_duplicate == 0


def test_validation_error_for_missing_text():
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        good = _make_row(case_metadata_id="good", indexable_text="Valid text")
        bad = _make_row(case_metadata_id="bad", indexable_text="")
        _make_parquet_shard(shards_dir / "0000.parquet", [good, bad])

        shards = _mock_discover(shards_dir)
        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            manifest = run_pilot(tmpdir, max_rows=10, resume=False)

        assert manifest.rows_accepted == 1
        assert manifest.rows_validation_error == 1
        assert manifest.missing_index_text == 1


def test_recover_jsonl_repairs_file():
    """recover_jsonl truncates incomplete final line and quarantines bad middle lines."""
    with tempfile.TemporaryDirectory() as tmpdir:
        p = Path(tmpdir) / "test.jsonl"
        good = {"text_hash": "aaa", "source_record_id": "1"}
        bad_middle = "this is not json"
        good2 = {"text_hash": "bbb", "source_record_id": "2"}
        truncated = '{"text_hash": "ccc", "source_record_id'
        p.write_text(
            json.dumps(good) + "\n"
            + bad_middle + "\n"
            + json.dumps(good2) + "\n"
            + truncated
        )

        valid, quarantined = recover_jsonl(p)
        assert len(valid) == 2
        assert valid[0]["source_record_id"] == "1"
        assert valid[1]["source_record_id"] == "2"
        assert len(quarantined) == 2

        repaired = p.read_text()
        lines = [l for l in repaired.strip().split("\n") if l.strip()]
        assert len(lines) == 2
        for line in lines:
            json.loads(line)


def test_atomic_write_json_survives():
    """atomic_write_json produces valid JSON readable immediately."""
    with tempfile.TemporaryDirectory() as tmpdir:
        p = Path(tmpdir) / "out.json"
        data = {"shards": ["a", "b"], "count": 42}
        atomic_write_json(p, data)
        assert json.loads(p.read_text()) == data
        assert not p.with_suffix(".tmp").exists()


def test_interrupt_before_checkpoint_no_loss():
    """Interrupt after Silver write but before checkpoint — no record loss on resume."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        rows = [_make_row(case_metadata_id=f"id_{i}", indexable_text=f"Text {i}") for i in range(3)]
        _make_parquet_shard(shards_dir / "0000.parquet", rows[:2])
        _make_parquet_shard(shards_dir / "0001.parquet", [rows[2]])
        shards = _mock_discover(shards_dir)

        call_count = [0]
        original_atomic = __import__("ingest_pilot").atomic_write_json

        def checkpoint_interrupter(path, data):
            call_count[0] += 1
            if call_count[0] == 1:
                raise OSError("simulated crash before first checkpoint")
            return original_atomic(path, data)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard), \
             patch("ingest_pilot.atomic_write_json", side_effect=checkpoint_interrupter):
            try:
                run_pilot(tmpdir, max_rows=10, resume=False)
            except OSError:
                pass

        silver = tmpdir / "silver" / "sumitedu" / "documents.jsonl"
        assert silver.exists()
        pre_lines = [l for l in silver.read_text().strip().split("\n") if l.strip()]

        call_count[0] = 100
        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m2 = run_pilot(tmpdir, max_rows=10, resume=True)

        post_silver = tmpdir / "silver" / "sumitedu" / "documents.jsonl"
        post_lines = [l for l in post_silver.read_text().strip().split("\n") if l.strip()]
        post_ids = [json.loads(l)["source_record_id"] for l in post_lines]
        assert len(post_ids) == len(set(post_ids)), "duplicates found"
        for pre_line in pre_lines:
            doc = json.loads(pre_line)
            assert doc["source_record_id"] in post_ids, "pre-interrupt record lost"


def test_corrupt_checkpoint_handled():
    """Corrupt checkpoint.json doesn't crash resume — falls back to manifest."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        row1 = _make_row(case_metadata_id="id_1", indexable_text="Text one")
        _make_parquet_shard(shards_dir / "0000.parquet", [row1])
        shards = _mock_discover(shards_dir)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            run_pilot(tmpdir, max_rows=1, resume=False)

        checkpoint = tmpdir / "silver" / "sumitedu" / "manifest.checkpoint.json"
        checkpoint.write_text("{corrupt json!!")

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m2 = run_pilot(tmpdir, max_rows=1, resume=True)
        assert m2.resume_prior_accepted == 1
        assert any("corrupt_checkpoint" in e for e in m2.errors)


def test_corrupt_middle_jsonl_quarantined():
    """A corrupt record in the middle of JSONL is quarantined and file repaired."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        row1 = _make_row(case_metadata_id="id_1", indexable_text="Text one")
        row2 = _make_row(case_metadata_id="id_2", indexable_text="Text two")
        row3 = _make_row(case_metadata_id="id_3", indexable_text="Text three")
        _make_parquet_shard(shards_dir / "0000.parquet", [row1])
        _make_parquet_shard(shards_dir / "0001.parquet", [row2])
        _make_parquet_shard(shards_dir / "0002.parquet", [row3])
        shards = _mock_discover(shards_dir)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            run_pilot(tmpdir, max_rows=2, resume=False)

        silver = tmpdir / "silver" / "sumitedu" / "documents.jsonl"
        lines = silver.read_text().strip().split("\n")
        assert len(lines) == 2
        corrupted = lines[0] + "\n" + "GARBAGE LINE" + "\n" + lines[1] + "\n"
        silver.write_text(corrupted)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m2 = run_pilot(tmpdir, max_rows=3, resume=True)

        assert any("jsonl_quarantined" in e for e in m2.errors)
        repaired = silver.read_text()
        for line in repaired.strip().split("\n"):
            if line.strip():
                json.loads(line)


def test_final_jsonl_fully_parseable():
    """After a full run the Silver JSONL can be parsed line by line with counts matching."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        rows = [_make_row(case_metadata_id=f"id_{i}", indexable_text=f"Unique text {i}") for i in range(5)]
        _make_parquet_shard(shards_dir / "0000.parquet", rows)
        shards = _mock_discover(shards_dir)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            manifest = run_pilot(tmpdir, max_rows=10, resume=False)

        silver = tmpdir / "silver" / "sumitedu" / "documents.jsonl"
        lines = [l for l in silver.read_text().strip().split("\n") if l.strip()]
        parsed = [json.loads(l) for l in lines]
        assert len(parsed) == manifest.rows_accepted
        ids = [d["source_record_id"] for d in parsed]
        assert len(ids) == len(set(ids))


def test_interrupt_after_fsync_before_checkpoint_replace():
    """Interrupt after Silver fsync but during checkpoint atomic_write — no data loss."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        rows = [_make_row(case_metadata_id=f"id_{i}", indexable_text=f"Text {i}") for i in range(4)]
        _make_parquet_shard(shards_dir / "0000.parquet", rows[:2])
        _make_parquet_shard(shards_dir / "0001.parquet", rows[2:])
        shards = _mock_discover(shards_dir)

        call_count = [0]
        original_atomic = __import__("ingest_pilot").atomic_write_json

        def fail_on_second_checkpoint(path, data):
            if "checkpoint" in str(path):
                call_count[0] += 1
                if call_count[0] == 2:
                    raise OSError("simulated crash during second checkpoint write")
            return original_atomic(path, data)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard), \
             patch("ingest_pilot.atomic_write_json", side_effect=fail_on_second_checkpoint):
            try:
                run_pilot(tmpdir, max_rows=10, resume=False)
            except OSError:
                pass

        silver = tmpdir / "silver" / "sumitedu" / "documents.jsonl"
        pre_ids = set()
        if silver.exists():
            for line in silver.read_text().strip().split("\n"):
                if line.strip():
                    pre_ids.add(json.loads(line)["source_record_id"])

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m2 = run_pilot(tmpdir, max_rows=10, resume=True)

        post_lines = [l for l in silver.read_text().strip().split("\n") if l.strip()]
        post_ids = [json.loads(l)["source_record_id"] for l in post_lines]
        assert len(post_ids) == len(set(post_ids)), "duplicates after resume"
        for pid in pre_ids:
            assert pid in post_ids, f"record {pid} lost after resume"


def test_manifest_counters_match_silver_records():
    """Final manifest.rows_accepted equals actual Silver JSONL line count."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        rows = [_make_row(case_metadata_id=f"id_{i}", indexable_text=f"Unique text {i}") for i in range(7)]
        _make_parquet_shard(shards_dir / "0000.parquet", rows[:3])
        _make_parquet_shard(shards_dir / "0001.parquet", rows[3:])
        shards = _mock_discover(shards_dir)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            manifest = run_pilot(tmpdir, max_rows=10, resume=False)

        silver = tmpdir / "silver" / "sumitedu" / "documents.jsonl"
        lines = [l for l in silver.read_text().strip().split("\n") if l.strip()]
        assert len(lines) == manifest.rows_accepted

        manifest_json = tmpdir / "silver" / "sumitedu" / "manifest.json"
        saved = json.loads(manifest_json.read_text())
        assert saved["rows_accepted"] == len(lines)

        checkpoint = tmpdir / "silver" / "sumitedu" / "manifest.checkpoint.json"
        cp = json.loads(checkpoint.read_text())
        assert len(cp["completed_shards"]) == 2


def test_resume_after_complete_checkpoint():
    """Resume after all shards completed — no reprocessing, no duplicates."""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmpdir = Path(tmpdir)
        shards_dir = tmpdir / "shards"
        shards_dir.mkdir()

        rows = [_make_row(case_metadata_id=f"id_{i}", indexable_text=f"Text {i}") for i in range(3)]
        _make_parquet_shard(shards_dir / "0000.parquet", rows)
        shards = _mock_discover(shards_dir)

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m1 = run_pilot(tmpdir, max_rows=10, resume=False)
        assert m1.rows_accepted == 3

        with patch("ingest_pilot.discover_parquet_files", return_value=shards), \
             patch("ingest_pilot.download_shard", side_effect=_copy_shard):
            m2 = run_pilot(tmpdir, max_rows=10, resume=True)
        assert m2.resume_prior_accepted == 3

        silver = tmpdir / "silver" / "sumitedu" / "documents.jsonl"
        lines = [l for l in silver.read_text().strip().split("\n") if l.strip()]
        ids = [json.loads(l)["source_record_id"] for l in lines]
        assert len(ids) == len(set(ids))
        assert len(ids) == 3


def test_recover_jsonl_atomic_replacement():
    """Recovery writes to temp file and atomically replaces original."""
    with tempfile.TemporaryDirectory() as tmpdir:
        p = Path(tmpdir) / "docs.jsonl"
        good = {"text_hash": "aaa", "source_record_id": "1"}
        bad = "not json"
        p.write_text(json.dumps(good) + "\n" + bad + "\n")

        valid, quarantined = recover_jsonl(p)
        assert len(valid) == 1
        assert len(quarantined) == 1
        assert not p.with_suffix(".jsonl.recovery.tmp").exists()
        lines = [l for l in p.read_text().strip().split("\n") if l.strip()]
        assert len(lines) == 1
        json.loads(lines[0])


def test_recover_jsonl_crash_during_temp_write():
    """If temp file write fails, original JSONL is untouched."""
    with tempfile.TemporaryDirectory() as tmpdir:
        p = Path(tmpdir) / "docs.jsonl"
        good = {"text_hash": "aaa", "source_record_id": "1"}
        original_content = json.dumps(good) + "\n" + "bad line\n"
        p.write_text(original_content)

        original_open = os.open
        call_count = [0]

        def fail_on_tmp_open(path_str, flags, mode=0o644):
            if ".recovery.tmp" in path_str:
                call_count[0] += 1
                raise OSError("simulated disk full during recovery tmp write")
            return original_open(path_str, flags, mode)

        with patch("ingest_pilot.os.open", side_effect=fail_on_tmp_open):
            try:
                recover_jsonl(p)
                assert False, "should have raised"
            except OSError:
                pass

        assert p.read_text() == original_content


def test_recover_jsonl_crash_mid_write():
    """If os.write fails after partial data, original is byte-for-byte intact and tmp is cleaned."""
    with tempfile.TemporaryDirectory() as tmpdir:
        p = Path(tmpdir) / "docs.jsonl"
        good1 = {"text_hash": "aaa", "source_record_id": "1"}
        good2 = {"text_hash": "bbb", "source_record_id": "2"}
        original_content = json.dumps(good1) + "\n" + json.dumps(good2) + "\n" + "corrupt\n"
        p.write_text(original_content)
        original_bytes = p.read_bytes()

        original_write = os.write
        write_count = [0]

        def fail_on_second_record_write(fd, data):
            write_count[0] += 1
            if write_count[0] >= 2:
                raise OSError("simulated disk full mid-write")
            return original_write(fd, data)

        with patch("ingest_pilot.os.write", side_effect=fail_on_second_record_write):
            try:
                recover_jsonl(p)
                assert False, "should have raised"
            except OSError:
                pass

        assert p.read_bytes() == original_bytes
        assert not p.with_suffix(".jsonl.recovery.tmp").exists()


def test_recover_jsonl_crash_before_replace():
    """If crash after temp fsync but before os.replace, original is intact."""
    with tempfile.TemporaryDirectory() as tmpdir:
        p = Path(tmpdir) / "docs.jsonl"
        good = {"text_hash": "aaa", "source_record_id": "1"}
        original_content = json.dumps(good) + "\n" + "corrupt\n"
        p.write_text(original_content)

        original_replace = os.replace

        def fail_on_replace(src, dst):
            raise OSError("simulated crash before replace")

        with patch("ingest_pilot.os.replace", side_effect=fail_on_replace):
            try:
                recover_jsonl(p)
                assert False, "should have raised"
            except OSError:
                pass

        assert p.read_text() == original_content
        tmp = p.with_suffix(".jsonl.recovery.tmp")
        assert not tmp.exists()


def test_recover_jsonl_second_recovery_after_interrupted():
    """A second recovery succeeds after the first was interrupted."""
    with tempfile.TemporaryDirectory() as tmpdir:
        p = Path(tmpdir) / "docs.jsonl"
        good1 = {"text_hash": "aaa", "source_record_id": "1"}
        good2 = {"text_hash": "bbb", "source_record_id": "2"}
        content = json.dumps(good1) + "\n" + "corrupt middle\n" + json.dumps(good2) + "\n"
        p.write_text(content)

        call_count = [0]
        original_replace = os.replace

        def fail_first_replace(src, dst):
            call_count[0] += 1
            if call_count[0] == 1:
                raise OSError("first recovery interrupted")
            return original_replace(src, dst)

        with patch("ingest_pilot.os.replace", side_effect=fail_first_replace):
            try:
                recover_jsonl(p)
            except OSError:
                pass

        assert p.read_text() == content

        valid, quarantined = recover_jsonl(p)
        assert len(valid) == 2
        assert len(quarantined) == 1
        lines = [l for l in p.read_text().strip().split("\n") if l.strip()]
        assert len(lines) == 2
        for line in lines:
            json.loads(line)


def test_fsync_directory_suppresses_einval():
    """EINVAL (unsupported) is tolerated silently."""
    import errno as _errno
    with tempfile.TemporaryDirectory() as tmpdir:
        with patch("ingest_pilot.os.fsync", side_effect=OSError(_errno.EINVAL, "not supported")):
            _fsync_directory(Path(tmpdir))


def test_fsync_directory_propagates_eio():
    """EIO (genuine storage failure) is re-raised."""
    import errno as _errno
    with tempfile.TemporaryDirectory() as tmpdir:
        with patch("ingest_pilot.os.fsync", side_effect=OSError(_errno.EIO, "I/O error")):
            try:
                _fsync_directory(Path(tmpdir))
                assert False, "should have raised"
            except OSError as e:
                assert e.errno == _errno.EIO


def test_fsync_directory_propagates_enospc():
    """ENOSPC (disk full) is re-raised."""
    import errno as _errno
    with tempfile.TemporaryDirectory() as tmpdir:
        with patch("ingest_pilot.os.fsync", side_effect=OSError(_errno.ENOSPC, "no space")):
            try:
                _fsync_directory(Path(tmpdir))
                assert False, "should have raised"
            except OSError as e:
                assert e.errno == _errno.ENOSPC


if __name__ == "__main__":
    import pytest
    pytest.main([__file__, "-v"])
