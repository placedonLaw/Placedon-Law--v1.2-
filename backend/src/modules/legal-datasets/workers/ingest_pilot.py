"""
PlacedOn Legal Dataset Ingestion Pilot
Acquires records from Sumitedu/indian-case-laws via direct Parquet download.

Storage layers:
  BRONZE: Raw Parquet shards as downloaded, checksums, download metadata.
  SILVER: Normalized LegalDocument records, dedup groups, validation errors.
  GOLD:   (future) Verified labels, curated retrieval corpus.

Usage:
  python3 ingest_pilot.py --output-dir /path/to/data --max-rows 1000
  python3 ingest_pilot.py --output-dir /path/to/data --max-rows 1000 --resume
"""

import argparse
import errno
import hashlib
import json
import os
import subprocess
import sys
import time
from dataclasses import dataclass, field, asdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

try:
    import pyarrow.parquet as pq
    import pyarrow as pa
except ImportError:
    sys.exit("pyarrow required: pip install pyarrow")

DATASET_ID = "Sumitedu/indian-case-laws"
HF_PARQUET_API = "https://datasets-server.huggingface.co/parquet"
LICENSE = "Apache-2.0"
LICENSE_REVIEW_STATE = "UNVERIFIED"

EXPECTED_COLUMNS = {
    "case_metadata_id", "indexable_text", "normalized_record_json",
    "court_name", "decision_date", "docket_number", "case_title",
    "cnr_number", "source_json_s3_url", "source_pdf_s3_url",
    "coram_members", "presiding_judge",
}


@dataclass
class IngestionManifest:
    dataset_id: str = DATASET_ID
    license: str = LICENSE
    license_review_state: str = LICENSE_REVIEW_STATE
    started_at: str = ""
    completed_at: str | None = None
    shards_downloaded: int = 0
    shards_skipped: int = 0
    rows_downloaded: int = 0
    rows_processed: int = 0
    rows_accepted: int = 0
    rows_duplicate: int = 0
    rows_validation_error: int = 0
    missing_index_text: int = 0
    missing_court: int = 0
    missing_date: int = 0
    missing_cnr: int = 0
    null_source_url: int = 0
    null_source_pdf_url: int = 0
    has_full_text: int = 0
    has_normalized_record: int = 0
    total_index_text_bytes: int = 0
    total_bronze_bytes: int = 0
    resume_prior_accepted: int = 0
    completed_shards: list[str] = field(default_factory=list)
    rows_duplicate_source_id: int = 0
    rows_duplicate_cnr_candidate: int = 0
    rows_duplicate_text_hash: int = 0
    rows_duplicate_full_text: int = 0
    rows_similarity_candidate: int = 0
    errors: list[str] = field(default_factory=list)
    throughput_rows_per_sec: float = 0.0
    schema_columns_found: list[str] = field(default_factory=list)
    schema_columns_missing: list[str] = field(default_factory=list)


def sha256_hex(data: bytes | str) -> str:
    if isinstance(data, str):
        data = data.encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def curl_json(url: str, timeout: int = 30) -> Any:
    result = subprocess.run(
        ["curl", "-sS", "--fail", "--max-time", str(timeout), "-L", url],
        capture_output=True, text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"curl failed (exit {result.returncode}): {result.stderr.strip()}")
    return json.loads(result.stdout)


def discover_parquet_files() -> list[dict[str, Any]]:
    url = f"{HF_PARQUET_API}?dataset={DATASET_ID.replace('/', '%2F')}"
    data = curl_json(url)
    return data.get("parquet_files", [])


