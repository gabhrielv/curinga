"""Deterministic PCG32 (XSH-RR 64/32) random number generator.

The engine never uses the stdlib ``random`` module: the same seed must produce
the same game on every Python version and every machine.
"""

from __future__ import annotations

import hashlib
from collections.abc import Sequence
from dataclasses import dataclass
from typing import TypeVar

T = TypeVar("T")

_MASK64 = (1 << 64) - 1
_MASK32 = (1 << 32) - 1
_MULTIPLIER = 6364136223846793005


@dataclass(frozen=True, slots=True)
class RngState:
    """Serializable snapshot of a generator. Never sent to clients."""

    state: int
    inc: int


class Pcg32:
    """Mutable generator. Game states store ``RngState`` snapshots; a live
    ``Pcg32`` only exists inside a single ``apply`` call."""

    __slots__ = ("_inc", "_state")

    def __init__(self, initstate: int, initseq: int) -> None:
        self._state = 0
        self._inc = ((initseq << 1) | 1) & _MASK64
        self.next_u32()
        self._state = (self._state + initstate) & _MASK64
        self.next_u32()

    @classmethod
    def from_seed(cls, seed: bytes, purpose: str) -> Pcg32:
        """Independent sub-stream per purpose ("deck", "events", "draft", ...)."""
        digest = hashlib.sha256(seed + b"|" + purpose.encode()).digest()
        return cls(int.from_bytes(digest[:8], "big"), int.from_bytes(digest[8:16], "big"))

    @classmethod
    def from_state(cls, snapshot: RngState) -> Pcg32:
        rng = cls.__new__(cls)
        rng._state = snapshot.state
        rng._inc = snapshot.inc
        return rng

    def snapshot(self) -> RngState:
        return RngState(self._state, self._inc)

    def next_u32(self) -> int:
        old = self._state
        self._state = (old * _MULTIPLIER + self._inc) & _MASK64
        xorshifted = (((old >> 18) ^ old) >> 27) & _MASK32
        rot = old >> 59
        return ((xorshifted >> rot) | (xorshifted << ((-rot) & 31))) & _MASK32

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
