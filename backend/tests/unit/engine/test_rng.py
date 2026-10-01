import hashlib
from collections import Counter

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.engine.core.commit import seed_commit
from app.engine.core.rng import Rng, RngState

SEED = bytes(range(16))
PURPOSES = ("deck", "events", "secret", "bots", "draft", "map")


def spec_block(seed: bytes, purpose: str, counter: int) -> bytes:
    """Spec 4.3, derived here without the implementation."""
    key = hashlib.sha256(b"curinga-stream|" + seed + b"\xff" + purpose.encode()).digest()
    return hashlib.sha256(key + counter.to_bytes(8, "big")).digest()


def test_outputs_follow_sha256_counter_mode() -> None:
    rng = Rng.from_seed(SEED, "deck")
    blocks = spec_block(SEED, "deck", 0) + spec_block(SEED, "deck", 1)
    expected = [int.from_bytes(blocks[i : i + 4], "big") for i in range(0, len(blocks), 4)]
    assert [rng.next_u32() for _ in range(16)] == expected


def test_golden_values() -> None:
    deck = Rng.from_seed(bytes(16), "deck")
    assert [deck.next_u32() for _ in range(4)] == [0xC7EEE772, 0xE0A0D56E, 0xF91FE8F7, 0x3BC9F539]
    assert Rng.from_seed(bytes(16), "deck").shuffled(range(10)) == [6, 3, 5, 8, 4, 1, 0, 7, 9, 2]
    secret = Rng.from_seed(bytes(16), "secret")
    assert [secret.next_u32() for _ in range(2)] == [0xC4361C2D, 0x38E51CF4]


@pytest.mark.parametrize("seed", [b"", bytes(15), bytes(17), bytes(32)])
def test_seed_must_be_16_bytes(seed: bytes) -> None:
    with pytest.raises(ValueError):
        Rng.from_seed(seed, "deck")


def test_snapshot_round_trip_continues_the_same_sequence() -> None:
    rng = Rng.from_seed(b"\x01" * 16, "deck")
    for _ in range(3):  # stop mid-block
        rng.next_u32()
    snap = rng.snapshot()
    expected = [rng.next_u32() for _ in range(20)]
    again = Rng.from_state(snap)
    assert [again.next_u32() for _ in range(20)] == expected
    assert Rng.from_state(snap).snapshot() == snap


def test_sub_streams_are_independent_and_deterministic() -> None:
    deck_a = Rng.from_seed(SEED, "deck").shuffled(range(52))
    events = Rng.from_seed(SEED, "events")
    for _ in range(100):  # extra draws on one stream never move another
        events.next_u32()
    deck_b = Rng.from_seed(SEED, "deck").shuffled(range(52))
    assert deck_a == deck_b
    assert sorted(deck_a) == list(range(52))
    firsts = {purpose: Rng.from_seed(SEED, purpose).next_u32() for purpose in PURPOSES}
    assert len(set(firsts.values())) == len(PURPOSES)


def test_crafted_seed_cannot_make_a_commit_equal_a_stream_key() -> None:
    # With a "|" after the seed, this seed + match id would hash the exact stream-key input.
    seed = b"curinga-stream|c"
    for purpose in PURPOSES:
        key = Rng.from_seed(seed, purpose).snapshot().key
        assert seed_commit(seed, "uringa-stream|c|" + purpose) != key.hex()


@given(
    seed=st.binary(min_size=16, max_size=16),
    match_id=st.text(),
    purpose=st.sampled_from(PURPOSES),
)
def test_commit_never_equals_a_stream_key(seed: bytes, match_id: str, purpose: str) -> None:
    key = Rng.from_seed(seed, purpose).snapshot().key
    assert seed_commit(seed, match_id) != key.hex()
    assert seed_commit(seed, match_id) != key.hex().upper()


@given(seed=st.binary(min_size=16, max_size=16), purpose=st.sampled_from(PURPOSES))
def test_no_match_id_can_spell_a_stream_key_preimage(seed: bytes, purpose: str) -> None:
    """Structural: a commit hashes ``seed' (16 bytes) || match_id as UTF-8``. For it to equal a
    stream key, everything after the first 16 bytes of the key preimage would have to be valid
    UTF-8. The 0xFF separator never is, for any seed; a "|" separator would allow it."""
    preimage = b"curinga-stream|" + seed + b"\xff" + purpose.encode()
    assert Rng.from_seed(seed, purpose).snapshot().key == hashlib.sha256(preimage).digest()
    with pytest.raises(UnicodeDecodeError):
        preimage[16:].decode("utf-8")


def test_randbelow_is_in_range_and_rejects_bad_bounds() -> None:
    rng = Rng.from_seed(b"x" * 16, "t")
    values = [rng.randbelow(6) for _ in range(6000)]
    assert set(values) == set(range(6))
    assert min(Counter(values).values()) > 800  # roughly uniform
    with pytest.raises(ValueError):
        rng.randbelow(0)


def test_randbelow_draws_again_after_a_value_below_the_rejection_threshold() -> None:
    # bound = 2**31 + 1 rejects raw values below 2**31 - 1. With this seed the first raw value
    # (2031962755) is rejected and the second (2803514126) is used.
    seed, bound = bytes([2]) * 16, 2**31 + 1
    raw = spec_block(seed, "t", 0)
    first, second, third = (int.from_bytes(raw[i : i + 4], "big") for i in (0, 4, 8))
    assert first < 2**31 - 1 <= second
    rng = Rng.from_seed(seed, "t")
    assert rng.randbelow(bound) == second % bound
    assert rng.next_u32() == third  # exactly two raw values were consumed


def test_snapshots_keep_the_key_and_buffer_out_of_repr() -> None:
    rng = Rng.from_seed(SEED, "secret")
    rng.next_u32()
    snapshot = rng.snapshot()
    text = repr(snapshot)
    assert snapshot.key.hex() not in text and repr(snapshot.key) not in text
    assert repr(snapshot.buffer) not in text


@pytest.mark.parametrize(
    "snapshot",
    [
        RngState(bytes(32), 0, b"abc"),  # not whole u32 values
        RngState(bytes(32), 0, bytes(36)),  # longer than one block
        RngState(bytes(32), -1),  # negative counter
    ],
    ids=["partial value", "oversized buffer", "negative counter"],
)
def test_from_state_rejects_a_malformed_snapshot(snapshot: RngState) -> None:
    with pytest.raises(ValueError):
        Rng.from_state(snapshot)


def test_weighted_index_respects_zero_weights() -> None:
    rng = Rng.from_seed(b"w" * 16, "t")
    picks = {rng.weighted_index([0, 5, 0]) for _ in range(200)}
    assert picks == {1}


@pytest.mark.parametrize("weights", [[-1, 2], [3, -1, 1], [0, 0], []])
def test_weighted_index_rejects_negative_or_empty_weights(weights: list[int]) -> None:
    rng = Rng.from_seed(b"w" * 16, "t")
    with pytest.raises(ValueError):
        rng.weighted_index(weights)
