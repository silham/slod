"""dataset.validate — run the §8.2 checks on a published dataset and record a validation run.

Payload: {"runId": uuid}

The web app creates the validation_runs row (QUEUED) and enqueues this job in
the same transaction. The job marks the run RUNNING, does its slow work with
no transaction open (downloads, parsing, link checks), then writes every
result row and the COMPLETED status in the fenced apply, so a run is either
fully recorded or not at all. A run whose job dies is marked FAILED.

Failed checks do not fail the run: COMPLETED means "all checks were attempted
and recorded". The run snapshots the dataset version it checked.

Files: SLOD-hosted files are read from storage; external files are downloaded
through safe_fetch to a temporary file, only if they fit the size cap. Every
file passes the same signature and archive-limit checks as uploads before it
is parsed. Nothing is ever executed, and no catalogue field is changed.
"""

from __future__ import annotations

import hashlib
import logging
import tempfile
import time
import uuid
import zipfile
from collections.abc import Callable
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import psycopg
from psycopg.types.json import Jsonb

from .. import VERSION
from ..errors import JobError, OutcomeError
from ..monitor.availability import AVAILABLE, UNAVAILABLE, probe_link, probe_repository
from ..net.safe_fetch import FetchError, Limits, SafeFetcher
from ..storage import ObjectStore, S3Store
from ..validate import checks as c
from ..validate.files import (
    ALLOWED_EXTENSIONS,
    DATA_EXTENSIONS,
    ArchiveLimits,
    _is_metadata_entry,
    check_archive,
    check_signature,
    detect_mime,
    extension,
)
from . import Context, Outcome, register

log = logging.getLogger("slod_worker.dataset_validate")

MAX_ARCHIVE_ENTRIES_ANALYSED = 3

LOAD_RUN = """
SELECT id::text, dataset_id::text, status::text, kind::text FROM validation_runs WHERE id = %s
"""
MARK_RUNNING = """
UPDATE validation_runs SET status = 'RUNNING', started_at = (now() AT TIME ZONE 'UTC')
 WHERE id = %s AND status IN ('QUEUED', 'RUNNING')
"""
LOAD_DATASET = """
SELECT id::text, version, title, summary, description, license_id, license_name, license_url,
       redistribution_notes, temporal_start, temporal_end, temporal_coverage_note, geographic_coverage,
       creator_name, publisher_name, extraction_method, transformation_process, cleaning_procedures,
       data_dictionary, repository_url
  FROM datasets WHERE id = %s
"""
LOAD_SOURCES = """
SELECT count(*) AS n,
       array_remove(array_agg(DISTINCT p.url) FILTER (WHERE p.url IS NOT NULL), NULL) AS urls
  FROM dataset_sources ds LEFT JOIN publications p ON p.id = ds.publication_id
 WHERE ds.dataset_id = %s
"""
LOAD_FILES = """
SELECT id::text, format, storage_key, download_url, access_url, checksum_sha256
  FROM dataset_distributions
 WHERE dataset_id = %s AND kind = 'DATA'
 ORDER BY sort_order, created_at
"""
INSERT_RESULT = """
INSERT INTO validation_results (run_id, distribution_id, check_key, severity, outcome, message, details, created_at)
VALUES (%(run)s, %(dist)s, %(key)s, %(severity)s::"ValidationSeverity", %(outcome)s::"ValidationOutcome",
        %(message)s, %(details)s, (now() AT TIME ZONE 'UTC'))
"""
COMPLETE = """
UPDATE validation_runs
   SET status = 'COMPLETED', finished_at = (now() AT TIME ZONE 'UTC'), summary = %(summary)s,
       dataset_version = %(version)s, validator_version = %(validator)s
 WHERE id = %(id)s AND status = 'RUNNING'
"""
MARK_FAILED = """
UPDATE validation_runs
   SET status = 'FAILED', finished_at = (now() AT TIME ZONE 'UTC'), summary = %(summary)s
 WHERE id = %(id)s AND status IN ('QUEUED', 'RUNNING')
"""


