"""availability.check — is a published dataset's repository (and each external file link) still reachable?

Payload: {"datasetId": uuid}

Stores, per §13.4: a repository_checks row per URL (last checked date and
status), and on each external distribution its availability status, last
check and last successful check. The repository row carries the repository's
current public metadata from its provider adapter, so the latest AVAILABLE row
is the "last known repository metadata" (this is also the metadata sync).

A failed check never unpublishes or edits the dataset: the live record only
changes through a reviewed submission. Old check rows are pruned, always
keeping the newest successful one per URL.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

from ..errors import JobError
from ..monitor.availability import AVAILABLE, ERROR, Probe, probe_link, probe_repository
from ..net.safe_fetch import SafeFetcher
from . import Context, Outcome, register

MAX_LINKS = 20
KEEP_PER_URL = 10

LOAD_DATASET = """
SELECT id::text, repository_url FROM datasets WHERE id = %s AND publication_status = 'PUBLISHED'
"""
LOAD_LINKS = """
SELECT id::text, COALESCE(download_url, access_url) AS url
  FROM dataset_distributions
 WHERE dataset_id = %s AND storage_key IS NULL
 ORDER BY sort_order, created_at
"""
INSERT_CHECK = """
INSERT INTO repository_checks
       (dataset_id, distribution_id, url, status, http_status, response_time_ms, error, metadata, checked_at)
VALUES (%(dataset)s, %(dist)s, %(url)s, %(status)s::"AvailabilityStatus", %(http)s, %(ms)s, %(error)s,
        %(metadata)s, (now() AT TIME ZONE 'UTC'))
"""
UPDATE_DISTRIBUTION = """
UPDATE dataset_distributions
   SET availability_status = %(status)s::"AvailabilityStatus",
       last_checked_at = (now() AT TIME ZONE 'UTC'),
       last_successful_check_at = CASE WHEN %(ok)s THEN (now() AT TIME ZONE 'UTC') ELSE last_successful_check_at END,
       last_known_metadata = CASE WHEN %(ok)s THEN COALESCE(%(metadata)s, last_known_metadata)
                                  ELSE last_known_metadata END
 WHERE id = %(id)s
"""
# Per URL and distribution: the repository and a distribution sharing its URL keep their own history.
PRUNE = """
DELETE FROM repository_checks
 WHERE dataset_id = %(dataset)s
   AND id NOT IN (
       SELECT id FROM (
              SELECT id, row_number() OVER (PARTITION BY url, distribution_id ORDER BY checked_at DESC) AS n
                FROM repository_checks WHERE dataset_id = %(dataset)s) recent
        WHERE n <= %(keep)s)
   AND id NOT IN (
       SELECT DISTINCT ON (url, distribution_id) id FROM repository_checks
        WHERE dataset_id = %(dataset)s AND status = 'AVAILABLE'
        ORDER BY url, distribution_id, checked_at DESC)
"""
RECORD_DEAD = """
INSERT INTO repository_checks (dataset_id, url, status, error, checked_at)
SELECT id, COALESCE(repository_url, 'unknown'), 'ERROR', %(error)s, (now() AT TIME ZONE 'UTC')
  FROM datasets WHERE id = %(dataset)s
"""


def _payload(payload: dict[str, Any]) -> str:
    did = payload.get("datasetId")
    try:
        uuid.UUID(str(did))
    except ValueError as err:
        raise JobError("bad_payload", retryable=False) from err
    return str(did)


def _params(dataset_id: str, dist_id: str | None, url: str, probe: Probe) -> dict[str, Any]:
    return {
        "dataset": dataset_id,
        "dist": dist_id,
        "url": url[:2048],
        "status": probe.status,
        "http": probe.http_status,
        "ms": probe.response_ms,
        "error": probe.code,
        "metadata": Jsonb(probe.metadata) if probe.metadata else None,
    }


@register("availability.check")
class AvailabilityCheck:
    def run(self, ctx: Context, payload: dict[str, Any]) -> Outcome:
        dataset_id = _payload(payload)
        dataset = ctx.conn.execute(LOAD_DATASET, (dataset_id,)).fetchone()
        if dataset is None:
            return Outcome({"outcome": "skipped", "reason": "not_published"})
        fetcher: SafeFetcher = ctx.services.get("fetcher") or SafeFetcher()

        checks: list[tuple[str | None, str, Probe]] = []
        probed: dict[str, Probe] = {}
        repo = dataset["repository_url"]
        if repo:
            probed[repo] = probe_repository(repo, fetcher)
            checks.append((None, repo, probed[repo]))
        for row in ctx.conn.execute(LOAD_LINKS, (dataset_id,)).fetchall()[:MAX_LINKS]:
            url = row["url"]
            if not url:
                continue
            # A URL already probed (the repository, or another distribution) is not fetched again;
            # each distribution still gets its own row and status.
            if url not in probed:
                probed[url] = probe_link(url, fetcher)
            checks.append((row["id"], url, probed[url]))
        if not checks:
            return Outcome({"outcome": "skipped", "reason": "nothing_to_check"})

        def apply(conn: psycopg.Connection) -> None:
            for dist_id, url, probe in checks:
                conn.execute(INSERT_CHECK, _params(dataset_id, dist_id, url, probe))
                if dist_id is not None:
                    conn.execute(
                        UPDATE_DISTRIBUTION,
                        {
                            "id": dist_id,
                            "status": probe.status,
                            "ok": probe.status == AVAILABLE,
                            "metadata": Jsonb(probe.metadata) if probe.metadata and dist_id else None,
                        },
                    )
            conn.execute(PRUNE, {"dataset": dataset_id, "keep": KEEP_PER_URL})

        counts = {s: sum(1 for *_, p in checks if p.status == s) for s in (AVAILABLE, "UNAVAILABLE", ERROR)}
        return Outcome({"outcome": "checked", **counts}, apply)

    def on_dead(self, payload: dict[str, Any], error_code: str) -> Callable[[psycopg.Connection], None] | None:
        # Record the failure, so the scheduler waits a full interval instead of re-queueing every tick.
        try:
            dataset_id = _payload(payload)
        except JobError:
            return None

        def apply(conn: psycopg.Connection) -> None:
            conn.execute(RECORD_DEAD, {"dataset": dataset_id, "error": error_code[:200]})

        return apply
