"""file.validate: check an uploaded file in quarantine and accept or reject it.

Payload: {"fileId": uuid, "submissionId": uuid}

Order: size -> checksum -> content signature and archive limits (no
decompression) -> virus scan -> parse as data. A file is accepted only after
every step passed, including a completed ClamAV scan; if the scanner or
storage is unavailable the job is retried, and if it never recovers the file
is rejected (on_dead), never accepted.

Accepted files are written to ``datasets/<submission>/<file>.<ext>`` from the
local copy that was checked and scanned, never copied from the quarantine key:
its presigned PUT may still be valid, so the object there could have been
replaced after we downloaded it. The quarantine object is then deleted.
Rejected files are deleted.
"""

from __future__ import annotations

import hashlib
import logging
import tempfile
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from .. import VERSION
from ..errors import JobError, OutcomeError
from ..scan.clamd import ClamdScanner, Scanner
from ..storage import ObjectStore, S3Store
from ..validate.files import (
    ALLOWED_EXTENSIONS,
    ArchiveLimits,
    check_archive,
    check_signature,
    detect_mime,
    extension,
    read_archive,
    read_data,
)
from . import Context, Outcome, register

log = logging.getLogger("slod_worker.file_validate")

LOAD = """
SELECT id::text, submission_id::text, storage_key, byte_size, status::text
  FROM submission_files WHERE id = %s AND submission_id = %s
"""
MARK_VALIDATING = """
UPDATE submission_files SET status = 'VALIDATING', updated_at = (now() AT TIME ZONE 'UTC')
 WHERE id = %s AND status IN ('QUARANTINED', 'VALIDATING')
"""
ACCEPT = """
UPDATE submission_files
   SET status = 'ACCEPTED', storage_key = %(key)s, detected_mime_type = %(mime)s, checksum_sha256 = %(sha)s,
       report = %(report)s, rejection_reason = NULL, updated_at = (now() AT TIME ZONE 'UTC')
 WHERE id = %(id)s AND status = 'VALIDATING'
"""
REJECT = """
UPDATE submission_files
   SET status = 'REJECTED', rejection_reason = %(code)s, detected_mime_type = COALESCE(%(mime)s, detected_mime_type),
       checksum_sha256 = COALESCE(%(sha)s, checksum_sha256), updated_at = (now() AT TIME ZONE 'UTC')
 WHERE id = %(id)s AND status IN ('QUARANTINED', 'VALIDATING')
"""


def _payload(payload: dict[str, Any]) -> tuple[str, str]:
    fid, sid = payload.get("fileId"), payload.get("submissionId")
    try:
        uuid.UUID(str(fid))
        uuid.UUID(str(sid))
    except ValueError as err:
        raise JobError("bad_payload", retryable=False) from err
    return str(fid), str(sid)


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while chunk := f.read(1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


def _quietly(action: Callable[[], None]) -> None:
    try:
        action()
    except JobError as err:
        log.warning("storage cleanup failed: %s", err)


def _reject(fid: str, key: str, store: ObjectStore, code: str, mime: str | None, sha: str | None) -> Outcome:
    def apply(conn: psycopg.Connection) -> None:
        conn.execute(REJECT, {"id": fid, "code": code, "mime": mime, "sha": sha})
        _quietly(lambda: store.delete(key))

    return Outcome({"outcome": "rejected", "code": code}, apply)


@register("file.validate")
class FileValidate:
    def run(self, ctx: Context, payload: dict[str, Any]) -> Outcome:
        fid, sid = _payload(payload)
        row = ctx.conn.execute(LOAD, (fid, sid)).fetchone()
        if row is None or row["status"] not in ("QUARANTINED", "VALIDATING"):
            return Outcome({"outcome": "skipped", "reason": "file_missing" if row is None else row["status"]})
        key: str = row["storage_key"]
        ext = extension(key)
        if ext not in ALLOWED_EXTENSIONS or not key.startswith(f"quarantine/{sid}/"):
            raise JobError("bad_storage_key", retryable=False)
        ctx.conn.execute(MARK_VALIDATING, (fid,))

        store: ObjectStore = ctx.services.get("store") or S3Store(ctx.config)
        scanner: Scanner = ctx.services.get("scanner") or ClamdScanner(ctx.config.clamd_host, ctx.config.clamd_port)
        limits = ArchiveLimits(
            max_entries=ctx.config.zip_max_entries,
            max_total_uncompressed=ctx.config.zip_max_total_uncompressed,
            max_entry_uncompressed=ctx.config.zip_max_entry_uncompressed,
            max_ratio=ctx.config.zip_max_ratio,
            max_depth=ctx.config.zip_max_depth,
        )

        mime: str | None = None
        sha: str | None = None
        with tempfile.TemporaryDirectory(prefix="slod-file-") as tmp:
            path = Path(tmp) / f"upload.{ext}"
            try:
                size = store.download(key, path, ctx.config.max_upload_bytes)
                if size != int(row["byte_size"]):
                    raise OutcomeError("upload_size_mismatch")
                sha = _sha256(path)
                mime = detect_mime(path)
                check_signature(path, ext, mime)
                entries = check_archive(path, limits) if ext == "zip" else None
                if ext == "xlsx":
                    check_archive(path, limits, xlsx=True)
                signature = scanner.scan(path)
                if signature is not None:
                    log.warning("file %s infected: %s", fid, signature)
                    raise OutcomeError("file_infected")
                report = read_archive(path, entries, limits) if entries is not None else read_data(path, ext)
            except OutcomeError as err:
                return _reject(fid, key, store, err.code, mime, sha)

            report |= {"format": ext, "validatorVersion": VERSION}
            destination = f"datasets/{sid}/{fid}.{ext}"
            store.upload(path, destination)

        def apply(conn: psycopg.Connection) -> None:
            updated = conn.execute(
                ACCEPT, {"id": fid, "key": destination, "mime": mime, "sha": sha, "report": Jsonb(report)}
            )
            if updated.rowcount == 0:
                # Removed by the contributor while we were checking it: keep nothing.
                _quietly(lambda: store.delete(destination))
            _quietly(lambda: store.delete(key))

        return Outcome({"outcome": "accepted", "format": ext, "rowCount": report.get("rowCount")}, apply)

    def on_dead(self, payload: dict[str, Any], error_code: str) -> Callable[[psycopg.Connection], None] | None:
        try:
            fid, _ = _payload(payload)
        except JobError:
            return None
        code = "scan_unavailable" if error_code.startswith("scan_") else "internal_error"

        def apply(conn: psycopg.Connection) -> None:
            conn.execute(REJECT, {"id": fid, "code": code, "mime": None, "sha": None})

        return apply
