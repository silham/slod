"""dataset.validate, availability.check and the scheduler against the database.

Each test runs inside one transaction that is rolled back, so nothing is left
behind and the scheduler test can set aside the demo datasets.
Handlers are called directly (the fenced loop is covered by test_queue).
"""

from __future__ import annotations

import hashlib
import os
from collections.abc import Iterator

import psycopg
import pytest
from psycopg.rows import dict_row

from slod_worker import queue, scheduler
from slod_worker.config import Config
from slod_worker.jobs import Context, load_all
from tests.conftest import require_db
from tests.fakes import FakeRaw, FakeStore
from tests.test_availability import fetcher, raw
from tests.test_checks import clean_csv

pytestmark = pytest.mark.db

DB_URL = os.environ.get("DATABASE_URL", "")
CSV = clean_csv().encode()
HTML = b"<html><head><title>Rainfall records</title></head></html>"


@pytest.fixture
def tx() -> Iterator[psycopg.Connection]:
    if not DB_URL:
        require_db("DATABASE_URL not set")
    conn = psycopg.connect(DB_URL, autocommit=False, row_factory=dict_row, options="-c TimeZone=UTC")
    yield conn
    conn.rollback()
    conn.close()


@pytest.fixture
def dataset(tx: psycopg.Connection) -> str:
    category = tx.execute("SELECT id FROM categories ORDER BY created_at LIMIT 1").fetchone()
    contributor = tx.execute("SELECT id FROM contributor_profiles ORDER BY created_at LIMIT 1").fetchone()
    if category is None or contributor is None:
        require_db("needs the seeded categories and a contributor profile")
    return tx.execute(
        """INSERT INTO datasets (slug, title, summary, description, category_id, contributor_id, updated_at)
           VALUES ('worker-test-' || gen_random_uuid(), 'Rainfall', 'Monthly rainfall', 'Readings', %s, %s,
                   now() AT TIME ZONE 'UTC')
           RETURNING id::text""",
        (category["id"], contributor["id"]),
    ).fetchone()["id"]


def add_distribution(tx: psycopg.Connection, dataset_id: str, **cols: object) -> str:
    values = {
        "title": "File",
        "format": "CSV",
        "hosting_provider": "SLOD",
        "access_url": "https://slod.example/api/out/distribution/x",
    } | cols
    names = ", ".join(values)
    marks = ", ".join(f"%({k})s" for k in values)
    return tx.execute(
        f"""INSERT INTO dataset_distributions (dataset_id, {names}, updated_at)
            VALUES (%(dataset_id)s, {marks}, now() AT TIME ZONE 'UTC') RETURNING id::text""",  # noqa: S608
        {"dataset_id": dataset_id} | values,
    ).fetchone()["id"]


def new_run(tx: psycopg.Connection, dataset_id: str) -> str:
    return tx.execute(
        "INSERT INTO validation_runs (dataset_id, validator_version) VALUES (%s, 'pending') RETURNING id::text",
        (dataset_id,),
    ).fetchone()["id"]


def context(tx: psycopg.Connection, **services: object) -> Context:
    config = Config(database_url=DB_URL, worker_id="test-quality", validation_max_external_bytes=1000)
    return Context(config=config, conn=tx, services=dict(services))


def execute(handler_type: str, ctx: Context, payload: dict) -> dict:
    outcome = load_all()[handler_type].run(ctx, payload)
    if outcome.apply is not None:
        with ctx.conn.transaction():
            outcome.apply(ctx.conn)
    return outcome.result


def results(tx: psycopg.Connection, run_id: str) -> dict[tuple[str, str | None], dict]:
    rows = tx.execute(
        "SELECT *, distribution_id::text AS dist FROM validation_results WHERE run_id = %s", (run_id,)
    ).fetchall()
    return {(r["check_key"], r["dist"]): r for r in rows}


# ── dataset.validate ─────────────────────────────────────────────────────────


