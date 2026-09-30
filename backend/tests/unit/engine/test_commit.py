import hashlib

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