def download_shard(shard_url: str, dest: Path, expected_size: int | None = None) -> None:
    """Download to .part, validate exact size + PyArrow metadata, then atomic rename."""
    part = dest.with_suffix(dest.suffix + ".part")
    try:
        result = subprocess.run(
            ["curl", "-sS", "--fail", "-L", "--max-time", "180", "-o", str(part), shard_url],
            capture_output=True, text=True,
        )
        if result.returncode != 0:
            raise RuntimeError(f"download failed (exit {result.returncode}): {result.stderr.strip()}")

        actual = part.stat().st_size
        if expected_size is not None and expected_size > 0 and actual != expected_size:
            raise RuntimeError(
                f"size mismatch: expected {expected_size} bytes, got {actual}"
            )

        try:
            meta = pq.read_metadata(part)
            if meta.num_rows < 0:
                raise RuntimeError("negative row count in Parquet metadata")
        except RuntimeError:
            raise
        except Exception as e:
            raise RuntimeError(f"invalid Parquet file: {e}") from e

        part.rename(dest)
    finally:
        if part.exists():
            part.unlink()


import re

_CNR_SUFFIX_RE = re.compile(r"_\d+_\d{4}-\d{2}-\d{2}$")


def normalize_cnr(cnr: str | None) -> str | None:
    """Strip OverTheLex-style _order_date suffix, uppercase, strip whitespace."""
    if not cnr:
        return None
    cnr = cnr.strip().upper()
    cnr = _CNR_SUFFIX_RE.sub("", cnr)
    return cnr or None


_FSYNC_DIR_BENIGN = {errno.EINVAL}
if hasattr(errno, "ENOTSUP"):
    _FSYNC_DIR_BENIGN.add(errno.ENOTSUP)
if hasattr(errno, "EOPNOTSUPP"):
    _FSYNC_DIR_BENIGN.add(errno.EOPNOTSUPP)


def _fsync_directory(path: Path) -> None:
    """Fsync a directory to ensure rename/unlink metadata is durable."""
    try:
        fd = os.open(str(path), os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    except OSError as e:
        if e.errno not in _FSYNC_DIR_BENIGN:
            raise


def atomic_write_json(path: Path, data: Any) -> None:
    """Write JSON through a temp file + fsync + atomic rename + dir fsync."""
    tmp = path.with_suffix(".tmp")
    content = json.dumps(data, indent=2, ensure_ascii=False)
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)
    try:
        os.write(fd, content.encode("utf-8"))
        os.fsync(fd)
    finally:
        os.close(fd)
    tmp.rename(path)
    _fsync_directory(path.parent)


def recover_jsonl(path: Path) -> tuple[list[dict[str, Any]], list[str]]:
    """Read JSONL, returning valid records and quarantined bad lines.

    - Blank lines are skipped.
    - An incomplete final line (no trailing newline) is truncated.
    - Malformed middle lines are quarantined, not silently dropped.
    After recovery the file is atomically replaced with only valid records.
    A crash before the replace leaves the original intact.
    """
    valid: list[dict[str, Any]] = []
    quarantined: list[str] = []
    if not path.exists():
        return valid, quarantined

    raw = path.read_text()
    if raw and not raw.endswith("\n"):
        last_nl = raw.rfind("\n")
        if last_nl >= 0:
            quarantined.append(raw[last_nl + 1:])
            raw = raw[: last_nl + 1]
        else:
            quarantined.append(raw)
            raw = ""

    for line in raw.split("\n"):
        line = line.strip()
        if not line:
            continue
        try:
            valid.append(json.loads(line))
        except json.JSONDecodeError:
            quarantined.append(line)

    # ponytail: atomic rewrite via temp file so a crash can't destroy valid records
    tmp = path.with_suffix(".jsonl.recovery.tmp")
    fd = os.open(str(tmp), os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)
    try:
        for doc in valid:
            data = (json.dumps(doc, ensure_ascii=False) + "\n").encode("utf-8")
            written = 0
            while written < len(data):
                written += os.write(fd, data[written:])
        os.fsync(fd)
    except BaseException:
        os.close(fd)
        try:
            tmp.unlink()
        except OSError:
            pass
        raise
    os.close(fd)
    try:
        os.replace(str(tmp), str(path))
    except BaseException:
        try:
            tmp.unlink()
        except OSError:
            pass
        raise
    _fsync_directory(path.parent)

    return valid, quarantined


