"""The same seed and actions give the same match in any process.

``str`` hashing is randomized per process (PYTHONHASHSEED): iterating a set of card ids in an
order-sensitive path would make the replay or boot-recovery process diverge from the live one.
"""

import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[2]
SCRIPT = """
from app.engine.blackjack.state import BlackjackConfig, EventsMode
from tests.property.test_blackjack_properties import drive

config = BlackjackConfig(
    seats=4,
    total_rounds=12,
    events_mode=EventsMode.DRAFT,
    initial_hands=(
        ("blackjack.bust_insurance", "blackjack.cursed_card"),
        ("blackjack.moving_target",),
        (),
        ("blackjack.drunk_dealer", "blackjack.bust_insurance"),
    ),
)
final, log = drive(bytes(range(16)), [(i * 7919) % 1001 for i in range(400)], config)
print(repr(final))
print(repr(log))
"""


def run_with_hash_seed(hash_seed: str) -> str:
    env = {**os.environ, "PYTHONHASHSEED": hash_seed}
    done = subprocess.run(
        [sys.executable, "-c", SCRIPT], cwd=BACKEND, env=env, capture_output=True, text=True
    )
    assert done.returncode == 0, done.stderr
    return done.stdout


def test_a_match_is_identical_under_different_hash_seeds() -> None:
    first = run_with_hash_seed("1")
    assert first and first == run_with_hash_seed("2")