def test_validates_a_hosted_file_and_records_the_run(tx: psycopg.Connection, dataset: str) -> None:
    key = "datasets/test/rain.csv"
    dist = add_distribution(tx, dataset, storage_key=key, checksum_sha256=hashlib.sha256(CSV).hexdigest())
    run = new_run(tx, dataset)
    result = execute(
        "dataset.validate", context(tx, store=FakeStore({key: CSV}), fetcher=fetcher({})[0]), {"runId": run}
    )
    assert result["outcome"] == "completed"

    row = tx.execute("SELECT * FROM validation_runs WHERE id = %s", (run,)).fetchone()
    assert row["status"] == "COMPLETED" and row["dataset_version"] == "1.0.0"
    assert row["started_at"] is not None and row["finished_at"] is not None
    assert row["validator_version"] != "pending"
    assert row["summary"]["requiredFailed"] == 2  # no licence, no source link

    found = results(tx, run)
    assert found[("license_information", None)]["outcome"] == "FAIL"
    assert found[("metadata_completeness", None)]["outcome"] == "FAIL"
    assert found[("repository_availability", None)]["message"] == "no_repository"
    assert found[("file_integrity", dist)]["message"] == "checksum_match"
    readable = found[("file_readability", dist)]
    assert (readable["outcome"], readable["details"]["rows"]) == ("PASS", 40)
    assert found[("duplicate_records", dist)]["outcome"] == "PASS"
    assert row["summary"]["checks"] == len(found)


def test_a_changed_hosted_file_fails_integrity_and_is_not_parsed(tx: psycopg.Connection, dataset: str) -> None:
    key = "datasets/test/rain.csv"
    dist = add_distribution(tx, dataset, storage_key=key, checksum_sha256="0" * 64)
    run = new_run(tx, dataset)
    execute("dataset.validate", context(tx, store=FakeStore({key: CSV}), fetcher=fetcher({})[0]), {"runId": run})
    found = results(tx, run)
    assert found[("file_integrity", dist)]["message"] == "checksum_mismatch"
    assert found[("file_readability", dist)]["message"] == "integrity_failed"
    assert ("missing_values", dist) not in found


def test_external_files_are_downloaded_within_the_cap(tx: psycopg.Connection, dataset: str) -> None:
    small = add_distribution(
        tx,
        dataset,
        hosting_provider="HTTP",
        access_url="https://data.example.org/",
        download_url="https://data.example.org/a.csv",
    )
    big = add_distribution(
        tx,
        dataset,
        hosting_provider="HTTP",
        access_url="https://data.example.org/",
        download_url="https://data.example.org/big.csv",
    )
    gone = add_distribution(
        tx,
        dataset,
        hosting_provider="HTTP",
        access_url="https://data.example.org/",
        download_url="https://data.example.org/gone.csv",
    )
    f, _ = fetcher(
        {
            ("GET", "data.example.org", "/a.csv"): FakeRaw(200, {}, [CSV[:900]]),
            ("GET", "data.example.org", "/big.csv"): FakeRaw(200, {}, [b"x" * 2000]),
            ("GET", "data.example.org", "/gone.csv"): raw(404),
        }
    )
    run = new_run(tx, dataset)
    execute("dataset.validate", context(tx, fetcher=f), {"runId": run})
    found = results(tx, run)
    assert found[("file_readability", small)]["outcome"] == "PASS"
    assert found[("file_integrity", small)]["message"] == "signature_ok"
    assert (found[("file_readability", big)]["outcome"], found[("file_readability", big)]["message"]) == (
        "SKIPPED",
        "too_large",
    )
    assert found[("file_readability", gone)]["outcome"] == "ERROR"
    assert found[("file_readability", gone)]["details"] == {"httpStatus": 404}


def test_a_dataset_without_data_files_says_so(tx: psycopg.Connection, dataset: str) -> None:
    run = new_run(tx, dataset)
    execute("dataset.validate", context(tx, fetcher=fetcher({})[0]), {"runId": run})
    assert results(tx, run)[("file_readability", None)]["message"] == "no_data_files"


def test_finished_runs_are_not_rerun_and_dead_jobs_fail_the_run(tx: psycopg.Connection, dataset: str) -> None:
    run = new_run(tx, dataset)
    tx.execute("UPDATE validation_runs SET status = 'COMPLETED' WHERE id = %s", (run,))
    assert execute("dataset.validate", context(tx), {"runId": run})["outcome"] == "skipped"

    other = new_run(tx, dataset)
    apply = load_all()["dataset.validate"].on_dead({"runId": other}, "internal_error")
    apply(tx)
    row = tx.execute("SELECT status, summary FROM validation_runs WHERE id = %s", (other,)).fetchone()
    assert row["status"] == "FAILED" and row["summary"] == {"error": "internal_error"}


# ── availability.check ───────────────────────────────────────────────────────