def parse_normalized_record(raw: Any) -> dict[str, Any] | None:
    if raw is None:
        return None
    if isinstance(raw, str):
        try:
            return json.loads(raw)
        except (json.JSONDecodeError, ValueError):
            return None
    if isinstance(raw, dict):
        return raw
    return None


def check_schema(table: pa.Table) -> tuple[list[str], list[str]]:
    actual = set(table.schema.names)
    found = sorted(EXPECTED_COLUMNS & actual)
    missing = sorted(EXPECTED_COLUMNS - actual)
    return found, missing


def normalize_row(row: dict[str, Any]) -> dict[str, Any] | None:
    index_text = row.get("indexable_text") or ""
    if not isinstance(index_text, str) or not index_text.strip():
        return None

    index_text = index_text.strip()
    record_id = row.get("case_metadata_id") or row.get("parser_record_id") or ""
    if not record_id:
        return None

    judges_raw = row.get("coram_members")
    judges = list(judges_raw) if isinstance(judges_raw, list) else None

    nrj = parse_normalized_record(row.get("normalized_record_json"))

    # ponytail: no full judgment text in Parquet — PDF only
    return {
        "source_dataset": DATASET_ID,
        "source_record_id": str(record_id),
        "title": (row.get("case_title") or "").strip() or None,
        "index_text": index_text,
        "full_text": None,
        "normalized_record": nrj,
        "text_hash": sha256_hex(index_text),
        "text_kind": "index_summary",
        "court": (row.get("court_name") or "").strip() or None,
        "jurisdiction": "India",
        "date_decided": (row.get("decision_date") or "").strip() or None,
        "date_ingested": datetime.now(timezone.utc).isoformat(),
        "case_number": (row.get("docket_number") or "").strip() or None,
        "judges": judges,
        "cnr_number": (row.get("cnr_number") or "").strip() or None,
        "source_url": (row.get("source_json_s3_url") or "").strip() or None,
        "source_pdf_url": (row.get("source_pdf_s3_url") or "").strip() or None,
        "label_method": "rule_based",
        "verification_status": "unverified",
        "license_review_state": LICENSE_REVIEW_STATE,
        "license": LICENSE,
    }


