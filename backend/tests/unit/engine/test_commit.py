import hashlib

import pytest

from app.engine.core.commit import seed_commit, verify_commit


def test_commit_is_sha256_of_seed_and_match_id() -> None:
    seed = bytes(16)
    assert seed_commit(seed, "m1") == hashlib.sha256(seed + b"m1").hexdigest()


def test_verify_commit() -> None:
    seed = b"s" * 16
    commit = seed_commit(seed, "abc")
    assert verify_commit(seed, "abc", commit)
    assert not verify_commit(seed, "abd", commit)
    assert not verify_commit(b"t" * 16, "abc", commit)


def test_verify_commit_returns_false_for_non_ascii_commit() -> None:
    seed = b"s" * 16
    assert not verify_commit(seed, "abc", "é" * 64)


@pytest.mark.parametrize(
    ("match_id", "commit"),
    [("abc", "\ud800" * 64), ("\ud800", "0" * 64)],
    ids=["lone surrogate in the commit", "lone surrogate in the match id"],
)
def test_verify_commit_never_raises_on_text_that_cannot_be_encoded(
    match_id: str, commit: str
) -> None:
    assert not verify_commit(b"s" * 16, match_id, commit)


def test_verify_commit_ignores_hex_case_like_the_frontend() -> None:
    seed = b"s" * 16
    assert verify_commit(seed, "abc", seed_commit(seed, "abc").upper())


@pytest.mark.parametrize("seed", [b"", bytes(15), bytes(17)])
def test_commit_needs_a_16_byte_seed(seed: bytes) -> None:
    with pytest.raises(ValueError):
        seed_commit(seed, "abc")
    assert not verify_commit(seed, "abc", hashlib.sha256(seed + b"abc").hexdigest())
