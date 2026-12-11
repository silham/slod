"""Object storage (Cloudflare R2 in production, an S3 gateway locally) for uploaded files.

The worker is the only component that reads uploaded bytes and the only one
that moves a file out of ``quarantine/``.
"""

from __future__ import annotations

from pathlib import Path
from typing import Protocol

from .config import Config
from .errors import JobError, OutcomeError

CHUNK = 1024 * 1024


class ObjectStore(Protocol):
    def download(self, key: str, dest: Path, max_bytes: int) -> int: ...

    def upload(self, src: Path, key: str) -> None: ...

    def delete(self, key: str) -> None: ...


class S3Store:
    def __init__(self, config: Config) -> None:
        import boto3
        from botocore.config import Config as BotoConfig

        if not (config.s3_endpoint and config.s3_bucket and config.s3_access_key and config.s3_secret_key):
            raise JobError("storage_not_configured", retryable=False)
        self.bucket = config.s3_bucket
        self.client = boto3.client(
            "s3",
            endpoint_url=config.s3_endpoint,
            region_name=config.s3_region,
            aws_access_key_id=config.s3_access_key,
            aws_secret_access_key=config.s3_secret_key,
            config=BotoConfig(
                signature_version="s3v4",
                s3={"addressing_style": "path"},
                retries={"max_attempts": 3, "mode": "standard"},
                connect_timeout=10,
                read_timeout=60,
            ),
        )

    def _error(self, err: Exception) -> Exception:
        from botocore.exceptions import ClientError

        if isinstance(err, ClientError) and err.response.get("Error", {}).get("Code") in ("NoSuchKey", "404"):
            return OutcomeError("upload_missing")
        return JobError("storage_unavailable", str(err))

    def download(self, key: str, dest: Path, max_bytes: int) -> int:
        """Stream an object to ``dest``, stopping as soon as it exceeds ``max_bytes``."""
        try:
            body = self.client.get_object(Bucket=self.bucket, Key=key)["Body"]
            total = 0
            with dest.open("wb") as out:
                for chunk in body.iter_chunks(CHUNK):
                    total += len(chunk)
                    if total > max_bytes:
                        raise OutcomeError("file_too_large")
                    out.write(chunk)
            return total
        except OutcomeError:
            raise
        except Exception as err:  # noqa: BLE001 - mapped to a job/outcome error
            raise self._error(err) from err

    def upload(self, src: Path, key: str) -> None:
        """Write a local file to ``key``. Used to promote the exact bytes that were scanned."""
        try:
            with src.open("rb") as body:
                self.client.put_object(Bucket=self.bucket, Key=key, Body=body, ContentType="application/octet-stream")
        except Exception as err:  # noqa: BLE001
            raise JobError("storage_unavailable", str(err)) from err

    def delete(self, key: str) -> None:
        try:
            self.client.delete_object(Bucket=self.bucket, Key=key)
        except Exception as err:  # noqa: BLE001
            raise JobError("storage_unavailable", str(err)) from err
