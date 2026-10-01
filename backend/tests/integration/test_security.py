import asyncio
import threading
import time
from collections.abc import Awaitable

import pytest

from app.core import security
from app.core.security import hash_password, verify_password


async def _loop_ticks_during(work: Awaitable[object]) -> int:
    ticks = 0

    async def ticker() -> None:
        nonlocal ticks
        while True:
            await asyncio.sleep(0.002)
            ticks += 1

    task = asyncio.create_task(ticker())
    await asyncio.sleep(0)  # let the ticker start
    ticks = 0
    await work
    task.cancel()
    return ticks


async def test_hashing_and_verifying_leave_the_event_loop_free() -> None:
    stored = await hash_password("s3nha-forte")
    assert await _loop_ticks_during(hash_password("s3nha-forte")) >= 3
    assert await _loop_ticks_during(verify_password(stored, "s3nha-forte")) >= 3
    assert await _loop_ticks_during(verify_password(None, "s3nha-forte")) >= 3


async def test_verify_password() -> None:
    stored = await hash_password("s3nha-forte")
    assert stored.startswith("$argon2id$")
    assert await verify_password(stored, "s3nha-forte") is True
    assert await verify_password(stored, "s3nha-fraca") is False
    assert await verify_password(None, "timing-equalizer") is False  # guests have no password
    assert await verify_password("not-a-hash", "s3nha-forte") is False


async def test_only_a_few_hashes_run_at_once(monkeypatch: pytest.MonkeyPatch) -> None:
    lock = threading.Lock()
    running = peak = 0

    def slow_hash(password: str) -> str:
        nonlocal running, peak
        with lock:
            running += 1
            peak = max(peak, running)
        time.sleep(0.05)
        with lock:
            running -= 1
        return "hashed"

    monkeypatch.setattr(security, "_hash_sync", slow_hash)
    results = await asyncio.gather(*(hash_password(f"pw{n}") for n in range(8)))
    assert results == ["hashed"] * 8
    assert peak == security.HASH_CONCURRENCY
