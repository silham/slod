"""Entry point: `python -m slod_worker` runs the job loop; `--once` drains the queue and exits."""

from __future__ import annotations

import argparse
import logging

from . import queue
from .config import Config
from .jobs import load_all
from .loop import run_forever, run_one


def main() -> None:
    parser = argparse.ArgumentParser(prog="slod_worker")
    parser.add_argument("--once", action="store_true", help="run queued jobs until the queue is empty, then exit")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

    config = Config.from_env()
    if args.once:
        handlers = load_all()
        conn = queue.connect(config.database_url)
        try:
            while run_one(conn, config, handlers) is not None:
                pass
        finally:
            conn.close()
        return
    run_forever(config)


if __name__ == "__main__":
    main()
