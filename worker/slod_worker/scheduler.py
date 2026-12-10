"""Periodic work the worker queues for itself: availability checks for published datasets (§13.4).

Every tick, under a transaction-scoped advisory lock (so several workers never
queue the same work twice), it queues availability.check for a small batch of
published datasets that have something to check and whose latest check is
older than the interval, oldest first. A dataset with a check already pending
(QUEUED, RUNNING, or FAILED awaiting retry) is skipped. A job that dies records
an ERROR check (see availability_check.on_dead), so it waits a full interval too.
"""

from __future__ import annotations

import psycopg

LOCK_KEY = "slod.scheduler.availability"

QUEUE_DUE = """
WITH due AS (
  SELECT d.id, last.checked_at
    FROM datasets d
    LEFT JOIN LATERAL (
         SELECT max(rc.checked_at) AS checked_at FROM repository_checks rc WHERE rc.dataset_id = d.id
    ) last ON true
   WHERE d.publication_status = 'PUBLISHED'
     AND (d.repository_url IS NOT NULL
          OR EXISTS (SELECT 1 FROM dataset_distributions dd WHERE dd.dataset_id = d.id AND dd.storage_key IS NULL))
     AND (last.checked_at IS NULL
          OR last.checked_at < (now() AT TIME ZONE 'UTC') - make_interval(hours => %(hours)s))
     AND NOT EXISTS (
         SELECT 1 FROM jobs j
          WHERE j.type = 'availability.check'
            AND j.status IN ('QUEUED', 'RUNNING', 'FAILED')
            AND j.payload->>'datasetId' = d.id::text)
   ORDER BY last.checked_at NULLS FIRST, d.id
   LIMIT %(batch)s
)
INSERT INTO jobs (type, payload, status, run_after, max_attempts, created_at, updated_at)
SELECT 'availability.check', jsonb_build_object('datasetId', id::text), 'QUEUED',
       (now() AT TIME ZONE 'UTC'), 3, (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')
  FROM due
"""


def queue_availability_checks(conn: psycopg.Connection, *, interval_hours: int, batch: int) -> int:
    """Queue due availability checks. Returns how many were queued (0 if another worker holds the lock)."""
    with conn.transaction():
        locked = conn.execute("SELECT pg_try_advisory_xact_lock(hashtext(%s)) AS ok", (LOCK_KEY,)).fetchone()
        if not locked["ok"]:
            return 0
        return conn.execute(QUEUE_DUE, {"hours": interval_hours, "batch": batch}).rowcount