def _payload(payload: dict[str, Any]) -> str:
    rid = payload.get("runId")
    try:
        uuid.UUID(str(rid))
    except ValueError as err:
        raise JobError("bad_payload", retryable=False) from err
    return str(rid)


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


def _file_extension(row: dict[str, Any]) -> str | None:
    for candidate in (row.get("storage_key"), urlsplit(row.get("download_url") or "").path):
        ext = extension(candidate or "")
        if ext in ALLOWED_EXTENSIONS:
            return ext
    fmt = (row.get("format") or "").strip().lower()
    return fmt if fmt in ALLOWED_EXTENSIONS else None


class Budget:
    def __init__(self, seconds: int) -> None:
        self.deadline = time.monotonic() + seconds

    def left(self) -> float:
        return self.deadline - time.monotonic()


# ── Dataset-level checks ─────────────────────────────────────────────────────


def repository_check(url: str | None, fetcher: SafeFetcher) -> c.CheckResult:
    if not url:
        return c.CheckResult("repository_availability", c.OPTIONAL, c.SKIPPED, "no_repository")
    probe = probe_repository(url, fetcher)
    if probe.status == AVAILABLE:
        return c.CheckResult("repository_availability", c.OPTIONAL, c.PASS, "reachable")
    outcome = c.FAIL if probe.status == UNAVAILABLE else c.ERROR
    message = "unreachable" if probe.status == UNAVAILABLE else "check_error"
    return c.CheckResult("repository_availability", c.OPTIONAL, outcome, message, {"code": probe.code})


def source_urls_check(urls: list[str], fetcher: SafeFetcher, budget: Budget, limit: int) -> c.CheckResult:
    if not urls:
        return c.CheckResult("source_url_availability", c.OPTIONAL, c.SKIPPED, "no_source_urls")
    reachable = unreachable = undetermined = 0
    for url in urls[:limit]:
        if budget.left() < 30:
            undetermined += 1
            continue
        probe = probe_link(url, fetcher)
        if probe.status == AVAILABLE:
            reachable += 1
        elif probe.status == UNAVAILABLE:
            unreachable += 1
        else:
            undetermined += 1
    details = {"checked": min(len(urls), limit), "reachable": reachable, "unreachable": unreachable}
    if undetermined:
        details["undetermined"] = undetermined
    if unreachable:
        return c.CheckResult("source_url_availability", c.OPTIONAL, c.WARN, "some_unreachable", details)
    if reachable == 0:
        return c.CheckResult("source_url_availability", c.OPTIONAL, c.ERROR, "check_error", details)
    return c.CheckResult("source_url_availability", c.OPTIONAL, c.PASS, "all_reachable", details)


# ── File checks ──────────────────────────────────────────────────────────────


def _integrity(path: Path, ext: str, hosted: bool, stored_sha: str | None, limits: ArchiveLimits):
    """Signature and archive limits, then the checksum. Returns (result, zip entries or None)."""
    entries = None
    try:
        check_signature(path, ext, detect_mime(path))
        if ext == "zip":
            entries = check_archive(path, limits)
        elif ext == "xlsx":
            check_archive(path, limits, xlsx=True)
    except OutcomeError as err:
        return c.CheckResult("file_integrity", c.REQUIRED, c.FAIL, err.code), None
    sha = _sha256(path)
    if stored_sha and sha != stored_sha.lower():
        if hosted:
            return c.CheckResult("file_integrity", c.REQUIRED, c.FAIL, "checksum_mismatch"), None
        # An external file can change upstream without anything being wrong.
        return c.CheckResult("file_integrity", c.REQUIRED, c.WARN, "checksum_changed"), entries
    message = "checksum_match" if stored_sha else "signature_ok"
    return c.CheckResult("file_integrity", c.REQUIRED, c.PASS, message), entries


