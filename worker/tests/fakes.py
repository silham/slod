"""Scripted network doubles shared by the tests."""

from __future__ import annotations

import socket
from collections.abc import Iterator
from dataclasses import dataclass, field


@dataclass
class FakeRaw:
    status: int
    headers: dict[str, str]
    chunks: list[bytes]
    released: bool = False

    def stream(self, amt: int) -> Iterator[bytes]:
        yield from self.chunks

    def release(self) -> None:
        self.released = True


@dataclass
class FakeOpener:
    """Serves scripted responses keyed by (hostname, target) and records every call."""

    routes: dict[tuple[str, str], FakeRaw]
    calls: list[dict] = field(default_factory=list)

    def __call__(self, scheme, ip, port, hostname, method, target, headers, limits):  # noqa: ANN001
        self.calls.append(
            {"scheme": scheme, "ip": ip, "hostname": hostname, "method": method, "target": target, "headers": headers}
        )
        return self.routes[(hostname, target)]


def resolver_for(table: dict[str, list[str]]):
    def resolve(host: str, port: int) -> list[str]:
        if host not in table:
            raise socket.gaierror("no such host")
        return table[host]

    return resolve


PUBLIC = "93.184.216.34"


class FakeStore:
    """In-memory ObjectStore."""

    def __init__(self, objects: dict[str, bytes] | None = None) -> None:
        self.objects = dict(objects or {})

    def download(self, key, dest, max_bytes):  # noqa: ANN001
        from slod_worker.errors import OutcomeError

        if key not in self.objects:
            raise OutcomeError("upload_missing")
        data = self.objects[key]
        if len(data) > max_bytes:
            raise OutcomeError("file_too_large")
        dest.write_bytes(data)
        return len(data)

    def upload(self, src, key):  # noqa: ANN001
        self.objects[key] = src.read_bytes()

    def delete(self, key):  # noqa: ANN001
        self.objects.pop(key, None)


class FakeScanner:
    """Flags the EICAR test string; raises JobError when `down`."""

    EICAR = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"

    def __init__(self, down: bool = False) -> None:
        self.down = down
        self.scanned = 0

    def scan(self, path):  # noqa: ANN001
        from slod_worker.errors import JobError

        if self.down:
            raise JobError("scan_unavailable")
        self.scanned += 1
        return "Eicar-Test-Signature" if self.EICAR in path.read_bytes() else None
