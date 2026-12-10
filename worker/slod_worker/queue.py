"""Postgres job queue (the `jobs` table, written by the web app's enqueueJob).

Contract with the web app (src/server/lib/jobs.ts):
  * status: QUEUED -> RUNNING -> SUCCEEDED | FAILED (retry pending) | DEAD
  * columns are TIMESTAMP(3) WITHOUT TIME ZONE holding UTC; every session
    here runs with TimeZone=UTC so now() converts to the same clock.
  * updated_at has no database default (Prisma sets it client-side), so every
    write here sets it explicitly.

Claims are short transactions using FOR UPDATE SKIP LOCKED; no lock is held
while a job runs. Completion is fenced on locked_by, so a job whose lease was
reaped and re-claimed elsewhere cannot be completed twice.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb


@dataclass(frozen=True)
class ClaimedJob:
    id: str
    type: str
    payload: dict[str, Any]
    attempts: int
    max_attempts: int


def connect(database_url: str) -> psycopg.Connection:
    # Autocommit: reads outside `with conn.transaction()` never leave a
    # transaction open, and each transaction() block is a real BEGIN/COMMIT.
    return psycopg.connect(
        database_url, autocommit=True, row_factory=dict_row, options="-c TimeZone=UTC", application_name="slod-worker"
    )


# Job types queued by the scheduler rather than by a person.
BACKGROUND_TYPES = ("availability.check",)


def backoff_seconds(attempt: int) -> int:
    """30s, 60s, 120s ... capped at one hour."""
    return min(30 * 2 ** max(attempt - 1, 0), 3600)


def claim(conn: psycopg.Connection, worker_id: str, types: list[str]) -> ClaimedJob | None:
    with conn.transaction():
        row = conn.execute(
            """
            UPDATE jobs
               SET status = 'RUNNING', attempts = attempts + 1,
                   locked_at = (now() AT TIME ZONE 'UTC'), locked_by = %(worker)s,
                   updated_at = (now() AT TIME ZONE 'UTC')
             WHERE id = (
                   SELECT id FROM jobs
                    WHERE status IN ('QUEUED', 'FAILED')
                      -- run_after is TIMESTAMP(3), which Postgres rounds (not truncates): a job
                      -- enqueued "now" can sit up to 0.5 ms in the future. Allow for that.
                      AND run_after <= (now() AT TIME ZONE 'UTC') + interval '1 millisecond'
                      AND type = ANY(%(types)s)
                    -- Work someone is waiting for (an inspection, an upload, a requested
                    -- validation) goes before background monitoring.
                    ORDER BY (type = ANY(%(background)s)), run_after
                    FOR UPDATE SKIP LOCKED
                    LIMIT 1)
            RETURNING id::text, type, payload, attempts, max_attempts
            """,
            {"worker": worker_id, "types": types, "background": list(BACKGROUND_TYPES)},
        ).fetchone()
    if row is None:
        return None
    return ClaimedJob(row["id"], row["type"], row["payload"] or {}, row["attempts"], row["max_attempts"])


def reap_expired_leases(conn: psycopg.Connection, lease_seconds: int) -> int:
    """Return abandoned RUNNING jobs (crashed worker) to the queue, or to DEAD when out of attempts."""
    with conn.transaction():
        cur = conn.execute(
            """
            UPDATE jobs
               SET status = CASE WHEN attempts >= max_attempts THEN 'DEAD'::"JobStatus" ELSE 'FAILED'::"JobStatus" END,
                   last_error = 'lease_expired',
                   locked_at = NULL, locked_by = NULL,
                   run_after = (now() AT TIME ZONE 'UTC'),
                   finished_at = CASE WHEN attempts >= max_attempts THEN (now() AT TIME ZONE 'UTC') ELSE NULL END,
                   updated_at = (now() AT TIME ZONE 'UTC')
             WHERE status = 'RUNNING'
               AND locked_at < (now() AT TIME ZONE 'UTC') - make_interval(secs => %(lease)s)
            """,
            {"lease": lease_seconds},
        )
        return cur.rowcount


def complete(
    conn: psycopg.Connection,
    job: ClaimedJob,
    worker_id: str,
    result: dict[str, Any],
    apply: Callable[[psycopg.Connection], None] | None = None,
) -> bool:
    """Write the job's effects and mark it SUCCEEDED in one transaction. False if we lost the lease."""
    with conn.transaction():
        if not _still_ours(conn, job, worker_id):
            return False
        if apply is not None:
            apply(conn)
        conn.execute(
            """
            UPDATE jobs SET status = 'SUCCEEDED', result = %(result)s, last_error = NULL,
                   locked_at = NULL, locked_by = NULL,
                   finished_at = (now() AT TIME ZONE 'UTC'), updated_at = (now() AT TIME ZONE 'UTC')
             WHERE id = %(id)s
            """,
            {"id": job.id, "result": Jsonb(result)},
        )
    return True


def fail(
    conn: psycopg.Connection,
    job: ClaimedJob,
    worker_id: str,
    error_code: str,
    *,
    retryable: bool,
    on_dead: Callable[[psycopg.Connection], None] | None = None,
) -> str:
    """Record a failure. Returns the resulting status (FAILED = will retry, DEAD = gave up)."""
    dead = not retryable or job.attempts >= job.max_attempts
    status = "DEAD" if dead else "FAILED"
    with conn.transaction():
        if not _still_ours(conn, job, worker_id):
            return "LOST"
        if dead and on_dead is not None:
            on_dead(conn)
        conn.execute(
            """
            UPDATE jobs SET status = %(status)s::"JobStatus", last_error = %(error)s,
                   locked_at = NULL, locked_by = NULL,
                   run_after = (now() AT TIME ZONE 'UTC') + make_interval(secs => %(delay)s),
                   finished_at = CASE WHEN %(dead)s THEN (now() AT TIME ZONE 'UTC') ELSE NULL END,
                   updated_at = (now() AT TIME ZONE 'UTC')
             WHERE id = %(id)s
            """,
            {
                "id": job.id,
                "status": status,
                "error": error_code[:500],
                "delay": 0 if dead else backoff_seconds(job.attempts),
                "dead": dead,
            },
        )
    return status


def _still_ours(conn: psycopg.Connection, job: ClaimedJob, worker_id: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM jobs WHERE id = %s AND status = 'RUNNING' AND locked_by = %s FOR UPDATE",
        (job.id, worker_id),
    ).fetchone()
    return row is not None


def dumps(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), default=str)