def _analyse(path: Path, ext: str, dictionary: Any) -> list[c.CheckResult]:
    try:
        loaded = c.load_frame(path, ext)
    except OutcomeError as err:
        return [c.CheckResult("file_readability", c.REQUIRED, c.FAIL, err.code)]
    return c.data_checks(loaded, dictionary)


def _analyse_archive(path: Path, entries: list[zipfile.ZipInfo], dictionary: Any) -> list[c.CheckResult]:
    data = [i for i in entries if extension(i.filename) in DATA_EXTENSIONS and not _is_metadata_entry(i.filename)]
    if not data:
        return [c.CheckResult("file_readability", c.REQUIRED, c.FAIL, "archive_no_data")]
    results: list[c.CheckResult] = []
    with zipfile.ZipFile(path) as zf, tempfile.TemporaryDirectory(prefix="slod-entry-") as tmp:
        for n, info in enumerate(data[:MAX_ARCHIVE_ENTRIES_ANALYSED]):
            ext = extension(info.filename) or ""
            target = Path(tmp) / f"entry-{n}.{ext}"  # never the entry's own name
            with zf.open(info) as src, target.open("wb") as out:
                while chunk := src.read(1024 * 1024):
                    out.write(chunk)
            try:
                check_signature(target, ext, detect_mime(target))
                entry_results = _analyse(target, ext, dictionary)
            except OutcomeError as err:
                entry_results = [c.CheckResult("file_readability", c.REQUIRED, c.FAIL, err.code)]
            results += [r.for_distribution(None, info.filename) for r in entry_results]
            target.unlink()
    return results


def file_checks(
    row: dict[str, Any],
    dictionary: Any,
    *,
    store: ObjectStore | None,
    fetcher: SafeFetcher,
    config: Any,
    budget: Budget,
    limits: ArchiveLimits,
) -> list[c.CheckResult]:
    """All checks for one data distribution. Never raises for a problem with the file itself."""
    ext = _file_extension(row)
    if ext is None:
        return c.skipped_file("format_not_supported", {"format": (row.get("format") or "")[:20]})
    hosted = bool(row.get("storage_key"))
    url = row.get("download_url")
    if not hosted and not url:
        return c.skipped_file("no_download_link")
    if budget.left() < 60:
        return [c.CheckResult("file_readability", c.REQUIRED, c.ERROR, "time_budget")]
    with tempfile.TemporaryDirectory(prefix="slod-check-") as tmp:
        path = Path(tmp) / f"data.{ext}"
        try:
            if hosted:
                assert store is not None
                store.download(row["storage_key"], path, config.max_upload_bytes)
            else:
                lim = Limits(
                    max_bytes=config.validation_max_external_bytes,
                    total_timeout=min(180.0, budget.left() - 30),
                    read_timeout=30.0,
                )
                res = fetcher.download(url, path, limits=lim)
                if not 200 <= res.status < 300:
                    return [
                        c.CheckResult(
                            "file_readability", c.REQUIRED, c.ERROR, "download_failed", {"httpStatus": res.status}
                        )
                    ]
        except FetchError as err:
            if err.code == "too_large":
                return c.skipped_file("too_large", {"maxBytes": config.validation_max_external_bytes})
            return [c.CheckResult("file_readability", c.REQUIRED, c.ERROR, "download_failed", {"code": err.code})]
        except (JobError, OutcomeError) as err:
            return [c.CheckResult("file_readability", c.REQUIRED, c.ERROR, "download_failed", {"code": err.code})]

        integrity, entries = _integrity(path, ext, hosted, row.get("checksum_sha256"), limits)
        if integrity.outcome == c.FAIL:
            return [integrity, c.CheckResult("file_readability", c.REQUIRED, c.SKIPPED, "integrity_failed")]
        try:
            rest = _analyse_archive(path, entries, dictionary) if ext == "zip" else _analyse(path, ext, dictionary)
        except Exception:  # noqa: BLE001 — a parser bug on one file must not lose the whole run
            log.exception("analysis failed for distribution %s", row["id"])
            rest = [c.CheckResult("file_readability", c.REQUIRED, c.ERROR, "analysis_failed")]
        return [integrity, *rest]


