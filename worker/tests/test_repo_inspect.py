"""repo.inspect end to end against the database, with a scripted network."""

from __future__ import annotations

import os
from collections.abc import Iterator
from pathlib import Path

import psycopg
import pytest
from psycopg.types.json import Jsonb

from slod_worker import queue
from slod_worker.config import Config
from slod_worker.jobs import load_all
from slod_worker.loop import run_one
from slod_worker.net.safe_fetch import SafeFetcher
from tests.conftest import require_db
from tests.fakes import PUBLIC, FakeOpener, FakeRaw, resolver_for

pytestmark = pytest.mark.db

DB_URL = os.environ.get("DATABASE_URL", "")
FIXTURES = Path(__file__).parent / "fixtures" / "providers"
URL = "https://zenodo.org/records/10337741"


@pytest.fixture
def conn() -> Iterator[psycopg.Connection]:
    if not DB_URL:
        require_db("DATABASE_URL not set")
    c = queue.connect(DB_URL)
    yield c
    c.close()


@pytest.fixture
def submission(conn: psycopg.Connection) -> Iterator[str]:
    user = conn.execute("SELECT id FROM users ORDER BY created_at LIMIT 1").fetchone()
    if user is None:
        require_db("needs at least one user (run the seed or pnpm e2e:users)")
    row = conn.execute(
        """INSERT INTO submissions (type, submitter_id, repository_url, inspected_url, inspection_status, updated_at)
           VALUES ('EXTERNAL_REPOSITORY', %s, %s, %s, 'PENDING', now() AT TIME ZONE 'UTC') RETURNING id::text""",
        (user["id"], URL, URL),
    ).fetchone()
    yield row["id"]
    conn.execute("DELETE FROM submissions WHERE id = %s", (row["id"],))
    conn.execute("DELETE FROM jobs WHERE payload->>'submissionId' = %s", (row["id"],))


def enqueue(conn: psycopg.Connection, sid: str, url: str = URL) -> None:
    conn.execute(
        """INSERT INTO jobs (type, payload, updated_at) VALUES ('repo.inspect', %s, now() AT TIME ZONE 'UTC')""",
        (Jsonb({"submissionId": sid, "url": url}),),
    )


def services(status: int = 200) -> dict:
    body = (FIXTURES / "zenodo-record-10337741.json").read_bytes()
    opener = FakeOpener({("zenodo.org", "/api/records/10337741"): FakeRaw(status, {}, [body])})
    return {"fetcher": SafeFetcher(resolver_for({"zenodo.org": [PUBLIC]}), opener)}


def run(conn: psycopg.Connection, svc: dict) -> str | None:
    config = Config(database_url=DB_URL, worker_id="test-inspect")
    handlers = {"repo.inspect": load_all()["repo.inspect"]}
    return run_one(conn, config, handlers, svc)


def sub(conn: psycopg.Connection, sid: str) -> dict:
    return conn.execute("SELECT * FROM submissions WHERE id = %s", (sid,)).fetchone()


def test_success_writes_metadata(conn: psycopg.Connection, submission: str) -> None:
    enqueue(conn, submission)
    assert run(conn, services()) == "SUCCEEDED"
    row = sub(conn, submission)
    assert row["inspection_status"] == "SUCCEEDED" and row["inspection_error"] is None
    assert row["detected_provider"] == "ZENODO"
    assert row["retrieved_metadata"]["title"] == "Sri Lanka"
    assert row["retrieved_metadata"]["license_hint"] == "cc-by-4.0"
    assert row["inspected_at"] is not None


def test_not_found_is_a_recorded_outcome(conn: psycopg.Connection, submission: str) -> None:
    enqueue(conn, submission)
    assert run(conn, services(404)) == "SUCCEEDED"  # the job worked; the repository is missing
    row = sub(conn, submission)
    assert row["inspection_status"] == "FAILED" and row["inspection_error"] == "repository_not_found"


def test_stale_url_result_is_discarded(conn: psycopg.Connection, submission: str) -> None:
    enqueue(conn, submission)
    # The contributor replaced the URL while the job was queued.
    conn.execute("UPDATE submissions SET inspected_url = 'https://github.com/a/b' WHERE id = %s", (submission,))
    assert run(conn, services()) == "SUCCEEDED"
    row = sub(conn, submission)
    assert row["retrieved_metadata"] is None and row["inspection_status"] == "PENDING"


def test_submitted_submission_is_not_modified(conn: psycopg.Connection, submission: str) -> None:
    enqueue(conn, submission)
    conn.execute("UPDATE submissions SET status = 'SUBMITTED' WHERE id = %s", (submission,))
    assert run(conn, services()) == "SUCCEEDED"
    assert sub(conn, submission)["retrieved_metadata"] is None


def test_provider_outage_retries_then_reports(conn: psycopg.Connection, submission: str) -> None:
    enqueue(conn, submission)
    conn.execute("UPDATE jobs SET max_attempts = 1 WHERE payload->>'submissionId' = %s", (submission,))
    assert run(conn, services(503)) == "DEAD"
    row = sub(conn, submission)
    assert row["inspection_status"] == "FAILED" and row["inspection_error"] == "provider_unavailable"


def test_private_address_url_never_reaches_the_network(conn: psycopg.Connection, submission: str) -> None:
    bad = "http://169.254.169.254/latest/meta-data/"
    conn.execute("UPDATE submissions SET inspected_url = %s WHERE id = %s", (bad, submission))
    enqueue(conn, submission, bad)
    opener = FakeOpener({})
    assert run(conn, {"fetcher": SafeFetcher(resolver_for({}), opener)}) == "SUCCEEDED"
    assert opener.calls == []
    assert sub(conn, submission)["inspection_error"] == "private_address"
