"""Deterministic random numbers: SHA-256 in counter mode, one sub-stream per purpose.

The engine never uses the stdlib ``random`` module: the same seed must produce the same game on
every Python version and every machine. Players see outputs (the cards), so the generator must
also be unpredictable without the seed; a hash in counter mode is, while PCG-style generators can
be reconstructed from their own outputs.

Sub-stream ``purpose`` ("deck", "events", "secret", "bots", "draft", "map")::

    key     = SHA-256(b"curinga-stream|" || seed || 0xFF || purpose)
    block_i = SHA-256(key || i as 8 bytes big-endian)

and each block yields eight big-endian u32 values. The 0xFF after the seed never occurs in UTF-8,
so no match id can turn the public commit ``SHA-256(seed || match_id)`` into a stream key.
"""

from __future__ import annotations

import hashlib
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import TypeVar

T = TypeVar("T")

SEED_BYTES = 16
_DOMAIN = b"curinga-stream|"
_SEPARATOR = b"\xff"
_KEY_BYTES = 32
_BLOCK_BYTES = 32
_MASK32 = (1 << 32) - 1


def check_seed(seed: bytes) -> None:
    if len(seed) != SEED_BYTES:
        raise ValueError(f"seed must be exactly {SEED_BYTES} bytes")


@dataclass(frozen=True, slots=True)
class RngState:
    """Serializable snapshot of a generator. Server-side only: never sent to clients.

    ``key`` and ``buffer`` stay out of ``repr``, so a log line or a traceback that prints a game
    state never leaks what the next cards are.
    """

    key: bytes = field(repr=False)
    counter: int  # next block to hash
    buffer: bytes = field(default=b"", repr=False)  # unread bytes of the current block


class Rng:
    """Mutable generator. Game states store ``RngState`` snapshots; a live ``Rng`` only exists
    inside a single ``apply`` call.

    Restore each stream once per transition and save it once at the end: two generators restored
    from the same snapshot yield the same values, so a second ``from_state`` of a stream already
    used in that transition would repeat its draws.
    """

    __slots__ = ("_buffer", "_counter", "_key")

    def __init__(self, snapshot: RngState) -> None:
        if len(snapshot.key) != _KEY_BYTES:
            raise ValueError(f"key must be {_KEY_BYTES} bytes")
        if snapshot.counter < 0:
            raise ValueError("counter must be non-negative")
        if len(snapshot.buffer) % 4 or len(snapshot.buffer) >= _BLOCK_BYTES:
            raise ValueError("buffer must hold whole u32 values left from one block")
        self._key = snapshot.key
        self._counter = snapshot.counter
        self._buffer = snapshot.buffer

    @classmethod
    def from_seed(cls, seed: bytes, purpose: str) -> Rng:
        """Independent sub-stream per purpose."""
        check_seed(seed)
        key = hashlib.sha256(_DOMAIN + seed + _SEPARATOR + purpose.encode()).digest()
        return cls(RngState(key, 0))

    @classmethod
    def from_state(cls, snapshot: RngState) -> Rng:
        return cls(snapshot)

    def snapshot(self) -> RngState:
        return RngState(self._key, self._counter, self._buffer)

    def next_u32(self) -> int:
        if not self._buffer:
            self._buffer = hashlib.sha256(self._key + self._counter.to_bytes(8, "big")).digest()
            self._counter += 1
        value = int.from_bytes(self._buffer[:4], "big")
        self._buffer = self._buffer[4:]
        return value

    def randbelow(self, bound: int) -> int:
        """Uniform integer in [0, bound) without modulo bias."""
        if not 0 < bound <= _MASK32:
            raise ValueError("bound must be in 1..2**32-1")
        threshold = ((1 << 32) - bound) % bound
        while True:
            r = self.next_u32()
            if r >= threshold:
                return r % bound

    def shuffled(self, items: Sequence[T]) -> list[T]:
        """Fisher-Yates shuffle returning a new list."""
        out = list(items)
        for i in range(len(out) - 1, 0, -1):
            j = self.randbelow(i + 1)
            out[i], out[j] = out[j], out[i]
        return out

    def weighted_index(self, weights: Sequence[int]) -> int:
        """Index drawn with probability proportional to its (non-negative) weight."""
        if any(weight < 0 for weight in weights):
            raise ValueError("weights must be non-negative")
        total = sum(weights)
        if total <= 0:
            raise ValueError("weights must sum to a positive value")
        r = self.randbelow(total)
        for i, weight in enumerate(weights):
            if r < weight:
                return i
            r -= weight
        raise AssertionError("unreachable")