# ── The job ──────────────────────────────────────────────────────────────────


def run_checks(ctx: Context, dataset_id: str) -> tuple[str, list[c.CheckResult]]:
    conn = ctx.conn
    dataset = conn.execute(LOAD_DATASET, (dataset_id,)).fetchone()
    if dataset is None:
        raise JobError("dataset_missing", retryable=False)
    sources = conn.execute(LOAD_SOURCES, (dataset_id,)).fetchone()
    files = conn.execute(LOAD_FILES, (dataset_id,)).fetchall()
    config = ctx.config
    budget = Budget(config.validation_budget_seconds)
    fetcher: SafeFetcher = ctx.services.get("fetcher") or SafeFetcher()
    store: ObjectStore | None = ctx.services.get("store")
    if store is None and any(f["storage_key"] for f in files):
        store = S3Store(config)
    limits = ArchiveLimits(
        max_entries=config.zip_max_entries,
        max_total_uncompressed=config.zip_max_total_uncompressed,
        max_entry_uncompressed=config.zip_max_entry_uncompressed,
        max_ratio=config.zip_max_ratio,
        max_depth=config.zip_max_depth,
    )
    dictionary = dataset["data_dictionary"]

    results = [
        c.metadata_completeness(dataset, int(sources["n"])),
        c.license_information(dataset),
        repository_check(dataset["repository_url"], fetcher),
        source_urls_check(list(sources["urls"] or []), fetcher, budget, config.validation_max_source_urls),
    ]
    if not files:
        results += c.skipped_file("no_data_files")
    for n, row in enumerate(files):
        if n >= config.validation_max_files:
            found = c.skipped_file("file_limit", {"limit": config.validation_max_files})
        else:
            found = file_checks(
                row, dictionary, store=store, fetcher=fetcher, config=config, budget=budget, limits=limits
            )
        results += [r.for_distribution(row["id"]) if r.distribution_id is None else r for r in found]
    return dataset["version"], results


def _write(run_id: str, version: str, results: list[c.CheckResult]) -> Callable[[psycopg.Connection], None]:
    summary = c.summarize(results)

    def apply(conn: psycopg.Connection) -> None:
        updated = conn.execute(
            COMPLETE, {"id": run_id, "summary": Jsonb(summary), "version": version, "validator": VERSION}
        )
        if updated.rowcount == 0:
            return  # the run was failed or removed meanwhile: record nothing
        for r in results:
            conn.execute(
                INSERT_RESULT,
                {
                    "run": run_id,
                    "dist": r.distribution_id,
                    "key": r.key,
                    "severity": r.severity,
                    "outcome": r.outcome,
                    "message": r.message,
                    "details": Jsonb(r.details) if r.details else None,
                },
            )

    return apply


@register("dataset.validate")
class DatasetValidate:
    def run(self, ctx: Context, payload: dict[str, Any]) -> Outcome:
        run_id = _payload(payload)
        run = ctx.conn.execute(LOAD_RUN, (run_id,)).fetchone()
        if run is None or run["kind"] != "AUTOMATED" or run["status"] not in ("QUEUED", "RUNNING"):
            return Outcome({"outcome": "skipped", "reason": "run_missing" if run is None else run["status"]})
        if run["dataset_id"] is None:
            raise JobError("bad_payload", retryable=False)
        ctx.conn.execute(MARK_RUNNING, (run_id,))
        version, results = run_checks(ctx, run["dataset_id"])
        summary = c.summarize(results)
        return Outcome({"outcome": "completed", **summary}, _write(run_id, version, results))

    def on_dead(self, payload: dict[str, Any], error_code: str) -> Callable[[psycopg.Connection], None] | None:
        try:
            run_id = _payload(payload)
        except JobError:
            return None

        def apply(conn: psycopg.Connection) -> None:
            conn.execute(MARK_FAILED, {"id": run_id, "summary": Jsonb({"error": error_code})})

        return apply