def repo_routes() -> dict:
    return {
        ("HEAD", "data.example.org", "/rainfall"): raw(200, headers={"content-type": "text/html"}),
        ("GET", "data.example.org", "/rainfall"): raw(200, HTML, {"content-type": "text/html"}),
        ("HEAD", "data.example.org", "/gone.csv"): raw(404),
    }


def test_availability_is_recorded_without_touching_the_dataset(tx: psycopg.Connection, dataset: str) -> None:
    tx.execute("UPDATE datasets SET repository_url = 'https://data.example.org/rainfall' WHERE id = %s", (dataset,))
    before = tx.execute("SELECT * FROM datasets WHERE id = %s", (dataset,)).fetchone()
    link = add_distribution(
        tx,
        dataset,
        hosting_provider="HTTP",
        access_url="https://data.example.org/rainfall",
        download_url="https://data.example.org/gone.csv",
    )
    hosted = add_distribution(tx, dataset, storage_key="datasets/test/x.csv")
    result = execute("availability.check", context(tx, fetcher=fetcher(repo_routes())[0]), {"datasetId": dataset})
    assert result == {"outcome": "checked", "AVAILABLE": 1, "UNAVAILABLE": 1, "ERROR": 0}

    checks = tx.execute(
        "SELECT *, distribution_id::text AS dist FROM repository_checks WHERE dataset_id = %s", (dataset,)
    ).fetchall()
    repo = next(c for c in checks if c["dist"] is None)
    assert repo["status"] == "AVAILABLE" and repo["metadata"]["title"] == "Rainfall records"
    gone = next(c for c in checks if c["dist"] == link)
    assert (gone["status"], gone["http_status"], gone["error"]) == ("UNAVAILABLE", 404, "repository_not_found")

    d = tx.execute("SELECT * FROM dataset_distributions WHERE id = %s", (link,)).fetchone()
    assert d["availability_status"] == "UNAVAILABLE" and d["last_checked_at"] is not None
    assert d["last_successful_check_at"] is None
    assert (
        tx.execute("SELECT last_checked_at FROM dataset_distributions WHERE id = %s", (hosted,)).fetchone()[
            "last_checked_at"
        ]
        is None
    )
    after = tx.execute("SELECT * FROM datasets WHERE id = %s", (dataset,)).fetchone()
    assert after == before  # a failed check never edits or unpublishes the record


def test_a_shared_link_is_fetched_once_but_recorded_for_each_distribution(tx: psycopg.Connection, dataset: str) -> None:
    url = "https://data.example.org/gone.csv"
    first = add_distribution(tx, dataset, hosting_provider="HTTP", download_url=url)
    second = add_distribution(tx, dataset, hosting_provider="HTTP", download_url=url)
    f, opener = fetcher(repo_routes())
    result = execute("availability.check", context(tx, fetcher=f), {"datasetId": dataset})
    assert result["UNAVAILABLE"] == 2 and opener.calls == ["HEAD"]
    rows = tx.execute(
        "SELECT id::text, availability_status FROM dataset_distributions WHERE id = ANY(%s::uuid[])", ([first, second],)
    ).fetchall()
    assert {r["availability_status"] for r in rows} == {"UNAVAILABLE"}


def test_pruning_keeps_the_last_successful_check(tx: psycopg.Connection, dataset: str) -> None:
    url = "https://data.example.org/rainfall"
    tx.execute("UPDATE datasets SET repository_url = %s WHERE id = %s", (url, dataset))
    tx.execute(
        """INSERT INTO repository_checks (dataset_id, url, status, checked_at)
           VALUES (%s, %s, 'AVAILABLE', now() AT TIME ZONE 'UTC' - interval '30 days')""",
        (dataset, url),
    )
    for n in range(12):
        tx.execute(
            """INSERT INTO repository_checks (dataset_id, url, status, checked_at)
               VALUES (%s, %s, 'ERROR', now() AT TIME ZONE 'UTC' - make_interval(days => %s))""",
            (dataset, url, 20 - n),
        )
    f, _ = fetcher({("HEAD", "data.example.org", "/rainfall"): raw(503)})
    execute("availability.check", context(tx, fetcher=f), {"datasetId": dataset})
    rows = tx.execute("SELECT status FROM repository_checks WHERE dataset_id = %s", (dataset,)).fetchall()
    assert len(rows) == 11
    assert [r["status"] for r in rows].count("AVAILABLE") == 1


