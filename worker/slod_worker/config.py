"""Worker configuration, read once from the environment."""

from __future__ import annotations

import os
import socket
from dataclasses import dataclass, field


def _int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    return int(raw) if raw else default


@dataclass(frozen=True)
class Config:
    database_url: str
    worker_id: str = field(default_factory=lambda: f"{socket.gethostname()}:{os.getpid()}")
    poll_seconds: float = 2.0
    # A RUNNING job whose lease is older than this is presumed abandoned.
    lease_seconds: int = 900
    # Object storage (Cloudflare R2 in production, MinIO locally).
    s3_endpoint: str | None = None
    s3_region: str = "auto"
    s3_bucket: str | None = None
    s3_access_key: str | None = None
    s3_secret_key: str | None = None
    # ClamAV daemon.
    clamd_host: str = "clamav"
    clamd_port: int = 3310
    # Upload validation limits (keep in step with the web app's limits).
    max_upload_bytes: int = 100 * 1024 * 1024
    zip_max_entries: int = 1000
    zip_max_total_uncompressed: int = 400 * 1024 * 1024  # <= clamd MaxScanSize
    zip_max_entry_uncompressed: int = 100 * 1024 * 1024  # <= clamd MaxFileSize
    zip_max_ratio: int = 100
    zip_max_depth: int = 1
    # dataset.validate: a run must finish well inside the job lease.
    validation_budget_seconds: int = 600
    validation_max_files: int = 5
    validation_max_external_bytes: int = 50 * 1024 * 1024
    validation_max_source_urls: int = 10
    # Availability monitoring (§13.4): how often each published dataset is checked,
    # and how many checks the scheduler queues per tick (small, so contributors' jobs go first).
    availability_interval_hours: int = 24
    scheduler_seconds: int = 300
    scheduler_batch: int = 20

    @classmethod
    def from_env(cls) -> Config:
        url = (
            os.environ.get("WORKER_DATABASE_URL")
            or os.environ.get("DIRECT_DATABASE_URL")
            or os.environ.get("DATABASE_URL")
        )
        if not url:
            raise RuntimeError("Set WORKER_DATABASE_URL, DIRECT_DATABASE_URL or DATABASE_URL")
        return cls(
            database_url=url,
            poll_seconds=float(os.environ.get("WORKER_POLL_SECONDS", "2")),
            lease_seconds=_int("WORKER_LEASE_SECONDS", 900),
            s3_endpoint=os.environ.get("S3_ENDPOINT") or None,
            s3_region=os.environ.get("S3_REGION", "auto"),
            s3_bucket=os.environ.get("S3_BUCKET") or None,
            s3_access_key=os.environ.get("S3_ACCESS_KEY_ID") or None,
            s3_secret_key=os.environ.get("S3_SECRET_ACCESS_KEY") or None,
            clamd_host=os.environ.get("CLAMD_HOST", "clamav"),
            clamd_port=_int("CLAMD_PORT", 3310),
            max_upload_bytes=_int("UPLOAD_MAX_BYTES", 100 * 1024 * 1024),
            zip_max_entries=_int("ZIP_MAX_ENTRIES", 1000),
            zip_max_total_uncompressed=_int("ZIP_MAX_TOTAL_BYTES", 400 * 1024 * 1024),
            zip_max_entry_uncompressed=_int("ZIP_MAX_ENTRY_BYTES", 100 * 1024 * 1024),
            validation_budget_seconds=_int("VALIDATION_BUDGET_SECONDS", 600),
            validation_max_files=_int("VALIDATION_MAX_FILES", 5),
            validation_max_external_bytes=_int("VALIDATION_MAX_EXTERNAL_BYTES", 50 * 1024 * 1024),
            availability_interval_hours=_int("AVAILABILITY_INTERVAL_HOURS", 24),
            scheduler_seconds=_int("SCHEDULER_SECONDS", 300),
            scheduler_batch=_int("SCHEDULER_BATCH", 20),
        )
