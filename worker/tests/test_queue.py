"""Queue contract tests against the real `jobs` table (compose postgres).

Rows are inserted the way the web app's Prisma enqueueJob writes them. Each
test uses its own job type so it never touches real jobs.
"""

from __future__ import annotations

import os
import threading
import uuid
from collections.abc import Iterator
from typing import Any

import psycopg
import pytest
from psycopg.types.json import Jsonb

from slod_worker import queue
from slod_worker.config import Config
from slod_worker.errors import JobError
from slod_worker.jobs import Context, Outcome
from slod_worker.loop import run_one
from tests.conftest import require_db

pytestmark = pytest.mark.db

DB_URL = os.environ.get("DATABASE_URL", "")


@pytest.fixture
def conn() -> Iterator[psycopg.Connection]:
    if not DB_URL:
        require_db("DATABASE_URL not set")
    c = queue.connect(DB_URL)
    yield c
    c.close()


@pytest.fixture
def job_type(conn: psycopg.Connection) -> Iterator[str]:
    t = f"test.{uuid.uuid4().hex[:12]}"
    yield t
    conn.execute("DELETE FROM jobs WHERE type = %s", (t,))


def enqueue(conn: psycopg.Connection, job_type: str, payload: dict | None = None, *, max_attempts: int = 5) -> str:
    # Mirrors Prisma: updated_at is supplied by the client, run_after/created_at use defaults.
    row = conn.execute(
        """INSERT INTO jobs (type, payload, max_attempts, updated_at)
           VALUES (%s, %s, %s, now() AT TIME ZONE 'UTC') RETURNING id::text""",
        (job_type, Jsonb(payload or {}), max_attempts),
    ).fetchone()
    return row["id"]


def get(conn: psycopg.Connection, job_id: str) -> dict[str, Any]:
    return conn.execute("SELECT * FROM jobs WHERE id = %s", (job_id,)).fetchone()


def make_ready(conn: psycopg.Connection, job_id: str) -> None:
    conn.execute(
        "UPDATE jobs SET run_after = (now() AT TIME ZONE 'UTC') - interval '1 second' WHERE id = %s",
        (job_id,),
    )


def test_claim_complete_roundtrip(conn: psycopg.Connection, job_type: str) -> None:
    job_id = enqueue(conn, job_type, {"x": 1})
    job = queue.claim(conn, "w1", [job_type])
    assert job is not None and job.id == job_id and job.payload == {"x": 1} and job.attempts == 1
    row = get(conn, job_id)
    assert row["status"] == "RUNNING" and row["locked_by"] == "w1"
    assert queue.complete(conn, job, "w1", {"ok": True})
    row = get(conn, job_id)
    assert row["status"] == "SUCCEEDED" and row["result"] == {"ok": True}
    assert row["locked_by"] is None and row["finished_at"] is not None
    assert row["updated_at"] >= row["created_at"]


def test_only_listed_types_are_claimed(conn: psycopg.Connection, job_type: str) -> None:
    enqueue(conn, job_type)
    assert queue.claim(conn, "w1", [f"{job_type}.other"]) is None


def test_future_jobs_wait(conn: psycopg.Connection, job_type: str) -> None:
    job_id = enqueue(conn, job_type)
    conn.execute("UPDATE jobs SET run_after = (now() AT TIME ZONE 'UTC') + interval '1 hour' WHERE id = %s", (job_id,))
    assert queue.claim(conn, "w1", [job_type]) is None


def test_retryable_failure_backs_off_then_dies(conn: psycopg.Connection, job_type: str) -> None:
    job_id = enqueue(conn, job_type, max_attempts=2)
    job = queue.claim(conn, "w1", [job_type])
    assert queue.fail(conn, job, "w1", "storage_unavailable", retryable=True) == "FAILED"
    row = get(conn, job_id)
    assert row["status"] == "FAILED" and row["last_error"] == "storage_unavailable"
    assert queue.claim(conn, "w1", [job_type]) is None  # backing off
    make_ready(conn, job_id)
    dead_calls: list[str] = []
    job = queue.claim(conn, "w1", [job_type])
    assert job.attempts == 2
    status = queue.fail(
        conn, job, "w1", "storage_unavailable", retryable=True, on_dead=lambda c: dead_calls.append("x")
    )
    assert status == "DEAD" and dead_calls == ["x"]
    assert get(conn, job_id)["finished_at"] is not None


