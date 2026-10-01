from __future__ import annotations

import ipaddress
import time
from collections import OrderedDict, deque
from collections.abc import Callable

from app.core.config import Settings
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

    def __len__(self) -> int:
        """Number of keys currently tracked."""
        return len(self._hits)


def client_key(address: str) -> str:
    """Rate-limit identity of a client address. IPv6 clients are grouped by their /64, because
    one subscriber usually gets a whole /64 and could rotate addresses inside it for free."""
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return address
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return str(ip.ipv4_mapped)
        return str(ipaddress.IPv6Network((ip, 64), strict=False))
    return str(ip)


class Limits:
    """The account rate limits (spec §11), sized from Settings. One set per app."""

    def __init__(self, settings: Settings) -> None:
        self._login_per_user = RateLimiter(settings.login_attempts_per_user_per_minute, 60)
        self._login_per_client = RateLimiter(settings.login_attempts_per_client_per_minute, 60)
        self._signups = RateLimiter(settings.signups_per_hour, 3600)
        self._guests = RateLimiter(settings.guests_per_hour, 3600)
        self._rooms = RateLimiter(settings.rooms_per_hour, 3600)

    def login(self, address: str, username: str) -> None:
        """Per client and username, plus per client across usernames (password spraying)."""
        client = client_key(address)
        self._login_per_client.hit(client)
        self._login_per_user.hit(f"{client}:{username.lower()}")

    def signup(self, address: str) -> None:
        """New full accounts: registrations and guest upgrades."""
        self._signups.hit(client_key(address))

    def guest(self, address: str) -> None:
        self._guests.hit(client_key(address))

    def room(self, user_id: object) -> None:
        """Room creation, per account (spec §11)."""
        self._rooms.hit(str(user_id))
