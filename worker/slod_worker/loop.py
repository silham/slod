"""The worker's main loop: reap expired leases, claim a job, run it, record the outcome."""

from __future__ import annotations

import logging
import signal
import time

import psycopg

from . import queue, scheduler
from .config import Config
from .errors import JobError
from .jobs import Context, Handler, load_all

log = logging.getLogger("slod_worker")


def run_one(
    conn: psycopg.Connection, config: Config, handlers: dict[str, Handler], services: dict | None = None
) -> str | None:
    """Claim and run at most one job. Returns its final status, or None when the queue is empty."""
    job = queue.claim(conn, config.worker_id, list(handlers))
    if job is None:
        return None
    handler = handlers[job.type]
    log.info("job %s %s attempt %d/%d", job.id, job.type, job.attempts, job.max_attempts)
    ctx = Context(config=config, conn=conn, services=services or {})
    try:
        outcome = handler.run(ctx, job.payload)
    except JobError as err:
        status = queue.fail(
            conn,
            job,
            config.worker_id,
            err.code,
            retryable=err.retryable,
            on_dead=handler.on_dead(job.payload, err.code),
        )
        log.warning("job %s %s -> %s (%s)", job.id, job.type, status, err.code)
        return status
    except Exception:  # noqa: BLE001 — any bug must not kill the loop; the job retries then dies.
        log.exception("job %s %s crashed", job.id, job.type)
        return queue.fail(
            conn,
            job,
            config.worker_id,
            "internal_error",
            retryable=True,
            on_dead=handler.on_dead(job.payload, "internal_error"),
        )
    if not queue.complete(conn, job, config.worker_id, outcome.result, outcome.apply):
        log.warning("job %s %s finished after losing its lease; result discarded", job.id, job.type)
        return "LOST"
    return "SUCCEEDED"


def run_forever(config: Config, services: dict | None = None) -> None:
    handlers = load_all()
    stopping = False

    def stop(*_: object) -> None:
        nonlocal stopping
        stopping = True
        log.info("stopping after the current job")

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)

    conn = queue.connect(config.database_url)
    last_reap = 0.0
    last_schedule = 0.0
    log.info("worker %s ready for %s", config.worker_id, ", ".join(sorted(handlers)))
    while not stopping:
        try:
            if time.monotonic() - last_reap > 60:
                reaped = queue.reap_expired_leases(conn, config.lease_seconds)
                if reaped:
                    log.warning("returned %d abandoned job(s) to the queue", reaped)
                last_reap = time.monotonic()
            if "availability.check" in handlers and time.monotonic() - last_schedule > config.scheduler_seconds:
                queued = scheduler.queue_availability_checks(
                    conn, interval_hours=config.availability_interval_hours, batch=config.scheduler_batch
                )
                if queued:
                    log.info("queued %d availability check(s)", queued)
                last_schedule = time.monotonic()
            if run_one(conn, config, handlers, services) is None:
                time.sleep(config.poll_seconds)
        except psycopg.OperationalError:
            log.exception("database connection lost; reconnecting")
            time.sleep(5)
            try:
                conn.close()
            finally:
                conn = queue.connect(config.database_url)
    conn.close()
