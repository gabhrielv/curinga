from __future__ import annotations

import time
from collections import OrderedDict, deque
from collections.abc import Callable

from app.core.errors import AppError


class RateLimiter:
    """In-memory sliding-window limiter (the app runs as a single process).

    Keys are ordered by their newest accepted hit, so every key whose newest hit has left the
    window sits at the front and is dropped in amortized O(1). Memory stays bounded by the keys
    hit during the last window, even when callers control the key (e.g. login usernames).
    """

    def __init__(
        self, limit: int, window_seconds: float, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self.limit = limit
        self.window = window_seconds
        self._clock = clock
        self._hits: OrderedDict[str, deque[float]] = OrderedDict()

    def hit(self, key: str) -> None:
        now = self._clock()
        self._evict_idle(now)
        hits = self._hits.get(key) or deque()
        while hits and now - hits[0] >= self.window:
            hits.popleft()
        if len(hits) >= self.limit:
            raise AppError("RATE_LIMITED", 429)
        hits.append(now)
        self._hits[key] = hits
        self._hits.move_to_end(key)

    def _evict_idle(self, now: float) -> None:
        while self._hits:
            key, hits = next(iter(self._hits.items()))
            if now - hits[-1] < self.window:
                return
            del self._hits[key]

    def reset(self) -> None:
        self._hits.clear()

    def __len__(self) -> int:
        """Number of keys currently tracked."""
        return len(self._hits)


login_limiter = RateLimiter(limit=5, window_seconds=60)
signup_limiter = RateLimiter(limit=3, window_seconds=3600)
room_limiter = RateLimiter(limit=10, window_seconds=3600)