def test_pruning_keeps_the_repository_history_apart_from_a_distribution_on_the_same_url(
    tx: psycopg.Connection, dataset: str
) -> None:
    url = "https://data.example.org/rainfall"
    tx.execute("UPDATE datasets SET repository_url = %s WHERE id = %s", (url, dataset))
    dist = add_distribution(tx, dataset, hosting_provider="HTTP", access_url=url)
    insert = """INSERT INTO repository_checks (dataset_id, distribution_id, url, status, checked_at)
                VALUES (%s, %s, %s, %s::"AvailabilityStatus", now() AT TIME ZONE 'UTC' - make_interval(days => %s))"""
    tx.execute(insert, (dataset, None, url, "AVAILABLE", 30))
    tx.execute(insert, (dataset, dist, url, "AVAILABLE", 25))
    for n in range(12):
        tx.execute(insert, (dataset, None, url, "ERROR", 20 - n))
    f, _ = fetcher({("HEAD", "data.example.org", "/rainfall"): raw(503)})
    execute("availability.check", context(tx, fetcher=f), {"datasetId": dataset})
    kept = tx.execute(
        "SELECT distribution_id FROM repository_checks WHERE dataset_id = %s AND status = 'AVAILABLE'", (dataset,)
    ).fetchall()
    assert sorted(str(r["distribution_id"]) for r in kept) == sorted(["None", dist])


def test_archived_datasets_are_not_checked(tx: psycopg.Connection, dataset: str) -> None:
    tx.execute("UPDATE datasets SET publication_status = 'ARCHIVED' WHERE id = %s", (dataset,))
    result = execute("availability.check", context(tx, fetcher=fetcher({})[0]), {"datasetId": dataset})
    assert result == {"outcome": "skipped", "reason": "not_published"}


def test_a_dead_check_is_recorded(tx: psycopg.Connection, dataset: str) -> None:
    load_all()["availability.check"].on_dead({"datasetId": dataset}, "internal_error")(tx)
    row = tx.execute("SELECT status, error FROM repository_checks WHERE dataset_id = %s", (dataset,)).fetchone()
    assert (row["status"], row["error"]) == ("ERROR", "internal_error")


# ── Scheduler and queue order ────────────────────────────────────────────────


def test_scheduler_queues_due_checks_once(tx: psycopg.Connection, dataset: str) -> None:
    tx.execute(
        "UPDATE datasets SET publication_status = 'ARCHIVED' WHERE id <> %s AND publication_status = 'PUBLISHED'",
        (dataset,),
    )

    def queue_now() -> int:
        return scheduler.queue_availability_checks(tx, interval_hours=24, batch=5)

    assert queue_now() == 0  # nothing to check: no repository, no external links
    tx.execute("UPDATE datasets SET repository_url = 'https://data.example.org/rainfall' WHERE id = %s", (dataset,))
    assert queue_now() == 1
    assert queue_now() == 0  # already pending
    job = tx.execute(
        "SELECT id FROM jobs WHERE type = 'availability.check' AND payload->>'datasetId' = %s", (dataset,)
    ).fetchone()
    tx.execute("UPDATE jobs SET status = 'DEAD' WHERE id = %s", (job["id"],))
    tx.execute(
        "INSERT INTO repository_checks (dataset_id, url, status) VALUES (%s, %s, 'ERROR')",
        (dataset, "https://data.example.org/rainfall"),
    )
    assert queue_now() == 0  # checked recently
    tx.execute(
        "UPDATE repository_checks SET checked_at = checked_at - interval '2 days' WHERE dataset_id = %s", (dataset,)
    )
    assert queue_now() == 1


def test_waiting_work_is_claimed_before_background_checks(tx: psycopg.Connection) -> None:
    tx.execute(
        """INSERT INTO jobs (type, payload, run_after, updated_at) VALUES
           ('availability.check', '{"datasetId": "00000000-0000-0000-0000-000000000000"}',
            now() AT TIME ZONE 'UTC' - interval '1 hour', now() AT TIME ZONE 'UTC'),
           ('dataset.validate', '{"runId": "00000000-0000-0000-0000-000000000000"}',
            now() AT TIME ZONE 'UTC' - interval '1 minute', now() AT TIME ZONE 'UTC')"""
    )
    job = queue.claim(tx, "test-quality", ["availability.check", "dataset.validate"])
    assert job is not None and job.type == "dataset.validate"