def test_non_retryable_failure_dies_immediately(conn: psycopg.Connection, job_type: str) -> None:
    job_id = enqueue(conn, job_type)
    job = queue.claim(conn, "w1", [job_type])
    assert queue.fail(conn, job, "w1", "bad_payload", retryable=False) == "DEAD"
    assert get(conn, job_id)["status"] == "DEAD"


def test_expired_lease_is_reaped_and_late_completion_is_fenced(conn: psycopg.Connection, job_type: str) -> None:
    job_id = enqueue(conn, job_type)
    stale = queue.claim(conn, "crashed-worker", [job_type])
    conn.execute("UPDATE jobs SET locked_at = (now() AT TIME ZONE 'UTC') - interval '2 hours' WHERE id = %s", (job_id,))
    assert queue.reap_expired_leases(conn, lease_seconds=900) >= 1
    assert get(conn, job_id)["status"] == "FAILED"
    fresh = queue.claim(conn, "w2", [job_type])
    assert fresh is not None and fresh.attempts == 2
    applied: list[str] = []
    # The crashed worker comes back and tries to finish: refused, effects not applied.
    assert not queue.complete(conn, stale, "crashed-worker", {"late": True}, lambda c: applied.append("late"))
    assert applied == []
    assert queue.complete(conn, fresh, "w2", {"ok": True}, lambda c: applied.append("fresh"))
    assert applied == ["fresh"] and get(conn, job_id)["result"] == {"ok": True}


def test_concurrent_claims_never_share_a_job(conn: psycopg.Connection, job_type: str) -> None:
    ids = {enqueue(conn, job_type) for _ in range(20)}
    claimed: list[str] = []
    lock = threading.Lock()

    def worker(name: str) -> None:
        c = queue.connect(DB_URL)
        try:
            while (job := queue.claim(c, name, [job_type])) is not None:
                with lock:
                    claimed.append(job.id)
        finally:
            c.close()

    threads = [threading.Thread(target=worker, args=(f"w{i}",)) for i in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(claimed) == sorted(ids)  # every job exactly once


def test_run_one_applies_outcome_in_the_completing_transaction(conn: psycopg.Connection, job_type: str) -> None:
    marker = f"marker-{uuid.uuid4().hex[:8]}"

    class Writes:
        def run(self, ctx: Context, payload: dict) -> Outcome:
            def apply(c: psycopg.Connection) -> None:
                c.execute(
                    "UPDATE jobs SET payload = payload || jsonb_build_object('applied', %s::text) WHERE type = %s",
                    (marker, job_type),
                )

            return Outcome({"echo": payload["v"]}, apply)

        def on_dead(self, payload: dict, code: str) -> None:
            return None

    job_id = enqueue(conn, job_type, {"v": 7})
    config = Config(database_url=DB_URL, worker_id="w-run")
    assert run_one(conn, config, {job_type: Writes()}) == "SUCCEEDED"
    row = get(conn, job_id)
    assert row["result"] == {"echo": 7}
    assert row["payload"]["applied"] == marker  # apply() ran, committed with the SUCCEEDED status


def test_run_one_job_error_and_crash(conn: psycopg.Connection, job_type: str) -> None:
    class Flaky:
        def run(self, ctx: Context, payload: dict) -> Outcome:
            if payload["mode"] == "infra":
                raise JobError("scanner_unavailable")
            raise ValueError("bug")

        def on_dead(self, payload: dict, code: str) -> None:
            return None

    config = Config(database_url=DB_URL, worker_id="w-run")
    a = enqueue(conn, job_type, {"mode": "infra"})
    assert run_one(conn, config, {job_type: Flaky()}) == "FAILED"
    assert get(conn, a)["last_error"] == "scanner_unavailable"
    conn.execute("DELETE FROM jobs WHERE id = %s", (a,))
    b = enqueue(conn, job_type, {"mode": "bug"})
    assert run_one(conn, config, {job_type: Flaky()}) == "FAILED"
    assert get(conn, b)["last_error"] == "internal_error"  # never the exception text