def run_pilot(output_dir: Path, max_rows: int, resume: bool) -> IngestionManifest:
    bronze_dir = output_dir / "bronze" / "sumitedu"
    silver_dir = output_dir / "silver" / "sumitedu"
    bronze_dir.mkdir(parents=True, exist_ok=True)
    silver_dir.mkdir(parents=True, exist_ok=True)

    manifest = IngestionManifest(started_at=datetime.now(timezone.utc).isoformat())

    manifest_path = silver_dir / "manifest.json"
    seen_hashes: set[str] = set()
    seen_source_ids: set[str] = set()
    seen_cnrs: set[str] = set()
    existing_silver = silver_dir / "documents.jsonl"
    completed_shards: set[str] = set()

    # ponytail: checkpoint precedence — Silver JSONL is ground truth for
    # accepted count; for completed_shards, take the union of manifest +
    # checkpoint (checkpoint may be ahead if crash happened before final
    # manifest write).
    checkpoint_path = silver_dir / "manifest.checkpoint.json"

    if resume and existing_silver.exists():
        recovered, quarantined = recover_jsonl(existing_silver)
        for bad in quarantined:
            manifest.errors.append(f"jsonl_quarantined: {bad[:80]}")
        for doc in recovered:
            seen_hashes.add(doc["text_hash"])
            seen_source_ids.add(doc.get("source_record_id", ""))
            ncnr = normalize_cnr(doc.get("cnr_number"))
            if ncnr:
                seen_cnrs.add(ncnr)
        manifest.resume_prior_accepted = len(seen_source_ids)

    if resume:
        manifest_shards: set[str] = set()
        checkpoint_shards: set[str] = set()
        for src_path, label in [(manifest_path, "manifest"), (checkpoint_path, "checkpoint")]:
            if src_path.exists():
                try:
                    data = json.loads(src_path.read_text())
                    shards = set(data.get("completed_shards", []))
                except (json.JSONDecodeError, KeyError) as e:
                    manifest.errors.append(f"corrupt_{label}: {e}")
                    shards = set()
                if label == "manifest":
                    manifest_shards = shards
                else:
                    checkpoint_shards = shards
        completed_shards = manifest_shards | checkpoint_shards
        if completed_shards:
            print(f"Resuming: {manifest.resume_prior_accepted} accepted (from Silver), {len(completed_shards)} shards completed")

    print(f"Discovering Parquet files for {DATASET_ID}...")
    parquet_files = discover_parquet_files()
    total_mb = sum(f.get("size", 0) for f in parquet_files) / 1024 / 1024
    print(f"Found {len(parquet_files)} shards, total {total_mb:.1f} MB")

    new_accepted = 0
    target = max_rows - manifest.resume_prior_accepted if resume else max_rows
    if target <= 0:
        print("Already at or past max_rows target")
        manifest.completed_at = datetime.now(timezone.utc).isoformat()
        atomic_write_json(manifest_path, asdict(manifest))
        return manifest

    t0 = time.monotonic()

    with open(existing_silver, "a" if resume else "w") as silver_out:
        for i, pf in enumerate(parquet_files):
            if new_accepted >= target:
                break

            shard_name = pf["filename"]
            if shard_name in completed_shards:
                manifest.shards_skipped += 1
                continue
            shard_path = bronze_dir / shard_name
            checksum_path = bronze_dir / f"{shard_name}.sha256"
            expected_size = pf.get("size")

            if not shard_path.exists():
                print(f"  Downloading shard {i}/{len(parquet_files)}: {shard_name} ({(expected_size or 0) / 1024:.0f} KB)...")
                try:
                    download_shard(pf["url"], shard_path, expected_size)
                except Exception as e:
                    manifest.errors.append(f"shard_{i}_download: {e}")
                    continue

                file_hash = sha256_file(shard_path)
                checksum_path.write_text(f"{file_hash}  {shard_name}\n")
                manifest.total_bronze_bytes += shard_path.stat().st_size
            else:
                if checksum_path.exists():
                    expected_hash = checksum_path.read_text().split()[0]
                    actual_hash = sha256_file(shard_path)
                    if expected_hash != actual_hash:
                        manifest.errors.append(f"shard_{i}_checksum_mismatch: expected={expected_hash[:16]}... actual={actual_hash[:16]}...")
                        continue
                manifest.total_bronze_bytes += shard_path.stat().st_size

            manifest.shards_downloaded += 1
            manifest.rows_downloaded += pf.get("num_rows", 0) or 0

            try:
                table = pq.read_table(shard_path)
            except Exception as e:
                manifest.errors.append(f"shard_{i}_read: {e}")
                continue

            if not manifest.schema_columns_found:
                found, missing = check_schema(table)
                manifest.schema_columns_found = found
                manifest.schema_columns_missing = missing
                if missing:
                    print(f"  Schema drift: missing columns {missing}")

            rows = table.to_pydict()
            n_rows = table.num_rows
            keys = list(rows.keys())

            for row_idx in range(n_rows):
                if new_accepted >= target:
                    break

                manifest.rows_processed += 1
                row = {k: rows[k][row_idx] for k in keys}

                doc = normalize_row(row)
                if doc is None:
                    manifest.rows_validation_error += 1
                    manifest.missing_index_text += 1
                    continue

                if not doc["court"]:
                    manifest.missing_court += 1
                if not doc["date_decided"]:
                    manifest.missing_date += 1
                if not doc["cnr_number"]:
                    manifest.missing_cnr += 1
                if not doc["source_url"]:
                    manifest.null_source_url += 1
                if not doc["source_pdf_url"]:
                    manifest.null_source_pdf_url += 1
                if doc["full_text"]:
                    manifest.has_full_text += 1
                if doc["normalized_record"]:
                    manifest.has_normalized_record += 1

                sid = doc["source_record_id"]
                if sid in seen_source_ids:
                    manifest.rows_duplicate_source_id += 1
                    manifest.rows_duplicate += 1
                    continue

                ncnr = normalize_cnr(doc.get("cnr_number"))
                if ncnr and ncnr in seen_cnrs:
                    manifest.rows_duplicate_cnr_candidate += 1

                is_text_hash_dup = doc["text_hash"] in seen_hashes
                if is_text_hash_dup:
                    manifest.rows_duplicate_text_hash += 1
                    if doc.get("full_text"):
                        manifest.rows_duplicate_full_text += 1
                        manifest.rows_duplicate += 1
                        continue

                seen_hashes.add(doc["text_hash"])
                seen_source_ids.add(sid)
                if ncnr:
                    seen_cnrs.add(ncnr)
                idx_text = doc.get("index_text") or ""
                if idx_text:
                    manifest.total_index_text_bytes += len(idx_text.encode("utf-8"))
                new_accepted += 1

                silver_out.write(json.dumps(doc, ensure_ascii=False) + "\n")

            # ponytail: flush + fsync Silver BEFORE writing checkpoint
            silver_out.flush()
            os.fsync(silver_out.fileno())
            _fsync_directory(silver_dir)

            completed_shards.add(shard_name)
            manifest.completed_shards = sorted(completed_shards)
            manifest.rows_accepted = manifest.resume_prior_accepted + new_accepted
            atomic_write_json(checkpoint_path, asdict(manifest))
            del table

    manifest.rows_accepted = manifest.resume_prior_accepted + new_accepted
    manifest.completed_shards = sorted(completed_shards)
    elapsed = time.monotonic() - t0
    manifest.throughput_rows_per_sec = round(manifest.rows_processed / max(elapsed, 0.001), 1)
    manifest.completed_at = datetime.now(timezone.utc).isoformat()

    atomic_write_json(manifest_path, asdict(manifest))
    print(f"\nManifest written to {manifest_path}")
    return manifest


