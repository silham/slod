"""repo.inspect — retrieve public metadata for a submission's repository URL.

Payload: {"submissionId": uuid, "url": str}

The result is written back only if the submission still points at the same
URL and is still editable (DRAFT / NEEDS_CHANGES), so a slow inspection can
never overwrite a newer URL or touch a submission already under review.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from .. import VERSION
from ..adapters.providers import identify
from ..errors import JobError, OutcomeError
from ..net.safe_fetch import SafeFetcher, check_url
from . import Context, Outcome, register

WRITE_BACK = """
UPDATE submissions
   SET inspection_status = %(status)s::"InspectionStatus",
       inspection_error = %(error)s,
       retrieved_metadata = COALESCE(%(metadata)s, retrieved_metadata),
       detected_provider = COALESCE(%(provider)s::"HostingProvider", detected_provider),
       inspected_at = (now() AT TIME ZONE 'UTC'),
       updated_at = (now() AT TIME ZONE 'UTC')
 WHERE id = %(id)s
   AND inspected_url = %(url)s
   AND status IN ('DRAFT', 'NEEDS_CHANGES')
"""


def _payload(payload: dict[str, Any]) -> tuple[str, str]:
    sid, url = payload.get("submissionId"), payload.get("url")
    try:
        uuid.UUID(str(sid))
    except ValueError as err:
        raise JobError("bad_payload", retryable=False) from err
    if not isinstance(url, str):
        raise JobError("bad_payload", retryable=False)
    return str(sid), url


def _writer(sid: str, url: str, *, status: str, error: str | None, metadata: dict | None, provider: str | None):
    def apply(conn: psycopg.Connection) -> None:
        conn.execute(
            WRITE_BACK,
            {
                "id": sid,
                "url": url,
                "status": status,
                "error": error,
                "metadata": Jsonb(metadata) if metadata is not None else None,
                "provider": provider,
            },
        )

    return apply


@register("repo.inspect")
class RepoInspect:
    def run(self, ctx: Context, payload: dict[str, Any]) -> Outcome:
        sid, url = _payload(payload)
        fetcher: SafeFetcher = ctx.services.get("fetcher") or SafeFetcher()
        try:
            check_url(url)
            adapter, ref = identify(url)
            meta = adapter.fetch_metadata(ref, fetcher)  # type: ignore[attr-defined]
        except OutcomeError as err:
            return Outcome(
                {"outcome": "failed", "code": err.code},
                _writer(sid, url, status="FAILED", error=err.code, metadata=None, provider=None),
            )
        data = meta.to_json() | {"inspectorVersion": VERSION}
        return Outcome(
            {"outcome": "succeeded", "provider": meta.provider},
            _writer(sid, url, status="SUCCEEDED", error=None, metadata=data, provider=meta.provider),
        )

    def on_dead(self, payload: dict[str, Any], error_code: str) -> Callable[[psycopg.Connection], None] | None:
        try:
            sid, url = _payload(payload)
        except JobError:
            return None
        code = error_code if error_code.startswith("provider_") else "inspection_unavailable"
        return _writer(sid, url, status="FAILED", error=code, metadata=None, provider=None)
