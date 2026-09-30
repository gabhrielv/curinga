from __future__ import annotations

import time
from collections import defaultdict, deque
from collections.abc import Callable

from app.core.errors import AppError


class RateLimiter:
    """In-memory sliding window limiter (the app runs as a single process)."""

    def __init__(
        self, limit: int, window_seconds: float, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self.limit = limit
        self.window = window_seconds
        self._clock = clock
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def hit(self, key: str) -> None:
        now = self._clock()
        hits = self._hits[key]
        while hits and now - hits[0] >= self.window:
            hits.popleft()
        if len(hits) >= self.limit:
            raise AppError("RATE_LIMITED", 429)
        hits.append(now)

    def reset(self) -> None:
        self._hits.clear()


login_limiter = RateLimiter(limit=5, window_seconds=60)
signup_limiter = RateLimiter(limit=3, window_seconds=3600)
room_limiter = RateLimiter(limit=10, window_seconds=3600)