def main():
    parser = argparse.ArgumentParser(description="PlacedOn legal dataset ingestion pilot")
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--max-rows", type=int, default=1000)
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()

    manifest = run_pilot(args.output_dir, args.max_rows, args.resume)

    print("\n=== INGESTION RESULTS ===")
    print(f"Dataset:          {manifest.dataset_id}")
    print(f"License:          {manifest.license} (review: {manifest.license_review_state})")
    print(f"Shards:           {manifest.shards_downloaded} downloaded, {manifest.shards_skipped} skipped")
    print(f"Rows downloaded:  {manifest.rows_downloaded}")
    print(f"Rows processed:   {manifest.rows_processed}")
    print(f"Rows accepted:    {manifest.rows_accepted} (new: {manifest.rows_accepted - manifest.resume_prior_accepted})")
    print(f"Rows duplicate:   {manifest.rows_duplicate}")
    print(f"Rows invalid:     {manifest.rows_validation_error}")
    print(f"Missing fields:")
    print(f"  Index text:     {manifest.missing_index_text}")
    print(f"  Court:          {manifest.missing_court}")
    print(f"  Date:           {manifest.missing_date}")
    print(f"  CNR:            {manifest.missing_cnr}")
    print(f"  Source URL:     {manifest.null_source_url}")
    print(f"  Source PDF URL: {manifest.null_source_pdf_url}")
    print(f"Content analysis:")
    print(f"  Has full text:         {manifest.has_full_text}")
    print(f"  Has normalized record: {manifest.has_normalized_record}")
    print(f"Index text volume: {manifest.total_index_text_bytes / 1024 / 1024:.2f} MB")
    print(f"Bronze volume:     {manifest.total_bronze_bytes / 1024 / 1024:.1f} MB")
    print(f"Throughput:        {manifest.throughput_rows_per_sec} rows/sec")
    print(f"Schema found:      {manifest.schema_columns_found}")
    print(f"Schema missing:    {manifest.schema_columns_missing}")
    print(f"Errors:            {len(manifest.errors)}")
    for err in manifest.errors:
        print(f"  - {err}")
    print(f"Duration:          {manifest.started_at} → {manifest.completed_at}")


if __name__ == "__main__":
    main()
