from collections import Counter

import pytest

from app.engine.core.rng import Pcg32


def test_matches_pcg32_reference_vector() -> None:
    rng = Pcg32(42, 54)  # values from the reference pcg32-demo
    assert [rng.next_u32() for _ in range(6)] == [
        0xA15C02B7,
        0x7B47F409,
        0xBA1D3330,
        0x83D2F293,
        0xBFA4784B,
        0xCBED606E,
    ]


def test_snapshot_round_trip_continues_the_same_sequence() -> None:
    rng = Pcg32.from_seed(b"\x01" * 16, "deck")
    rng.next_u32()
    snap = rng.snapshot()
    expected = [rng.next_u32() for _ in range(5)]
    assert [Pcg32.from_state(snap).next_u32() for _ in range(1)] == expected[:1]
    again = Pcg32.from_state(snap)
    assert [again.next_u32() for _ in range(5)] == expected


def test_sub_streams_are_independent_and_deterministic() -> None:
    seed = bytes(range(16))
    deck_a = Pcg32.from_seed(seed, "deck").shuffled(range(52))
    deck_b = Pcg32.from_seed(seed, "deck").shuffled(range(52))
    events = Pcg32.from_seed(seed, "events").shuffled(range(52))
    assert deck_a == deck_b
    assert deck_a != events
    assert sorted(deck_a) == list(range(52))


def test_randbelow_is_in_range_and_rejects_bad_bounds() -> None:
    rng = Pcg32.from_seed(b"x" * 16, "t")
    values = [rng.randbelow(6) for _ in range(6000)]
    assert set(values) == set(range(6))
    assert min(Counter(values).values()) > 800  # roughly uniform
    with pytest.raises(ValueError):
        rng.randbelow(0)


def test_weighted_index_respects_zero_weights() -> None:
    rng = Pcg32.from_seed(b"w" * 16, "t")
    picks = {rng.weighted_index([0, 5, 0]) for _ in range(200)}
    assert picks == {1}


@pytest.mark.parametrize("weights", [[-1, 2], [3, -1, 1], [0, 0], []])
def test_weighted_index_rejects_negative_or_empty_weights(weights: list[int]) -> None:
    rng = Pcg32.from_seed(b"w" * 16, "t")
    with pytest.raises(ValueError):
        rng.weighted_index(weights)
