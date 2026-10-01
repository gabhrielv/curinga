import pytest

from app.core.errors import AppError
from app.core.ratelimit import RateLimiter, client_key


class FakeClock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_blocks_the_hit_after_the_limit() -> None:
    limiter = RateLimiter(limit=3, window_seconds=60, clock=FakeClock())
    for _ in range(3):
        limiter.hit("ip:1")
    with pytest.raises(AppError) as exc:
        limiter.hit("ip:1")
    assert (exc.value.code, exc.value.status) == ("RATE_LIMITED", 429)


def test_allows_again_once_the_window_has_passed() -> None:
    clock = FakeClock()
    limiter = RateLimiter(limit=2, window_seconds=60, clock=clock)
    limiter.hit("ip:1")
    clock.now += 30
    limiter.hit("ip:1")
    clock.now += 29.9
    with pytest.raises(AppError):
        limiter.hit("ip:1")
    clock.now += 0.1  # the first hit is now exactly one window old
    limiter.hit("ip:1")


def test_rejected_hits_do_not_extend_the_block() -> None:
    clock = FakeClock()
    limiter = RateLimiter(limit=1, window_seconds=60, clock=clock)
    limiter.hit("ip:1")
    for _ in range(5):
        clock.now += 10
        with pytest.raises(AppError):
            limiter.hit("ip:1")
    clock.now += 10
    limiter.hit("ip:1")


def test_keys_are_independent() -> None:
    limiter = RateLimiter(limit=1, window_seconds=60, clock=FakeClock())
    limiter.hit("ip:1")
    limiter.hit("ip:2")
    with pytest.raises(AppError):
        limiter.hit("ip:1")


def test_idle_keys_are_evicted_so_memory_stays_bounded() -> None:
    clock = FakeClock()
    limiter = RateLimiter(limit=5, window_seconds=60, clock=clock)
    for n in range(1000):
        limiter.hit(f"login:1.2.3.4:user{n}")
    assert len(limiter) == 1000
    clock.now += 60
    limiter.hit("login:1.2.3.4:fresh")
    assert len(limiter) == 1


def test_eviction_keeps_keys_still_inside_their_window() -> None:
    clock = FakeClock()
    limiter = RateLimiter(limit=2, window_seconds=60, clock=clock)
    limiter.hit("busy")  # t=0
    clock.now += 1
    limiter.hit("idle")  # t=1
    clock.now += 49
    limiter.hit("busy")  # t=50: "busy" is active again although it was hit first
    clock.now += 11  # t=61: "idle" is out of its window, "busy" still has its t=50 hit
    limiter.hit("other")
    assert len(limiter) == 2
    limiter.hit("busy")
    with pytest.raises(AppError):
        limiter.hit("busy")


@pytest.mark.parametrize(
    ("address", "key"),
    [
        ("203.0.113.7", "203.0.113.7"),
        ("2001:db8:1:2::1", "2001:db8:1:2::/64"),
        ("2001:DB8:1:2:ffff:ffff:ffff:fffe", "2001:db8:1:2::/64"),
        ("2001:db8:1:3::1", "2001:db8:1:3::/64"),
        ("::ffff:203.0.113.7", "203.0.113.7"),  # IPv4 client on a dual-stack socket
        ("testclient", "testclient"),  # not an address: used as is
    ],
)
def test_client_key_groups_ipv6_clients_by_64_prefix(address: str, key: str) -> None:
    """One subscriber usually gets a whole IPv6 /64, so per-address keys would be free to rotate."""
    assert client_key(address) == key
